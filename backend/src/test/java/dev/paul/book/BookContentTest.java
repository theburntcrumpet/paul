package dev.paul.book;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import dev.paul.storage.StorageService;
import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import dev.paul.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

class BookContentTest extends IntegrationTest {

    @Autowired
    BookService books;

    @Autowired
    BookVersionRepository versions;

    @Autowired
    StorageService storage;

    @Autowired
    UserService users;

    @Autowired
    MockMvcTester mvc;

    String author;
    long bookId;

    @BeforeEach
    void book() {
        author = "c" + UUID.randomUUID().toString().substring(0, 8);
        users.create(author, "initial-pass");
        users.changeOwnPassword(author, "initial-pass", "settled-pass");
        bookId = books.create(author, "Manuscript", "", List.of()).book().getId();
    }

    private BookService.Content save(int base, String content) {
        return books.saveContent(author, bookId, base, content, BookVersion.Kind.AUTOSAVE);
    }

    @Test
    void newBooksStartWithAnEmptyManuscript() {
        BookService.Content content = books.getContent(bookId);
        assertThat(content.version()).isEqualTo(1);
        assertThat(content.content()).isEmpty();
        assertThat(content.wordCount()).isZero();
    }

    @Test
    void savingCreatesANewVersionWithItsOwnFile() {
        BookService.Content saved = save(1, "# Chapter 1 – 24th December\n\nIt was cold.");

        assertThat(saved.version()).isEqualTo(2);
        assertThat(saved.wordCount()).isEqualTo(7);
        BookVersion v2 = versions.findByBookIdAndVersionNo(bookId, 2).orElseThrow();
        assertThat(v2.getKind()).isEqualTo(BookVersion.Kind.AUTOSAVE);
        assertThat(v2.getContentPath()).isEqualTo("books/" + bookId + "/versions/2.md");
        assertThat(storage.read(v2.getContentPath())).contains("# Chapter 1 – 24th December\n\nIt was cold.");
        // Version 1 is untouched.
        assertThat(storage.read("books/" + bookId + "/versions/1.md")).contains("");
        assertThat(books.getContent(bookId).content()).isEqualTo("# Chapter 1 – 24th December\n\nIt was cold.");
        assertThat(books.get(bookId).current().getWordCount()).isEqualTo(7);
    }

    @Test
    void savingFromAStaleVersionIsAConflictAndWritesNothing() {
        save(1, "Saved on the laptop.");

        assertThatThrownBy(() -> save(1, "Typed on the phone."))
                .isInstanceOfSatisfying(VersionConflictException.class, e -> {
                    assertThat(e.getStatus()).isEqualTo(HttpStatus.CONFLICT);
                    assertThat(e.getCurrentVersion()).isEqualTo(2);
                });
        assertThat(books.getContent(bookId).content()).isEqualTo("Saved on the laptop.");
        assertThat(versions.findByBookIdOrderByVersionNoDesc(bookId)).hasSize(2);
        assertThat(storage.exists("books/" + bookId + "/versions/3.md")).isFalse();
    }

    @Test
    void savingUnchangedTextCreatesNoVersion() {
        save(1, "Same words.");

        BookService.Content again = save(2, "Same words.");

        assertThat(again.version()).isEqualTo(2);
        assertThat(versions.findByBookIdOrderByVersionNoDesc(bookId)).hasSize(2);
    }

    @Test
    void metadataEditsAfterASaveKeepTheLatestManuscript() {
        save(1, "Chapter text.");

        books.updateMetadata(author, bookId, "Renamed", null, null);

        assertThat(books.getContent(bookId)).isEqualTo(new BookService.Content(3, "Chapter text.", 2));
    }

    @Test
    void contentIsRequiredAndLimitedInSize() {
        assertThatThrownBy(() -> save(1, null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_CONTENT"));
        assertThatThrownBy(() -> save(1, "x".repeat(BookService.MAX_CONTENT_CHARS + 1)))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.getStatus()).isEqualTo(HttpStatus.CONTENT_TOO_LARGE);
                    assertThat(e.getCode()).isEqualTo("CONTENT_TOO_LARGE");
                });
        assertThatThrownBy(() -> books.saveContent(author, bookId, 1, "x", BookVersion.Kind.REVERT))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void concurrentSavesFromTheSameBaseLetExactlyOneWin() throws Exception {
        int devices = 4;
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(devices);
        try {
            List<Future<Boolean>> results = new ArrayList<>();
            for (int i = 0; i < devices; i++) {
                String text = "Device " + i + " text";
                Callable<Boolean> attempt = () -> {
                    start.await();
                    try {
                        save(1, text);
                        return true;
                    } catch (VersionConflictException e) {
                        return false;
                    }
                };
                results.add(pool.submit(attempt));
            }
            start.countDown();
            int wins = 0;
            for (Future<Boolean> result : results) {
                wins += result.get() ? 1 : 0;
            }
            assertThat(wins).isEqualTo(1);
            assertThat(versions.findByBookIdOrderByVersionNoDesc(bookId)).hasSize(2);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void contentEndpointsRoundTripAndReportConflicts() {
        var asAuthor = user(author).roles("USER");

        assertThat(mvc.get().uri("/api/books/" + bookId + "/content").with(asAuthor)).hasStatusOk()
                .bodyJson().isLenientlyEqualTo("{\"version\":1,\"content\":\"\",\"wordCount\":0}");

        assertThat(mvc.put().uri("/api/books/" + bookId + "/content").with(asAuthor).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"baseVersion\":1,\"content\":\"Hello world\",\"autosave\":true}"))
                .hasStatusOk()
                .bodyJson().isLenientlyEqualTo("{\"version\":2,\"wordCount\":2}");
        assertThat(versions.findByBookIdAndVersionNo(bookId, 2).orElseThrow().getKind())
                .isEqualTo(BookVersion.Kind.AUTOSAVE);

        assertThat(mvc.put().uri("/api/books/" + bookId + "/content").with(asAuthor).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"baseVersion\":1,\"content\":\"Stale\"}"))
                .hasStatus(HttpStatus.CONFLICT)
                .bodyJson().isLenientlyEqualTo("{\"code\":\"VERSION_CONFLICT\",\"currentVersion\":2}");

        assertThat(mvc.put().uri("/api/books/" + bookId + "/content").with(asAuthor).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"baseVersion\":2,\"content\":\"Explicit save\"}"))
                .hasStatusOk();
        assertThat(versions.findByBookIdAndVersionNo(bookId, 3).orElseThrow().getKind())
                .isEqualTo(BookVersion.Kind.MANUAL);
    }

    @Test
    void contentEndpointsValidateAndProtect() {
        var asAuthor = user(author).roles("USER");

        assertThat(mvc.put().uri("/api/books/" + bookId + "/content").with(asAuthor).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"content\":\"x\"}"))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("VALIDATION"));
        assertThat(mvc.put().uri("/api/books/" + bookId + "/content").with(asAuthor)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"baseVersion\":1,\"content\":\"x\"}"))
                .hasStatus(HttpStatus.FORBIDDEN);
        assertThat(mvc.get().uri("/api/books/" + bookId + "/content")).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.get().uri("/api/books/" + Long.MAX_VALUE + "/content").with(asAuthor))
                .hasStatus(HttpStatus.NOT_FOUND);
    }
}
