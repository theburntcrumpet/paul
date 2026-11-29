package dev.paul.book;

import java.time.Instant;
import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/books")
public class BookController {

    public record BookResponse(
            long id,
            String title,
            String description,
            List<String> tags,
            int currentVersion,
            int wordCount,
            int versionsToKeep,
            long versionCount,
            Instant createdAt,
            Instant updatedAt) {}

    private BookResponse toResponse(BookService.BookView view) {
        Book book = view.book();
        return new BookResponse(book.getId(), book.getTitle(), book.getDescription(),
                book.getTags().stream().sorted(String.CASE_INSENSITIVE_ORDER).toList(),
                book.getCurrentVersion(), view.current().getWordCount(), book.getVersionsToKeep(),
                books.versionCount(book.getId()), book.getCreatedAt(), book.getUpdatedAt());
    }

    public record CreateBookRequest(@NotNull String title, String description, List<String> tags) {}

    /**
     * Fields left out (or {@code null}) are unchanged. Title, description and tags are part of the
     * book (a change creates a version); {@code versionsToKeep} is a setting (-1 = all) and does not.
     */
    public record UpdateBookRequest(String title, String description, List<String> tags, Integer versionsToKeep) {}

    public record DeleteBookRequest(String confirm) {}

    private final BookService books;

    public BookController(BookService books) {
        this.books = books;
    }

    @GetMapping
    public List<BookResponse> list() {
        return books.list().stream().map(this::toResponse).toList();
    }

    @GetMapping("/{id}")
    public BookResponse get(@PathVariable long id) {
        return toResponse(books.get(id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public BookResponse create(@Valid @RequestBody CreateBookRequest body, Authentication auth) {
        return toResponse(books.create(auth.getName(), body.title(), body.description(), body.tags()));
    }

    /** Changes title, description, tags and/or how many versions to keep. */
    @PatchMapping("/{id}")
    public BookResponse update(@PathVariable long id, @RequestBody UpdateBookRequest body, Authentication auth) {
        BookService.BookView view = books.updateMetadata(auth.getName(), id, body.title(), body.description(), body.tags());
        if (body.versionsToKeep() != null) {
            view = books.setVersionsToKeep(id, body.versionsToKeep());
        }
        return toResponse(view);
    }

    public record ContentResponse(int version, String content, int wordCount) {}

    /**
     * @param baseVersion the version the editor loaded; a stale value gets a 409
     * @param autosave {@code true} for periodic autosaves, {@code false}/absent for explicit saves
     */
    public record SaveContentRequest(@NotNull Integer baseVersion, @NotNull String content, Boolean autosave) {}

    public record SaveContentResponse(int version, int wordCount) {}

    public record ConflictResponse(String code, String message, int currentVersion) {}

    @GetMapping("/{id}/content")
    public ContentResponse content(@PathVariable long id) {
        BookService.Content content = books.getContent(id);
        return new ContentResponse(content.version(), content.content(), content.wordCount());
    }

    @PutMapping("/{id}/content")
    public SaveContentResponse saveContent(@PathVariable long id, @Valid @RequestBody SaveContentRequest body,
            Authentication auth) {
        BookVersion.Kind kind = Boolean.TRUE.equals(body.autosave()) ? BookVersion.Kind.AUTOSAVE : BookVersion.Kind.MANUAL;
        BookService.Content saved = books.saveContent(auth.getName(), id, body.baseVersion(), body.content(), kind);
        return new SaveContentResponse(saved.version(), saved.wordCount());
    }

    @ExceptionHandler(VersionConflictException.class)
    ResponseEntity<ConflictResponse> conflict(VersionConflictException e) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ConflictResponse(e.getCode(), e.getMessage(), e.getCurrentVersion()));
    }

    /** Permanently deletes a book. The body must be {@code {"confirm": "delete me"}}. */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable long id, @RequestBody(required = false) DeleteBookRequest body) {
        books.delete(id, body == null ? null : body.confirm());
    }
}
