package dev.paul.export;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.Arrays;
import java.util.List;

import dev.paul.book.BookService;
import dev.paul.web.ApiException;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Publishing export for one book: its options, the typography check, the Kindle cover image, and
 * export jobs (start, follow, download).
 */
@RestController
@RequestMapping("/api/books/{bookId}/export")
public class ExportController {

    /** The typography check of the current manuscript, before exporting. */
    public record TypographyReport(int version, List<TypographyService.QuoteWarning> warnings) {}

    public record TrimSizeView(ExportOptions.TrimSize id, String label, double width, double height) {}

    public record FontView(ExportOptions.Font id, String label) {}

    /** The book's options, plus the choices the export page offers and whether exporting works here. */
    public record SettingsView(ExportOptions options, boolean available, List<TrimSizeView> trimSizes,
            List<FontView> fonts, CoverService.CoverInfo cover) {}

    public record StartRequest(ExportJob.Format format) {}

    private final BookService books;
    private final TypographyService typography;
    private final ExportSettingsService settings;
    private final ExportService exports;
    private final CoverService covers;

    public ExportController(BookService books, TypographyService typography, ExportSettingsService settings,
            ExportService exports, CoverService covers) {
        this.books = books;
        this.typography = typography;
        this.settings = settings;
        this.exports = exports;
        this.covers = covers;
    }

    @GetMapping("/typography")
    public TypographyReport typography(@PathVariable long bookId) {
        BookService.Content content = books.getContent(bookId);
        return new TypographyReport(content.version(), typography.check(typography.apply(content.content())));
    }

    @GetMapping("/settings")
    public SettingsView settings(@PathVariable long bookId, Principal principal) {
        return view(bookId, settings.get(bookId, principal.getName()));
    }

    @PutMapping("/settings")
    public SettingsView saveSettings(@PathVariable long bookId, @RequestBody ExportOptions options,
            Principal principal) {
        return view(bookId, settings.save(bookId, principal.getName(), options));
    }

    @GetMapping("/jobs")
    public List<ExportService.JobView> jobs(@PathVariable long bookId) {
        return exports.list(bookId);
    }

    @PostMapping("/jobs")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public ExportService.JobView start(@PathVariable long bookId, @RequestBody StartRequest body,
            Principal principal) {
        return exports.start(bookId, principal.getName(), body.format());
    }

    @GetMapping("/jobs/{jobId}")
    public ExportService.JobView job(@PathVariable long bookId, @PathVariable long jobId) {
        return exports.get(bookId, jobId);
    }

    @GetMapping("/jobs/{jobId}/download")
    public ResponseEntity<Resource> download(@PathVariable long bookId, @PathVariable long jobId) {
        ExportService.Download download = exports.download(bookId, jobId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(download.contentType()))
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename(download.fileName(), StandardCharsets.UTF_8).build().toString())
                .body(new FileSystemResource(download.file()));
    }

    /** The Kindle cover image for EPUB exports. */
    @GetMapping("/cover")
    public ResponseEntity<Resource> cover(@PathVariable long bookId) {
        CoverService.CoverFile cover = covers.file(bookId).orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "NO_COVER", "This book has no cover image"));
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(cover.type().contentType()))
                .cacheControl(CacheControl.noCache())
                .body(new FileSystemResource(cover.path()));
    }

    /** Uploads the cover as the request body (a JPEG or PNG). */
    @PutMapping("/cover")
    public CoverService.CoverInfo uploadCover(@PathVariable long bookId, InputStream body) throws IOException {
        return covers.save(bookId, body.readNBytes(CoverService.MAX_BYTES + 1));
    }

    @DeleteMapping("/cover")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteCover(@PathVariable long bookId) {
        covers.delete(bookId);
    }

    private SettingsView view(long bookId, ExportOptions options) {
        return new SettingsView(options, exports.available(),
                Arrays.stream(ExportOptions.TrimSize.values())
                        .map(t -> new TrimSizeView(t, t.label(), t.width(), t.height())).toList(),
                Arrays.stream(ExportOptions.Font.values()).map(f -> new FontView(f, f.family())).toList(),
                covers.info(bookId).orElse(null));
    }
}
