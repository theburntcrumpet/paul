package dev.paul.export;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executor;

import dev.paul.book.BookService;
import dev.paul.book.BookVersion;
import dev.paul.export.ExportJob.Format;
import dev.paul.export.ExportJob.Status;
import dev.paul.export.ExportOptions.ChapterStart;
import dev.paul.export.ExportOptions.Font;
import dev.paul.export.ExportOptions.Paper;
import dev.paul.export.ExportOptions.TrimSize;
import dev.paul.storage.StorageService;
import dev.paul.support.IntegrationTest;
import dev.paul.user.UserRepository;
import dev.paul.user.UserService;
import dev.paul.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import tools.jackson.databind.json.JsonMapper;

class ExportServiceTest extends IntegrationTest {

    @Autowired
    ExportJobRepository jobs;

    @Autowired
    ExportSettingsService settings;

    @Autowired
    BookService books;

    @Autowired
    UserService userService;

    @Autowired
    UserRepository users;

    @Autowired
    StorageService storage;

    @Autowired
    TypographyService typography;

    @Autowired
    CoverService covers;

    @Autowired
    ExportProperties properties;

    @Autowired
    JsonMapper json;

    @Autowired
    ExportService realService;

    @Autowired
    MockMvcTester mvc;

    FakeExportTools tools = new FakeExportTools();
    ExportService exports;
    String author;
    long bookId;

    @BeforeEach
    void book() {
        exports = service(Runnable::run);
        author = "e" + UUID.randomUUID().toString().substring(0, 8);
        userService.create(author, "initial-pass");
        userService.changeOwnPassword(author, "initial-pass", "settled-pass");
        bookId = books.create(author, "A Shag: for Christmas?", "", List.of()).book().getId();
        books.saveContent(author, bookId, 1, "# Chapter 1 - 24th December\n\n\"Hello,\" she said...\n",
                BookVersion.Kind.MANUAL);
        settings.save(bookId, author, ExportOptions.defaults("Matt Crumpet"));
    }

    ExportService service(Executor executor) {
        return new ExportService(jobs, settings, books, users, storage, typography, covers, tools, properties, json,
                executor);
    }

    Path jobDir(long jobId) {
        return storage.directory(ExportService.jobPrefix(bookId, jobId));
    }

    @Test
    void buildsAPrintPdf() throws Exception {
        long id = exports.start(bookId, author, Format.PDF).id();

        var job = exports.get(bookId, id);
        assertThat(job.status()).isEqualTo(Status.SUCCEEDED);
        assertThat(job.step()).isEqualTo(4);
        assertThat(job.steps()).isEqualTo(4);
        assertThat(job.versionNo()).isEqualTo(2);
        assertThat(job.result().path("pageCount").asInt()).isEqualTo(120);
        assertThat(job.result().path("allFontsEmbedded").asBoolean()).isTrue();
        assertThat(job.result().path("fonts").size()).isEqualTo(2);
        assertThat(job.result().path("innerMargin").asDouble()).isEqualTo(0.8);
        assertThat(job.result().path("trimSize").asString()).isEqualTo("T6X9");
        assertThat(job.result().path("warnings").isEmpty()).isTrue();

        assertThat(tools.calls).containsExactly("pandoc", "xelatex", "xelatex", "pdfinfo", "pdffonts");
        assertThat(tools.pandocArgs.getFirst()).containsExactly("body.md", "-f", ExportService.MARKDOWN, "-t", "latex",
                "--sandbox", "--lua-filter=chapters.lua", "-o", "body.tex");
        assertThat(tools.bookTex).contains("\\fancyhead[CE]{\\small\\itshape Matt Crumpet}");
        // Only the PDF is kept; the manuscript copy and TeX files are tidied away.
        try (var files = Files.list(jobDir(id))) {
            assertThat(files.map(p -> p.getFileName().toString())).containsExactly("book.pdf");
        }

        var download = exports.download(bookId, id);
        assertThat(download.fileName()).isEqualTo("A Shag for Christmas.pdf");
        assertThat(download.contentType()).isEqualTo("application/pdf");
        assertThat(mvc.get().uri("/api/books/" + bookId + "/export/jobs/" + id + "/download").with(user(author)))
                .hasStatusOk().hasContentType("application/pdf")
                .hasHeader("Content-Disposition",
                        "attachment; filename=\"A Shag for Christmas.pdf\"; filename*=UTF-8''A%20Shag%20for%20Christmas.pdf")
                .hasBodyTextEqualTo("%PDF-1.7 fake");
    }

