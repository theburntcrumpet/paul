package dev.paul.book;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import dev.paul.storage.StorageService;
import dev.paul.user.UserService;
import dev.paul.web.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;

/**
 * Books and their versions. Every change creates a new immutable {@link BookVersion}; the book row
 * holds the current metadata and version number. All users can see and change all books.
 */
@Service
@Transactional
public class BookService {

    public static final String DELETE_CONFIRMATION = "delete me";
    static final int MAX_TITLE = 200;
    static final int MAX_DESCRIPTION = 5000;
    static final int MAX_TAGS = 20;
    static final int MAX_TAG_LENGTH = 40;
    /** Roughly 1.5 million words: far beyond any novel, small enough to keep in memory. */
    static final int MAX_CONTENT_CHARS = 10_000_000;
    static final int MAX_VERSIONS_TO_KEEP = 100_000;
    /** Autosaves within the same window of the clock replace each other (see {@code replacesAutosave}). */
    static final java.time.Duration AUTOSAVE_WINDOW = java.time.Duration.ofMinutes(10);

    private static final Logger log = LoggerFactory.getLogger(BookService.class);

    private final BookRepository books;
    private final BookVersionRepository versions;
    private final StorageService storage;
    private final UserService users;
    private final JsonMapper json;
    private final java.time.Clock clock;

    @org.springframework.beans.factory.annotation.Autowired
    BookService(BookRepository books, BookVersionRepository versions, StorageService storage, UserService users,
            JsonMapper json) {
        this(books, versions, storage, users, json, java.time.Clock.systemUTC());
    }

    BookService(BookRepository books, BookVersionRepository versions, StorageService storage, UserService users,
            JsonMapper json, java.time.Clock clock) {
        this.books = books;
        this.versions = versions;
        this.storage = storage;
        this.users = users;
        this.json = json;
        this.clock = clock;
    }

    /** A book with the details of its current version. */
    public record BookView(Book book, BookVersion current) {}

    /** Creates a book at version 1 with an empty manuscript. */
    public BookView create(String username, String title, String description, List<String> tags) {
        Long userId = users.getByUsername(username).getId();
        Book book = books.save(new Book(cleanTitle(title), cleanDescription(description), cleanTags(tags), userId));
        int versionNo = book.nextVersion();
        String content = "";
        String key = Manuscripts.contentKey(book.getId(), versionNo);
        storage.write(key, content);
        deleteFilesIfRolledBack(book.getId());
        BookVersion version = versions.save(snapshot(book, versionNo, BookVersion.Kind.CREATE, key,
                Manuscripts.sha256(content), Manuscripts.wordCount(content), userId));
        return new BookView(book, version);
    }

    @Transactional(readOnly = true)
    public List<BookView> list() {
        List<BookView> result = new ArrayList<>();
        for (Book book : books.findAllByOrderByUpdatedAtDesc()) {
            result.add(new BookView(book, currentVersionOf(book)));
        }
        return result;
    }

    @Transactional(readOnly = true)
    public BookView get(long id) {
        Book book = find(id);
        return new BookView(book, currentVersionOf(book));
    }

    /**
     * Changes title, description and/or tags ({@code null} leaves a field unchanged). Creates a
     * METADATA version that reuses the current manuscript file; does nothing if nothing changed.
     */
    public BookView updateMetadata(String username, long id, String title, String description, List<String> tags) {
        Book book = find(id);
        BookVersion current = currentVersionOf(book);
        String newTitle = title == null ? book.getTitle() : cleanTitle(title);
        String newDescription = description == null ? book.getDescription() : cleanDescription(description);
        Set<String> newTags = tags == null ? book.getTags() : cleanTags(tags);
        if (newTitle.equals(book.getTitle()) && newDescription.equals(book.getDescription())
                && newTags.equals(book.getTags())) {
            return new BookView(book, current);
        }
        book.setMetadata(newTitle, newDescription, newTags);
        int versionNo = book.nextVersion();
        BookVersion version = versions.save(snapshot(book, versionNo, BookVersion.Kind.METADATA,
                current.getContentPath(), current.getContentSha256(), current.getWordCount(),
                users.getByUsername(username).getId()));
        applyRetention(book);
        return new BookView(book, version);
    }

