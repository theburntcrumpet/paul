package dev.paul.book;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import dev.paul.storage.StorageService;
import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.json.JsonMapper;

class AutosaveCoalescingTest extends IntegrationTest {

    @Autowired
    BookService books;

    @Autowired
    BookRepository bookRepository;

    @Autowired
    BookVersionRepository versions;

    @Autowired
    StorageService storage;

    @Autowired
    UserService users;

    @Autowired
    JsonMapper json;

    @Autowired
    org.springframework.transaction.support.TransactionTemplate tx;

    String author;
    long bookId;

    @BeforeEach
    void book() {
        author = newUser();
        bookId = books.create(author, "Coalesced", "", List.of()).book().getId();
    }

    private String newUser() {
        String name = "a" + UUID.randomUUID().toString().substring(0, 8);
        users.create(name, "initial-pass");
        return name;
    }

    /** A BookService whose clock reads {@code at}; transactions are applied around each call. */
    private BookService at(Instant at) {
        BookService service = new BookService(bookRepository, versions, storage, users, json,
                Clock.fixed(at, ZoneOffset.UTC));
        return service;
    }

    private int autosave(BookService service, String who, String content) {
        return tx.execute(status -> {
            int base = service.get(bookId).book().getCurrentVersion();
            return service.saveContent(who, bookId, base, content, BookVersion.Kind.AUTOSAVE).version();
        });
    }

    private BookVersion current() {
        return books.get(bookId).current();
    }

    private List<Integer> versionNumbers() {
        return versions.findByBookIdOrderByVersionNoDesc(bookId).stream().map(BookVersion::getVersionNo).toList();
    }

    @Test
    void autosavesInTheSameWindowReplaceEachOtherButNumbersKeepRising() {
        autosave(books, author, "draft one"); // v2
        BookService sameWindow = at(current().getCreatedAt());

        int v3 = autosave(sameWindow, author, "draft two");
        int v4 = autosave(sameWindow, author, "draft three");

        assertThat(v3).isEqualTo(3);
        assertThat(v4).isEqualTo(4);
        assertThat(versionNumbers()).containsExactly(4, 1);
        assertThat(books.getContent(bookId).content()).isEqualTo("draft three");
        assertThat(storage.exists("books/" + bookId + "/versions/2.md")).isFalse();
        assertThat(storage.exists("books/" + bookId + "/versions/3.md")).isFalse();
        assertThat(storage.exists("books/" + bookId + "/versions/4.md")).isTrue();
    }

    @Test
    void aNewWindowStartsANewAutosaveVersion() {
        autosave(books, author, "morning");
        BookService later = at(current().getCreatedAt().plus(BookService.AUTOSAVE_WINDOW).plus(Duration.ofSeconds(1)));

        autosave(later, author, "afternoon");

        assertThat(versionNumbers()).containsExactly(3, 2, 1);
    }

    @Test
    void manualSavesAreNeverReplaced() {
        int base = books.get(bookId).book().getCurrentVersion();
        books.saveContent(author, bookId, base, "deliberate save", BookVersion.Kind.MANUAL); // v2
        BookService sameWindow = at(current().getCreatedAt());

        autosave(sameWindow, author, "typing after the save"); // v3, keeps v2
        autosave(sameWindow, author, "more typing"); // v4 replaces v3

        assertThat(versionNumbers()).containsExactly(4, 2, 1);
        assertThat(books.getContent(bookId, 2).content()).isEqualTo("deliberate save");
    }

    @Test
    void anotherPersonsAutosaveIsNotReplaced() {
        String coAuthor = newUser();
        autosave(books, author, "mine");
        BookService sameWindow = at(current().getCreatedAt());

        autosave(sameWindow, coAuthor, "theirs");

        assertThat(versionNumbers()).containsExactly(3, 2, 1);
    }

    @Test
    void metadataEditsBreakTheChain() {
        autosave(books, author, "text");
        books.updateMetadata(author, bookId, "Renamed", null, null); // v3 METADATA
        BookService sameWindow = at(current().getCreatedAt());

        autosave(sameWindow, author, "more text"); // v4, v2 and v3 stay

        assertThat(versionNumbers()).containsExactly(4, 3, 2, 1);
        assertThat(books.getContent(bookId, 3).content()).isEqualTo("text");
    }
}