    @Test
    void appliesTheTypographyPassToTheExportedCopyOnly() throws Exception {
        var executor = new ArrayList<Runnable>();
        var deferred = service(executor::add);
        long id = deferred.start(bookId, author, Format.PDF).id();

        assertThat(Files.readString(jobDir(id).resolve("manuscript.md")))
                .isEqualTo("# Chapter 1 - 24th December\n\n\"Hello,\" she said...\n");
        assertThat(deferred.get(bookId, id).status()).isEqualTo(Status.QUEUED);
        assertThat(deferred.get(bookId, id).stepLabel()).isEqualTo("Waiting to start");

        tools.failing = "xelatex"; // stop after the typography step to look at its output
        executor.getFirst().run();
        assertThat(books.getContent(bookId).content()).contains("\"Hello,\" she said...");
        assertThat(deferred.get(bookId, id).status()).isEqualTo(Status.FAILED);
    }

    @Test
    void widensTheGutterForThickBooks() {
        tools.pages = 750;

        long id = exports.start(bookId, author, Format.PDF).id();

        var job = exports.get(bookId, id);
        assertThat(job.status()).isEqualTo(Status.SUCCEEDED);
        assertThat(job.steps()).isEqualTo(6);
        assertThat(job.result().path("innerMargin").asDouble()).isEqualTo(0.875);
        assertThat(tools.calls).containsExactly("pandoc", "xelatex", "xelatex", "pdfinfo", "xelatex", "xelatex",
                "pdfinfo", "pdffonts");
        assertThat(tools.bookTex).contains("inner=0.875in");
    }

    @Test
    void warnsWhenKdpWouldRejectThePageCount() {
        tools.pages = 12;

        long id = exports.start(bookId, author, Format.PDF).id();

        assertThat(exports.get(bookId, id).result().path("warnings").get(0).asString())
                .isEqualTo("KDP paperbacks need at least 24 pages; this one has 12.");
    }

    @Test
    void failsWhenAFontIsNotEmbedded() {
        tools.pdffonts = """
                name                                 type              encoding         emb sub uni object ID
                ------------------------------------ ----------------- ---------------- --- --- --- ---------
                Helvetica                            Type 1            Custom           no  no  no       9  0
                """;

        long id = exports.start(bookId, author, Format.PDF).id();

        var job = exports.get(bookId, id);
        assertThat(job.status()).isEqualTo(Status.FAILED);
        assertThat(job.error()).isEqualTo("These fonts aren't embedded, so KDP would reject the PDF: Helvetica");
        assertThat(Files.exists(jobDir(id).resolve("book.pdf"))).isFalse();
        assertThatThrownBy(() -> exports.download(bookId, id)).isInstanceOf(ApiException.class)
                .hasMessage("This export has no file to download");
    }

    @Test
    void aToolFailureIsReportedWithTheEndOfItsLog() {
        tools.failing = "xelatex";

        long id = exports.start(bookId, author, Format.PDF).id();

        var job = exports.get(bookId, id);
        assertThat(job.status()).isEqualTo(Status.FAILED);
        assertThat(job.error()).isEqualTo("xelatex failed");
        assertThat(job.result().path("log").asString()).contains("LaTeX Error");
        assertThat(job.finishedAt()).isNotNull();
    }

