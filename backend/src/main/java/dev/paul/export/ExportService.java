package dev.paul.export;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.Year;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import jakarta.annotation.PreDestroy;

import dev.paul.book.Book;
import dev.paul.book.BookService;
import dev.paul.export.ExportJob.Format;
import dev.paul.export.ExportJob.Status;
import dev.paul.storage.StorageService;
import dev.paul.user.User;
import dev.paul.user.UserRepository;
import dev.paul.web.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Exports a book to a print PDF (pandoc → XeLaTeX twice → pdffonts check) or a Kindle EPUB (pandoc →
 * EPUBCheck), following BOOK_PIPELINE.md. Jobs run one at a time in the background and report their
 * progress step by step. The newest few exports of each format are kept for download.
 */
@Service
public class ExportService {

    private static final Logger log = LoggerFactory.getLogger(ExportService.class);

    /** pandoc's markdown, without smart quotes (the typography pass does those) or raw TeX/HTML. */
    static final String MARKDOWN = "markdown-smart-raw_tex-raw_attribute-raw_html";

    static final String PDF_FILE = "book.pdf";
    static final String EPUB_FILE = "book.epub";

    private static final Pattern PAGES = Pattern.compile("(?m)^Pages:\\s+(\\d+)");
    private static final EnumSet<Status> UNFINISHED = EnumSet.of(Status.QUEUED, Status.RUNNING);

    /** A job's state for the API. {@code result} is the format's result record, or failure details. */
    public record JobView(long id, Format format, Status status, int step, int steps, String stepLabel,
            int versionNo, Instant createdAt, Instant finishedAt, String error, JsonNode result) {}

    /** A finished export to download. */
    public record Download(Path file, String fileName, String contentType) {}

    public record FontCheck(String name, boolean embedded) {}

    public record PdfResult(String fileName, long fileSize, int pageCount, ExportOptions.TrimSize trimSize,
            ExportOptions.Paper paper, double innerMargin, double outerMargin, List<FontCheck> fonts,
            boolean allFontsEmbedded, int quoteWarnings, List<String> warnings) {}

    public record EpubMessage(String severity, String message, String location) {}

    public record EpubResult(String fileName, long fileSize, boolean valid, int errors, int warnings,
            List<EpubMessage> messages, boolean cover, int quoteWarnings) {}

    record FailureDetails(String log) {}

    /** What a queued job needs to run, captured when it's started. */
    record Plan(long jobId, long bookId, String title, String language, ExportOptions options, Path dir,
            Year year) {}

    private final ExportJobRepository jobs;
    private final ExportSettingsService settings;
    private final BookService books;
    private final UserRepository users;
    private final StorageService storage;
    private final TypographyService typography;
    private final CoverService covers;
    private final ExportTools tools;
    private final ExportProperties properties;
    private final JsonMapper json;
    private final Executor executor;
    private final ExecutorService ownExecutor;

    @Autowired
    ExportService(ExportJobRepository jobs, ExportSettingsService settings, BookService books, UserRepository users,
            StorageService storage, TypographyService typography, CoverService covers, ExportTools tools,
            ExportProperties properties, JsonMapper json) {
        this(jobs, settings, books, users, storage, typography, covers, tools, properties, json,
                Executors.newSingleThreadExecutor(Thread.ofPlatform().name("export-", 1).daemon().factory()));
    }

    ExportService(ExportJobRepository jobs, ExportSettingsService settings, BookService books, UserRepository users,
            StorageService storage, TypographyService typography, CoverService covers, ExportTools tools,
            ExportProperties properties, JsonMapper json, Executor executor) {
        this.jobs = jobs;
        this.settings = settings;
        this.books = books;
        this.users = users;
        this.storage = storage;
        this.typography = typography;
        this.covers = covers;
        this.tools = tools;
        this.properties = properties;
        this.json = json;
        this.executor = executor;
        this.ownExecutor = executor instanceof ExecutorService service ? service : null;
    }

    @PreDestroy
    void stop() {
        if (ownExecutor != null) {
            ownExecutor.shutdownNow();
        }
    }

    public boolean available() {
        return tools.available();
    }

