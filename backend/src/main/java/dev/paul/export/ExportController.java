package dev.paul.export;

import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.Arrays;
import java.util.List;

import dev.paul.book.BookService;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Publishing export for one book: its options, the typography check, and export jobs (start, follow,
 * download).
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
            List<FontView> fonts) {}

    public record StartRequest(ExportJob.Format format) {}

    private final BookService books;
    private final TypographyService typography;
    private final ExportSettingsService settings;
    private final ExportService exports;

    public ExportController(BookService books, TypographyService typography, ExportSettingsService settings,
            ExportService exports) {
        this.books = books;
        this.typography = typography;
        this.settings = settings;
        this.exports = exports;
    }

    @GetMapping("/typography")
    public TypographyReport typography(@PathVariable long bookId) {
        BookService.Content content = books.getContent(bookId);
        return new TypographyReport(content.version(), typography.check(typography.apply(content.content())));
    }

    @GetMapping("/settings")
    public SettingsView settings(@PathVariable long bookId, Principal principal) {
        return view(settings.get(bookId, principal.getName()));
    }

    @PutMapping("/settings")
    public SettingsView saveSettings(@PathVariable long bookId, @RequestBody ExportOptions options,
            Principal principal) {
        return view(settings.save(bookId, principal.getName(), options));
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

    private SettingsView view(ExportOptions options) {
        return new SettingsView(options, exports.available(),
                Arrays.stream(ExportOptions.TrimSize.values())
                        .map(t -> new TrimSizeView(t, t.label(), t.width(), t.height())).toList(),
                Arrays.stream(ExportOptions.Font.values()).map(f -> new FontView(f, f.family())).toList());
    }
}