    @Test
    void buildsAnEpubAndReportsEpubCheckProblems() {
        settings.save(bookId, author, new ExportOptions("Matt Crumpet", "", TrimSize.T5X8, Paper.WHITE,
                ChapterStart.RIGHT, false, Font.TEX_GYRE_PAGELLA, 11));
        tools.epubcheck = """
                {"checker": {"nError": 1}, "messages": [
                  {"ID": "RSC-005", "severity": "ERROR", "message": "Error while parsing file",
                   "locations": [{"path": "EPUB/text/ch001.xhtml", "line": 12, "column": 3}]},
                  {"ID": "OPF-085", "severity": "WARNING", "message": "dc:identifier is not a valid UUID",
                   "locations": []},
                  {"ID": "INFO-1", "severity": "INFO", "message": "ignored", "locations": []}]}""";

        long id = exports.start(bookId, author, Format.EPUB).id();

        var job = exports.get(bookId, id);
        assertThat(job.status()).isEqualTo(Status.SUCCEEDED);
        assertThat(job.steps()).isEqualTo(3);
        assertThat(tools.calls).containsExactly("pandoc", "epubcheck");
        assertThat(tools.pandocArgs.getFirst()).containsExactly("body.md", "-f", ExportService.MARKDOWN, "-t", "epub3",
                "--metadata-file=meta.json", "--css=book.css", "--lua-filter=epub.lua", "--split-level=1", "-o",
                "book.epub");
        var result = job.result();
        assertThat(result.path("valid").asBoolean()).isFalse();
        assertThat(result.path("errors").asInt()).isEqualTo(1);
        assertThat(result.path("warnings").asInt()).isEqualTo(1);
        assertThat(result.path("messages").size()).isEqualTo(2);
        assertThat(result.path("messages").get(0).path("location").asString()).isEqualTo("EPUB/text/ch001.xhtml:12");
        assertThat(exports.download(bookId, id).fileName()).isEqualTo("A Shag for Christmas.epub");
        assertThat(exports.download(bookId, id).contentType()).isEqualTo("application/epub+zip");
    }

    @Test
    void anEpubUsesTheBooksCover() throws Exception {
        covers.save(bookId, CoverServiceTest.png(1600, 2560));

        long id = exports.start(bookId, author, Format.EPUB).id();

        assertThat(tools.pandocArgs.getFirst()).contains("--epub-cover-image=cover.png");
        assertThat(exports.get(bookId, id).result().path("cover").asBoolean()).isTrue();
    }

    @Test
    void anEpubWithAContentsPageAsksPandocForOne() {
        long id = exports.start(bookId, author, Format.EPUB).id();

        assertThat(tools.pandocArgs.getFirst()).contains("--toc", "--toc-depth=1");
        assertThat(exports.get(bookId, id).result().path("valid").asBoolean()).isTrue();
    }

    @Test
    void oneExportPerFormatAtATime() {
        var queue = new ArrayList<Runnable>();
        var deferred = service(queue::add);
        deferred.start(bookId, author, Format.PDF);

        assertThatThrownBy(() -> deferred.start(bookId, author, Format.PDF)).isInstanceOf(ApiException.class)
                .hasMessageContaining("already being exported");
        assertThat(deferred.start(bookId, author, Format.EPUB).status()).isEqualTo(Status.QUEUED);
        queue.forEach(Runnable::run);
    }

    @Test
    void keepsTheNewestThreeExportsOfEachFormat() {
        List<Long> ids = new ArrayList<>();
        for (int i = 0; i < 5; i++) {
            ids.add(exports.start(bookId, author, Format.PDF).id());
        }
        long epub = exports.start(bookId, author, Format.EPUB).id();

        assertThat(exports.list(bookId)).extracting(ExportService.JobView::id)
                .containsExactly(epub, ids.get(4), ids.get(3), ids.get(2));
        assertThat(Files.exists(jobDir(ids.get(0)).resolve("book.pdf"))).isFalse();
    }

    @Test
    void exportsInterruptedByARestartAreMarkedFailed() {
        var queue = new ArrayList<Runnable>();
        long id = service(queue::add).start(bookId, author, Format.PDF).id();

        exports.failInterruptedJobs();

        var job = exports.get(bookId, id);
        assertThat(job.status()).isEqualTo(Status.FAILED);
        assertThat(job.error()).contains("Paul restarted");
    }

    @Test
    void exportingNeedsTheToolsAndAnAuthor() {
        tools.available = false;
        assertThatThrownBy(() -> exports.start(bookId, author, Format.PDF)).isInstanceOf(ApiException.class)
                .extracting(e -> ((ApiException) e).getStatus()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);

        tools.available = true;
        long other = books.create(author, "No author yet", "", List.of()).book().getId();
        String stranger = "s" + UUID.randomUUID().toString().substring(0, 8);
        userService.create(stranger, "initial-pass");
        assertThatThrownBy(() -> exports.start(other, stranger, Format.PDF)).isInstanceOf(ApiException.class)
                .hasMessage("Enter the author name for the title page");
    }