    /**
     * Sets how many versions to keep ({@value Book#KEEP_ALL} = all) and prunes immediately. This is
     * a setting, not a change to the book, so it does not create a version.
     */
    public BookView setVersionsToKeep(long id, int versionsToKeep) {
        if (versionsToKeep != Book.KEEP_ALL && (versionsToKeep < 1 || versionsToKeep > MAX_VERSIONS_TO_KEEP)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_VERSIONS_TO_KEEP",
                    "Keep all versions (-1) or between 1 and " + MAX_VERSIONS_TO_KEEP);
        }
        Book book = find(id);
        book.setVersionsToKeep(versionsToKeep);
        applyRetention(book);
        return new BookView(book, currentVersionOf(book));
    }

    /** Sets the language used for spelling and grammar checks. A setting: no new version. */
    public BookView setLanguage(long id, String language) {
        Book book = find(id);
        book.setLanguage(dev.paul.check.Languages.validate(language));
        return new BookView(book, currentVersionOf(book));
    }

    @Transactional(readOnly = true)
    public long versionCount(long id) {
        return versions.countByBookId(id);
    }

    /**
     * Deletes all but the newest {@code versionsToKeep} versions. The current version is always the
     * newest, so it always survives. A manuscript file is only deleted once no remaining version
     * points at it (metadata-only versions share the previous version's file).
     */
    void applyRetention(Book book) {
        int keep = book.getVersionsToKeep();
        if (keep == Book.KEEP_ALL) {
            return;
        }
        List<BookVersion> all = versions.findByBookIdOrderByVersionNoDesc(book.getId());
        if (all.size() <= keep) {
            return;
        }
        List<BookVersion> kept = all.subList(0, keep);
        List<BookVersion> doomed = all.subList(keep, all.size());
        Set<String> stillUsed = new LinkedHashSet<>();
        kept.forEach(v -> stillUsed.add(v.getContentPath()));
        Set<String> orphaned = new LinkedHashSet<>();
        doomed.stream().map(BookVersion::getContentPath).filter(p -> !stillUsed.contains(p)).forEach(orphaned::add);
        versions.deleteAllInBatch(doomed);
        runAfterCommit(() -> orphaned.forEach(path -> {
            try {
                storage.delete(path);
            } catch (RuntimeException e) {
                log.warn("Could not delete old manuscript {}", path, e);
            }
        }));
    }

    /** The manuscript of the current version. */
    public record Content(int version, String content, int wordCount) {}

    @Transactional(readOnly = true)
    public Content getContent(long id) {
        BookVersion current = currentVersionOf(find(id));
        return new Content(current.getVersionNo(), readContent(current), current.getWordCount());
    }

    /**
     * Saves a new manuscript. {@code baseVersion} is the version the editor started from; if the
     * book has moved on since (another device saved), nothing is written and a 409
     * {@code VERSION_CONFLICT} tells the client which version is now current. Saving text identical
     * to the current version creates no new version.
     */
    public Content saveContent(String username, long id, int baseVersion, String content, BookVersion.Kind kind) {
        if (kind != BookVersion.Kind.AUTOSAVE && kind != BookVersion.Kind.MANUAL) {
            throw new IllegalArgumentException("Content saves are AUTOSAVE or MANUAL, not " + kind);
        }
        if (content == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_CONTENT", "Content is required");
        }
        if (content.length() > MAX_CONTENT_CHARS) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "CONTENT_TOO_LARGE",
                    "Manuscripts are limited to " + MAX_CONTENT_CHARS / 1_000_000 + " million characters");
        }
        Book book = find(id);
        BookVersion current = currentVersionOf(book);
        if (baseVersion != book.getCurrentVersion()) {
            throw new VersionConflictException(book.getCurrentVersion());
        }
        String sha = Manuscripts.sha256(content);
        if (sha.equals(current.getContentSha256())) {
            return new Content(current.getVersionNo(), content, current.getWordCount());
        }
        Long userId = users.getByUsername(username).getId();
        boolean coalesce = kind == BookVersion.Kind.AUTOSAVE && replacesAutosave(current, userId);
        BookVersion saved = writeContentVersion(book, kind, content, sha, userId);
        if (coalesce) {
            versions.delete(current);
            String oldFile = current.getContentPath();
            runAfterCommit(() -> storage.delete(oldFile));
        }
        return new Content(saved.getVersionNo(), content, saved.getWordCount());
    }

    /**
     * Autosaves are frequent; keeping every one would store a full copy of the manuscript every
     * few seconds. An autosave replaces the current version when that is also an autosave by the
     * same person in the same {@link #AUTOSAVE_WINDOW} of the clock, so history keeps roughly one
     * autosave per window. The new version still gets a new number, so other devices still see
     * that the book changed. Manual saves, reverts and metadata edits are never replaced.
     */
    private boolean replacesAutosave(BookVersion current, Long userId) {
        if (current.getKind() != BookVersion.Kind.AUTOSAVE || !java.util.Objects.equals(current.getCreatedBy(), userId)) {
            return false;
        }
        long window = AUTOSAVE_WINDOW.toMillis();
        return current.getCreatedAt().toEpochMilli() / window == clock.millis() / window;
    }

    /** Creates a new version of {@code book} whose manuscript is {@code content}. */
    BookVersion writeContentVersion(Book book, BookVersion.Kind kind, String content, String sha, Long userId) {
        int versionNo = book.nextVersion();
        String key = Manuscripts.contentKey(book.getId(), versionNo);
        storage.write(key, content);
        deleteFileIfRolledBack(key);
        BookVersion version = versions.save(snapshot(book, versionNo, kind, key, sha, Manuscripts.wordCount(content), userId));
        applyRetention(book);
        return version;
    }

    String readContent(BookVersion version) {
        return storage.read(version.getContentPath()).orElseThrow(() -> new IllegalStateException(
                "Manuscript file missing for book " + version.getBookId() + " v" + version.getVersionNo()));
    }

    /** Every surviving version, newest first. */
    @Transactional(readOnly = true)
    public List<BookVersion> history(long id) {
        return versions.findByBookIdOrderByVersionNoDesc(find(id).getId());
    }

    /** The manuscript as it was at {@code versionNo}. */
    @Transactional(readOnly = true)
    public Content getContent(long id, int versionNo) {
        BookVersion version = findVersion(find(id), versionNo);
        return new Content(version.getVersionNo(), readContent(version), version.getWordCount());
    }

    /**
     * Restores the manuscript from an older version as a <em>new</em> REVERT version, so the
     * revert itself can be undone and no history is lost. Title, description and tags stay as they
     * are. Like saves, it needs the version the client is looking at, so a revert can't silently
     * discard work saved from another device.
     */
    public Content revert(String username, long id, int versionNo, int baseVersion) {
        Book book = find(id);
        BookVersion source = findVersion(book, versionNo);
        if (baseVersion != book.getCurrentVersion()) {
            throw new VersionConflictException(book.getCurrentVersion());
        }
        if (versionNo == book.getCurrentVersion()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "ALREADY_CURRENT", "That is already the current version");
        }
        String content = readContent(source);
        BookVersion restored = writeContentVersion(book, BookVersion.Kind.REVERT, content, source.getContentSha256(),
                users.getByUsername(username).getId());
        return new Content(restored.getVersionNo(), content, restored.getWordCount());
    }

    private BookVersion findVersion(Book book, int versionNo) {
        return versions.findByBookIdAndVersionNo(book.getId(), versionNo)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "VERSION_NOT_FOUND",
                        "Version " + versionNo + " doesn't exist (it may have been cleaned up)"));
    }

    /** Deletes the book, its versions and its files. The caller must send {@value #DELETE_CONFIRMATION}. */
    public void delete(long id, String confirmation) {
        if (confirmation == null || !DELETE_CONFIRMATION.equals(confirmation.strip().toLowerCase(Locale.ROOT))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "CONFIRMATION_REQUIRED",
                    "Type \"" + DELETE_CONFIRMATION + "\" to delete this book");
        }
        Book book = find(id);
        books.delete(book);
        String prefix = Manuscripts.bookPrefix(id);
        runAfterCommit(() -> storage.deleteTree(prefix));
    }

    private Book find(long id) {
        return books.findById(id)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "BOOK_NOT_FOUND", "Book not found"));
    }

    private BookVersion currentVersionOf(Book book) {
        return versions.findByBookIdAndVersionNo(book.getId(), book.getCurrentVersion())
                .orElseThrow(() -> new IllegalStateException(
                        "Book " + book.getId() + " has no version " + book.getCurrentVersion()));
    }

    private BookVersion snapshot(Book book, int versionNo, BookVersion.Kind kind, String contentPath,
            String sha, int wordCount, Long userId) {
        return new BookVersion(book.getId(), versionNo, kind, book.getTitle(), book.getDescription(),
                json.writeValueAsString(book.getTags().stream().sorted(String.CASE_INSENSITIVE_ORDER).toList()),
                contentPath, sha, wordCount, userId);
    }

    /** Files are written before the transaction commits; remove them again if it rolls back. */
    private void deleteFilesIfRolledBack(long bookId) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status == STATUS_ROLLED_BACK) {
                        safeDeleteTree(Manuscripts.bookPrefix(bookId));
                    }
                }
            });
        }
    }

    private void deleteFileIfRolledBack(String key) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status == STATUS_ROLLED_BACK) {
                        try {
                            storage.delete(key);
                        } catch (RuntimeException e) {
                            log.warn("Could not clean up {} after a rolled-back transaction", key, e);
                        }
                    }
                }
            });
        }
    }

    private void runAfterCommit(Runnable action) {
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

    private void safeDeleteTree(String prefix) {
        try {
            storage.deleteTree(prefix);
        } catch (RuntimeException e) {
            log.warn("Could not clean up {} after a rolled-back transaction", prefix, e);
        }
    }

    static String cleanTitle(String title) {
        String clean = title == null ? "" : title.strip().replaceAll("\\s+", " ");
        if (clean.isEmpty() || clean.length() > MAX_TITLE) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_TITLE",
                    "Title must be between 1 and " + MAX_TITLE + " characters");
        }
        return clean;
    }

    static String cleanDescription(String description) {
        String clean = description == null ? "" : description.strip();
        if (clean.length() > MAX_DESCRIPTION) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_DESCRIPTION",
                    "Description must be at most " + MAX_DESCRIPTION + " characters");
        }
        return clean;
    }

    /** Trims and de-duplicates tags case-insensitively, keeping the first spelling. */
    static Set<String> cleanTags(List<String> tags) {
        Map<String, String> unique = new LinkedHashMap<>();
        for (String tag : tags == null ? List.<String>of() : tags) {
            String clean = tag == null ? "" : tag.strip().replaceAll("\\s+", " ");
            if (clean.isEmpty()) {
                continue;
            }
            if (clean.length() > MAX_TAG_LENGTH) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_TAG",
                        "Tags must be at most " + MAX_TAG_LENGTH + " characters");
            }
            unique.putIfAbsent(clean.toLowerCase(Locale.ROOT), clean);
        }
        if (unique.size() > MAX_TAGS) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "TOO_MANY_TAGS", "A book can have at most " + MAX_TAGS + " tags");
        }
        return new LinkedHashSet<>(unique.values());
    }
}
