package dev.paul.document;

import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import dev.paul.document.DocumentService.Kind;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Notes ({@code /notes}) and whiteboards ({@code /whiteboards}) of a book. Both work the same way:
 * list, create, read, save (with the revision you loaded), delete.
 */
@RestController
@RequestMapping("/api/books/{bookId}/{kind:notes|whiteboards}")
public class DocumentController {

    public record CreateRequest(String title, String content) {}

    public record SaveRequest(@NotNull Integer baseRevision, String title, String content) {}

    public record ConflictResponse(String code, String message, int currentRevision) {}

    private final DocumentService documents;

    public DocumentController(DocumentService documents) {
        this.documents = documents;
    }

    private static Kind kind(String path) {
        return path.equals("notes") ? Kind.NOTE : Kind.WHITEBOARD;
    }

    @GetMapping
    public List<DocumentService.Summary> list(@PathVariable long bookId, @PathVariable String kind) {
        return documents.list(bookId, kind(kind));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public DocumentService.Document create(@PathVariable long bookId, @PathVariable String kind,
            @RequestBody CreateRequest body) {
        return documents.create(bookId, kind(kind), body.title(), body.content());
    }

    @GetMapping("/{id}")
    public DocumentService.Document get(@PathVariable long bookId, @PathVariable String kind, @PathVariable long id) {
        return documents.get(bookId, kind(kind), id);
    }

    @PutMapping("/{id}")
    public DocumentService.Document save(@PathVariable long bookId, @PathVariable String kind, @PathVariable long id,
            @Valid @RequestBody SaveRequest body) {
        return documents.save(bookId, kind(kind), id, body.baseRevision(), body.title(), body.content());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable long bookId, @PathVariable String kind, @PathVariable long id) {
        documents.delete(bookId, kind(kind), id);
    }

    @ExceptionHandler(RevisionConflictException.class)
    ResponseEntity<ConflictResponse> conflict(RevisionConflictException e) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ConflictResponse(e.getCode(), e.getMessage(), e.getCurrentRevision()));
    }
}