    @Test
    void deletingTheBookDeletesItsExports() {
        long id = exports.start(bookId, author, Format.PDF).id();

        books.delete(bookId, "delete me");

        assertThat(jobs.findById(id)).isEmpty();
        assertThat(Files.exists(IntegrationTest.dataDir.resolve("files/books/" + bookId))).isFalse();
    }

    @Test
    void settingsRememberThePenName() {
        long next = books.create(author, "Sequel", "", List.of()).book().getId();

        assertThat(settings.get(next, author)).isEqualTo(ExportOptions.defaults("Matt Crumpet"));
        assertThatThrownBy(() -> settings.save(next, author, new ExportOptions(" ", "", TrimSize.T6X9, Paper.CREAM,
                ChapterStart.ANY, true, Font.CRIMSON_TEXT, 12))).hasMessage("Enter the author name for the title page");
        assertThatThrownBy(() -> settings.save(next, author, new ExportOptions("A", "", TrimSize.T6X9, Paper.CREAM,
                ChapterStart.ANY, true, Font.CRIMSON_TEXT, 14))).hasMessage("The font size must be 10, 11 or 12 pt");
        assertThat(settings.save(next, author, new ExportOptions("  Pen   Name ", null, TrimSize.T5X8, Paper.WHITE,
                ChapterStart.ANY, true, Font.CRIMSON_TEXT, 11)).author()).isEqualTo("Pen Name");
    }

    @Test
    void endpoints() {
        var asAuthor = user(author);
        String base = "/api/books/" + bookId + "/export";
        long id = exports.start(bookId, author, Format.PDF).id();

        assertThat(mvc.get().uri(base + "/settings").with(asAuthor)).hasStatusOk().bodyJson().isLenientlyEqualTo("""
                {"options": {"author": "Matt Crumpet", "trimSize": "T6X9", "paper": "CREAM", "chapterStart": "ANY",
                             "tableOfContents": true, "font": "CRIMSON_TEXT", "fontSize": 12},
                 "available": false,
                 "fonts": [{"id": "CRIMSON_TEXT", "label": "Crimson Text"}, {"id": "TEX_GYRE_PAGELLA", "label": "TeX Gyre Pagella"}]}""");
        assertThat(mvc.get().uri(base + "/settings").with(asAuthor)).bodyJson()
                .extractingPath("$.trimSizes[4]").isEqualTo(java.util.Map.of("id", "T6X9", "label", "6 × 9 in",
                        "width", 6.0, "height", 9.0));
        assertThat(mvc.put().uri(base + "/settings").with(asAuthor).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"author": "M. C.", "rights": "", "trimSize": "T5X8", "paper": "WHITE", "chapterStart": "RIGHT",
                         "tableOfContents": false, "font": "TEX_GYRE_PAGELLA", "fontSize": 11}"""))
                .hasStatusOk().bodyJson().isLenientlyEqualTo("{\"options\": {\"author\": \"M. C.\", \"trimSize\": \"T5X8\"}}");
        assertThat(mvc.put().uri(base + "/settings").with(asAuthor).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"author\": \"M\", \"trimSize\": \"A4\"}")).hasStatus(HttpStatus.BAD_REQUEST);

        assertThat(mvc.get().uri(base + "/jobs").with(asAuthor)).hasStatusOk().bodyJson()
                .isLenientlyEqualTo("[{\"id\": " + id + ", \"format\": \"PDF\", \"status\": \"SUCCEEDED\"}]");
        assertThat(mvc.get().uri(base + "/jobs/" + id).with(asAuthor)).hasStatusOk().bodyJson()
                .isLenientlyEqualTo("{\"result\": {\"pageCount\": 120}}");
        assertThat(mvc.get().uri(base + "/jobs/999999").with(asAuthor)).hasStatus(HttpStatus.NOT_FOUND);
        // The real tools are switched off in tests, so starting an export through the API is refused.
        assertThat(mvc.post().uri(base + "/jobs").with(asAuthor).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"format\": \"PDF\"}")).hasStatus(HttpStatus.SERVICE_UNAVAILABLE).bodyJson()
                .isLenientlyEqualTo("{\"code\": \"EXPORT_UNAVAILABLE\"}");
        assertThat(realService.available()).isFalse();
        assertThat(mvc.get().uri(base + "/jobs")).hasStatus(HttpStatus.UNAUTHORIZED);
    }
}
