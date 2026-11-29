package dev.paul.book;

import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import dev.paul.user.User;
import dev.paul.user.UserService;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Version history, restoring an old version, and downloading the manuscript. */
@RestController
@RequestMapping("/api/books/{id}")
public class BookHistoryController {

    public record VersionResponse(int version, String kind, String title, int wordCount, Instant createdAt,
            String createdBy) {}

    public record RevertRequest(@NotNull Integer baseVersion) {}

    private final BookService books;
    private final UserService users;

    public BookHistoryController(BookService books, UserService users) {
        this.books = books;
        this.users = users;
    }

    @GetMapping("/versions")
    public List<VersionResponse> history(@PathVariable long id) {
        Map<Long, String> names = users.list().stream().collect(Collectors.toMap(User::getId, User::getUsername));
        return books.history(id).stream()
                .map(v -> new VersionResponse(v.getVersionNo(), v.getKind().name(), v.getTitle(), v.getWordCount(),
                        v.getCreatedAt(), v.getCreatedBy() == null ? null : names.get(v.getCreatedBy())))
                .toList();
    }

    @GetMapping("/versions/{version}/content")
    public BookController.ContentResponse versionContent(@PathVariable long id, @PathVariable int version) {
        BookService.Content content = books.getContent(id, version);
        return new BookController.ContentResponse(content.version(), content.content(), content.wordCount());
    }

    @PostMapping("/versions/{version}/revert")
    public BookController.SaveContentResponse revert(@PathVariable long id, @PathVariable int version,
            @Valid @RequestBody RevertRequest body, Authentication auth) {
        BookService.Content restored = books.revert(auth.getName(), id, version, body.baseVersion());
        return new BookController.SaveContentResponse(restored.version(), restored.wordCount());
    }

    /** The manuscript as a {@code .md} download: the current version, or {@code ?version=N}. */
    @GetMapping("/download")
    public ResponseEntity<byte[]> download(@PathVariable long id, @RequestParam(required = false) Integer version) {
        BookService.BookView view = books.get(id);
        BookService.Content content = version == null ? books.getContent(id) : books.getContent(id, version);
        String filename = fileName(view.book().getTitle(), version);
        return ResponseEntity.ok()
                .contentType(new MediaType("text", "markdown", StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(filename, StandardCharsets.UTF_8).build().toString())
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(content.content().getBytes(StandardCharsets.UTF_8));
    }

    /** "A Shag for Christmas" -> "a-shag-for-christmas.md" (or "...-v12.md" for a specific version). */
    static String fileName(String title, Integer version) {
        String ascii = Normalizer.normalize(title, Normalizer.Form.NFKD).replaceAll("\\p{M}", "");
        String slug = ascii.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("(^-+|-+$)", "");
        if (slug.isEmpty()) {
            slug = "book";
        }
        if (slug.length() > 80) {
            slug = slug.substring(0, 80).replaceAll("-+$", "");
        }
        return slug + (version == null ? "" : "-v" + version) + ".md";
    }
}
