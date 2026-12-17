package dev.paul.document;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;

import dev.paul.book.BookService;
import dev.paul.storage.StorageService;
import dev.paul.web.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A book's notes and whiteboards. Saving replaces the content (no version history), but every
 * save names the revision it started from, so one device can't silently overwrite another's.
 */
@Service
@Transactional
public class DocumentService {

    public enum Kind {
        NOTE("notes", ".md", "Untitled note"),
        WHITEBOARD("whiteboards", ".excalidraw.json", "Untitled whiteboard");

        final String folder;
        final String extension;
        final String defaultTitle;

        Kind(String folder, String extension, String defaultTitle) {
            this.folder = folder;
            this.extension = extension;
            this.defaultTitle = defaultTitle;
        }
    }

    static final int MAX_TITLE = 200;
    static final int MAX_NOTE_CHARS = 2_000_000;
    /** Whiteboards can embed images, so allow more. */
    static final int MAX_WHITEBOARD_CHARS = 15_000_000;
    static final String EMPTY_WHITEBOARD = "{\"type\":\"excalidraw\",\"version\":2,\"elements\":[],\"appState\":{},\"files\":{}}";

    private static final Logger log = LoggerFactory.getLogger(DocumentService.class);

    public record Summary(long id, String title, int revision, Instant createdAt, Instant updatedAt) {}

    public record Document(long id, String title, int revision, String content, Instant updatedAt) {}

    private final JdbcTemplate jdbc;
    private final StorageService storage;
    private final BookService books;
    private final JsonMapper json;

    public DocumentService(JdbcTemplate jdbc, StorageService storage, BookService books, JsonMapper json) {
        this.jdbc = jdbc;
        this.storage = storage;
        this.books = books;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public List<Summary> list(long bookId, Kind kind) {
        books.get(bookId);
        return jdbc.query("SELECT * FROM book_documents WHERE book_id = ? AND kind = ? ORDER BY updated_at DESC, id DESC",
                DocumentService::summary, bookId, kind.name());
    }

    @Transactional(readOnly = true)
    public Document get(long bookId, Kind kind, long id) {
        Summary s = find(bookId, kind, id);
        String content = storage.read(key(bookId, kind, id)).orElseThrow(
                () -> new IllegalStateException("Missing file for " + kind + " " + id));
        return new Document(s.id(), s.title(), s.revision(), content, s.updatedAt());
    }

    public Document create(long bookId, Kind kind, String rawTitle, String rawContent) {
        books.get(bookId);
        String title = cleanTitle(rawTitle, kind);
        String content = cleanContent(kind, rawContent == null ? (kind == Kind.WHITEBOARD ? EMPTY_WHITEBOARD : "") : rawContent);
        Instant now = Instant.now();
        GeneratedKeyHolder key = new GeneratedKeyHolder();
        jdbc.update(con -> {
            var ps = con.prepareStatement("""
                    INSERT INTO book_documents (book_id, kind, title, revision, created_at, updated_at)
                    VALUES (?, ?, ?, 1, ?, ?)""", new String[] {"id"});
            ps.setLong(1, bookId);
            ps.setString(2, kind.name());
            ps.setString(3, title);
            ps.setTimestamp(4, Timestamp.from(now));
            ps.setTimestamp(5, Timestamp.from(now));
            return ps;
        }, key);
        long id = key.getKey().longValue();
        String file = key(bookId, kind, id);
        storage.write(file, content);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            // Don't leave a file behind for a document that was never created.
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status == STATUS_ROLLED_BACK) {
                        try {
                            storage.delete(file);
                        } catch (RuntimeException e) {
                            log.warn("Could not clean up {}", file, e);
                        }
                    }
                }
            });
        }
        return new Document(id, title, 1, content, now);
    }

    /**
     * Replaces the title and/or content. {@code baseRevision} is the revision the client loaded;
     * if someone has saved since, nothing changes and a 409 {@code REVISION_CONFLICT} says which
     * revision is current.
     */
    public Document save(long bookId, Kind kind, long id, int baseRevision, String rawTitle, String rawContent) {
        Summary current = find(bookId, kind, id);
        if (baseRevision != current.revision()) {
            throw new RevisionConflictException(current.revision());
        }
        String title = rawTitle == null ? current.title() : cleanTitle(rawTitle, kind);
        Instant now = Instant.now();
        int revision = current.revision() + 1;
        jdbc.update("UPDATE book_documents SET title = ?, revision = ?, updated_at = ? WHERE id = ?",
                title, revision, Timestamp.from(now), id);
        String content;
        if (rawContent != null) {
            content = cleanContent(kind, rawContent);
            storage.write(key(bookId, kind, id), content);
        } else {
            content = storage.read(key(bookId, kind, id)).orElse("");
        }
        return new Document(id, title, revision, content, now);
    }

    public void delete(long bookId, Kind kind, long id) {
        find(bookId, kind, id);
        jdbc.update("DELETE FROM book_documents WHERE id = ?", id);
        String file = key(bookId, kind, id);
        afterCommit(() -> storage.delete(file));
    }

    private Summary find(long bookId, Kind kind, long id) {
        books.get(bookId);
        List<Summary> found = jdbc.query("SELECT * FROM book_documents WHERE id = ? AND book_id = ? AND kind = ?",
                DocumentService::summary, id, bookId, kind.name());
        if (found.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, kind.name() + "_NOT_FOUND",
                    (kind == Kind.NOTE ? "Note" : "Whiteboard") + " not found");
        }
        return found.getFirst();
    }

    private void afterCommit(Runnable action) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    action.run();
                }
            });
        } else {
            action.run();
        }
    }

    static String key(long bookId, Kind kind, long id) {
        return "books/" + bookId + "/" + kind.folder + "/" + id + kind.extension;
    }

    private static String cleanTitle(String raw, Kind kind) {
        String title = raw == null || raw.isBlank() ? kind.defaultTitle : raw.strip().replaceAll("\\s+", " ");
        if (title.length() > MAX_TITLE) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_TITLE", "Titles are at most " + MAX_TITLE + " characters");
        }
        return title;
    }

    private String cleanContent(Kind kind, String content) {
        int max = kind == Kind.NOTE ? MAX_NOTE_CHARS : MAX_WHITEBOARD_CHARS;
        if (content.length() > max) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "CONTENT_TOO_LARGE",
                    (kind == Kind.NOTE ? "Notes" : "Whiteboards") + " are limited to " + max / 1_000_000 + " million characters");
        }
        if (kind == Kind.WHITEBOARD) {
            try {
                JsonNode scene = json.readTree(content);
                if (scene == null || !scene.isObject() || !scene.path("elements").isArray()) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_WHITEBOARD",
                            "That isn't an Excalidraw drawing");
                }
            } catch (JacksonException e) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_WHITEBOARD", "That isn't an Excalidraw drawing");
            }
        }
        return content;
    }

    private static Summary summary(ResultSet rs, int row) throws SQLException {
        return new Summary(rs.getLong("id"), rs.getString("title"), rs.getInt("revision"),
                rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("updated_at").toInstant());
    }
}