    /** Queues an export of the book's current manuscript with its saved options. */
    public JobView start(long bookId, String username, Format format) {
        if (format == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_FORMAT", "Choose PDF or EPUB");
        }
        if (!tools.available()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "EXPORT_UNAVAILABLE",
                    "Exporting needs pandoc and XeLaTeX, which come with Paul's container image");
        }
        ExportOptions options = ExportSettingsService.validate(settings.get(bookId, username));
        Book book = books.get(bookId).book();
        boolean busy = jobs.findByBookIdOrderByIdDesc(bookId).stream()
                .anyMatch(j -> j.getFormat() == format && UNFINISHED.contains(j.getStatus()));
        if (busy) {
            throw new ApiException(HttpStatus.CONFLICT, "EXPORT_IN_PROGRESS",
                    "This book is already being exported to " + format + ". Wait for it to finish.");
        }
        BookService.Content content = books.getContent(bookId);
        Long userId = users.findByUsername(username).map(User::getId).orElse(null);
        ExportJob job = jobs.save(new ExportJob(bookId, format, format == Format.PDF ? 4 : 3, content.version(),
                json.writeValueAsString(options), userId));
        Path dir = storage.directory(jobPrefix(bookId, job.getId()));
        write(dir.resolve("manuscript.md"), content.content());
        Plan plan = new Plan(job.getId(), bookId, book.getTitle(), book.getLanguage(), options, dir,
                Year.now(ZoneOffset.UTC));
        executor.execute(() -> run(plan, format));
        return view(job);
    }

    public List<JobView> list(long bookId) {
        books.get(bookId);
        return jobs.findByBookIdOrderByIdDesc(bookId).stream().map(this::view).toList();
    }

    public JobView get(long bookId, long jobId) {
        return view(find(bookId, jobId));
    }

    public Download download(long bookId, long jobId) {
        ExportJob job = find(bookId, jobId);
        String name = job.getFormat() == Format.PDF ? PDF_FILE : EPUB_FILE;
        Path file = storage.directory(jobPrefix(bookId, jobId)).resolve(name);
        if (job.getStatus() != Status.SUCCEEDED || !Files.isRegularFile(file)) {
            throw new ApiException(HttpStatus.NOT_FOUND, "EXPORT_NOT_READY", "This export has no file to download");
        }
        String base = fileName(books.get(bookId).book().getTitle());
        return job.getFormat() == Format.PDF
                ? new Download(file, base + ".pdf", "application/pdf")
                : new Download(file, base + ".epub", "application/epub+zip");
    }

    /** Exports that were queued or running when Paul stopped can't finish: mark them failed. */
    @EventListener(ApplicationReadyEvent.class)
    void failInterruptedJobs() {
        for (ExportJob job : jobs.findByStatusIn(UNFINISHED)) {
            job.fail("Paul restarted before this export finished. Please export again.", null);
            jobs.save(job);
            deleteFiles(job.getBookId(), job.getId());
        }
    }

    private void run(Plan plan, Format format) {
        try {
            if (format == Format.PDF) {
                buildPdf(plan);
            } else {
                buildEpub(plan);
            }
        } catch (JobGoneException e) {
            log.info("Export {} was removed while it ran (its book was probably deleted)", plan.jobId());
            deleteFiles(plan.bookId(), plan.jobId());
        } catch (ExportTools.ToolException e) {
            log.warn("Export {} failed: {}", plan.jobId(), e.getMessage());
            failed(plan, e.getMessage(), e.getLog());
        } catch (RuntimeException e) {
            log.error("Export {} failed", plan.jobId(), e);
            failed(plan, "Something went wrong while exporting: " + e.getMessage(), null);
        } finally {
            try {
                cleanUp(plan.bookId());
            } catch (RuntimeException e) {
                log.warn("Couldn't clean up old exports of book {}", plan.bookId(), e);
            }
        }
    }

    private void buildPdf(Plan plan) {
        Path dir = plan.dir();
        progress(plan, 1, 4, "Applying typography");
        String typeset = typography.apply(read(dir.resolve("manuscript.md")));
        int quoteWarnings = typography.check(typeset).size();
        write(dir.resolve("body.md"), typeset);
        write(dir.resolve("chapters.lua"), BookTemplates.resource("chapters.lua"));
        tools.pandoc(dir, List.of("body.md", "-f", MARKDOWN, "-t", "latex", "--sandbox", "--lua-filter=chapters.lua",
                "-o", "body.tex"));

        PrintLayout layout = PrintLayout.forTrim(plan.options().trimSize());
        int pages = typeset(plan, layout, 2, 4);
        PrintLayout needed = layout.forPages(pages);
        int steps = 4;
        if (!needed.equals(layout)) {
            // A thicker book needs a wider gutter (KDP's rule); lay it out again.
            steps = 6;
            progress(plan, 5, steps, "Widening the inside margin for " + pages + " pages");
            layout = needed;
            pages = typeset(plan, layout, 5, steps);
        }

        String fontReport = tools.pdffonts(dir.resolve(PDF_FILE));
        List<FontCheck> fonts = parseFonts(fontReport);
        boolean embedded = fonts.stream().allMatch(FontCheck::embedded);
        List<String> warnings = new ArrayList<>();
        if (pages < PrintLayout.KDP_MIN_PAGES) {
            warnings.add("KDP paperbacks need at least " + PrintLayout.KDP_MIN_PAGES + " pages; this one has "
                    + pages + ".");
        }
        if (pages > PrintLayout.KDP_MAX_PAGES) {
            warnings.add("KDP paperbacks can have at most " + PrintLayout.KDP_MAX_PAGES + " pages; this one has "
                    + pages + ".");
        }
        PdfResult result = new PdfResult(PDF_FILE, size(dir.resolve(PDF_FILE)), pages, plan.options().trimSize(),
                plan.options().paper(), layout.inner(), layout.outer(), fonts, embedded, quoteWarnings, warnings);
        if (!embedded) {
            String missing = String.join(", ", fonts.stream().filter(f -> !f.embedded()).map(FontCheck::name).toList());
            throw new ExportTools.ToolException("These fonts aren't embedded, so KDP would reject the PDF: " + missing,
                    fontReport);
        }
        keepOnly(dir, PDF_FILE);
        update(plan, job -> job.succeed(json.writeValueAsString(result)));
    }

    /** Writes book.tex, runs XeLaTeX twice (the second run fills in the contents page numbers) and counts the pages. */
    private int typeset(Plan plan, PrintLayout layout, int step, int steps) {
        Path dir = plan.dir();
        write(dir.resolve("book.tex"), BookTemplates.bookTex(plan.title(), plan.language(), plan.options(), layout,
                plan.year()));
        boolean relayout = step > 2;
        progress(plan, step, steps, relayout ? "Typesetting again with the wider margin" : "Typesetting");
        tools.xelatex(dir, "book.tex");
        progress(plan, relayout ? step : step + 1, steps, "Typesetting: filling in the contents page numbers");
        tools.xelatex(dir, "book.tex");
        progress(plan, relayout ? step + 1 : step + 2, steps, "Checking the fonts and page count");
        return parsePages(tools.pdfinfo(dir.resolve(PDF_FILE)));
    }

    private void buildEpub(Plan plan) {
        Path dir = plan.dir();
        progress(plan, 1, 3, "Applying typography");
        String typeset = typography.apply(read(dir.resolve("manuscript.md")));
        int quoteWarnings = typography.check(typeset).size();
        write(dir.resolve("body.md"), typeset);
        write(dir.resolve("book.css"), BookTemplates.resource("book.css"));
        write(dir.resolve("epub.lua"), BookTemplates.resource("epub.lua"));
        write(dir.resolve("meta.json"),
                BookTemplates.epubMetadata(json, plan.title(), plan.language(), plan.options(), plan.year()));

        progress(plan, 2, 3, "Building the EPUB");
        List<String> args = new ArrayList<>(List.of("body.md", "-f", MARKDOWN, "-t", "epub3",
                "--metadata-file=meta.json", "--css=book.css", "--lua-filter=epub.lua", "--split-level=1"));
        if (plan.options().tableOfContents()) {
            args.addAll(List.of("--toc", "--toc-depth=1"));
        }
        boolean cover = addCover(plan, args);
        args.addAll(List.of("-o", EPUB_FILE));
        tools.pandoc(dir, args);

        progress(plan, 3, 3, "Checking it with EPUBCheck");
        EpubResult result = parseEpubCheck(tools.epubcheck(dir.resolve(EPUB_FILE)), size(dir.resolve(EPUB_FILE)),
                cover, quoteWarnings);
        keepOnly(dir, EPUB_FILE);
        update(plan, job -> job.succeed(json.writeValueAsString(result)));
    }

    /** Copies the book's cover into the export and adds {@code --epub-cover-image}, if it has one. */
    private boolean addCover(Plan plan, List<String> args) {
        Optional<CoverService.CoverFile> cover = covers.file(plan.bookId());
        if (cover.isEmpty()) {
            return false;
        }
        String name = cover.get().path().getFileName().toString();
        try {
            Files.copy(cover.get().path(), plan.dir().resolve(name));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        args.add("--epub-cover-image=" + name);
        return true;
    }

    private void failed(Plan plan, String message, String toolLog) {
        try {
            update(plan, job -> job.fail(message,
                    toolLog == null || toolLog.isBlank() ? null : json.writeValueAsString(new FailureDetails(toolLog))));
        } catch (JobGoneException e) {
            // The book was deleted meanwhile; nothing to report.
        }
        deleteFiles(plan.bookId(), plan.jobId());
    }

    /** Keeps the newest finished exports of each format; older ones and their files are removed. */
    private void cleanUp(long bookId) {
        for (Format format : Format.values()) {
            List<ExportJob> finished = jobs.findByBookIdOrderByIdDesc(bookId).stream()
                    .filter(j -> j.getFormat() == format && j.isFinished())
                    .toList();
            for (ExportJob old : finished.subList(Math.min(properties.keep(), finished.size()), finished.size())) {
                jobs.delete(old);
                deleteFiles(bookId, old.getId());
            }
        }
    }

    private void progress(Plan plan, int step, int steps, String label) {
        update(plan, job -> job.progress(step, steps, label));
    }

    private void update(Plan plan, Consumer<ExportJob> change) {
        ExportJob job = jobs.findById(plan.jobId()).orElseThrow(JobGoneException::new);
        change.accept(job);
        jobs.save(job);
    }

    private ExportJob find(long bookId, long jobId) {
        books.get(bookId);
        return jobs.findByIdAndBookId(jobId, bookId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "EXPORT_NOT_FOUND", "Export not found"));
    }

    private JobView view(ExportJob job) {
        return new JobView(job.getId(), job.getFormat(), job.getStatus(), job.getStep(), job.getSteps(),
                job.getStepLabel(), job.getVersionNo(), job.getCreatedAt(), job.getFinishedAt(), job.getError(),
                job.getResult() == null ? null : json.readTree(job.getResult()));
    }

    private void deleteFiles(long bookId, long jobId) {
        try {
            storage.deleteTree(jobPrefix(bookId, jobId));
        } catch (RuntimeException e) {
            log.warn("Couldn't delete the files of export {}", jobId, e);
        }
    }

    static String jobPrefix(long bookId, long jobId) {
        return "books/" + bookId + "/exports/" + jobId;
    }

    /** A download name from the title: characters that are unsafe in file names are dropped. */
    static String fileName(String title) {
        String name = title.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "").replaceAll("\\s+", " ").strip();
        name = name.replaceAll("^\\.+", "");
        return name.isEmpty() ? "book" : name.length() > 120 ? name.substring(0, 120).strip() : name;
    }

    static int parsePages(String pdfinfo) {
        Matcher m = PAGES.matcher(pdfinfo);
        if (!m.find()) {
            throw new ExportTools.ToolException("Couldn't count the pages of the PDF", pdfinfo);
        }
        return Integer.parseInt(m.group(1));
    }

    /**
     * Reads pdffonts' table. Font types can contain spaces ("CID TrueType"), so the columns are read from the
     * right: … emb sub uni object-number generation.
     */
    static List<FontCheck> parseFonts(String pdffonts) {
        List<FontCheck> fonts = new ArrayList<>();
        boolean table = false;
        for (String line : pdffonts.split("\\R")) {
            if (line.startsWith("---")) {
                table = true;
                continue;
            }
            String[] cols = line.strip().split("\\s+");
            if (!table || cols.length < 7) {
                continue;
            }
            fonts.add(new FontCheck(cols[0], cols[cols.length - 5].equals("yes")));
        }
        return fonts;
    }

    EpubResult parseEpubCheck(String report, long fileSize, boolean cover, int quoteWarnings) {
        JsonNode root;
        try {
            root = json.readTree(report.substring(Math.max(0, report.indexOf('{'))));
        } catch (RuntimeException e) {
            throw new ExportTools.ToolException("Couldn't read EPUBCheck's report", report);
        }
        List<EpubMessage> messages = new ArrayList<>();
        int errors = 0;
        int warnings = 0;
        for (JsonNode message : root.path("messages")) {
            String severity = message.path("severity").asString("");
            if (severity.equals("ERROR") || severity.equals("FATAL")) {
                errors++;
            } else if (severity.equals("WARNING")) {
                warnings++;
            } else {
                continue;
            }
            JsonNode where = message.path("locations").path(0);
            String location = where.isMissingNode() ? "" : where.path("path").asString("")
                    + (where.path("line").asInt(-1) > 0 ? ":" + where.path("line").asInt() : "");
            messages.add(new EpubMessage(severity, message.path("message").asString(""), location));
        }
        return new EpubResult(EPUB_FILE, fileSize, errors == 0, errors, warnings,
                messages.subList(0, Math.min(50, messages.size())), cover, quoteWarnings);
    }

    private static void keepOnly(Path dir, String keep) {
        try (Stream<Path> files = Files.walk(dir)) {
            for (Path path : files.sorted(Comparator.reverseOrder()).toList()) {
                if (!path.equals(dir) && !path.equals(dir.resolve(keep))) {
                    Files.deleteIfExists(path);
                }
            }
        } catch (IOException e) {
            log.warn("Couldn't tidy {}", dir, e);
        }
    }

    private static long size(Path file) {
        try {
            return Files.size(file);
        } catch (IOException e) {
            throw new ExportTools.ToolException("The export produced no file", "");
        }
    }

    private static String read(Path file) {
        try {
            return Files.readString(file, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static void write(Path file, String content) {
        try {
            Files.writeString(file, content, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** The job's row disappeared, which happens when its book is deleted mid-export. */
    private static final class JobGoneException extends RuntimeException {}
}
