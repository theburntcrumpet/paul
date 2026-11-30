package dev.paul.book;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.util.List;
import java.util.UUID;

import dev.paul.storage.StorageService;
import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import dev.paul.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

class RetentionTest extends IntegrationTest {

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
        author = "r" + UUID.randomUUID().toString().substring(0, 8);
        users.create(author, "initial-pass");
        users.changeOwnPassword(author, "initial-pass", "settled-pass");
        bookId = books.create(author, "Kept", "", List.of()).book().getId();
    }

    private int saveContent(String content) {
        int base = books.get(bookId).book().getCurrentVersion();
        return books.saveContent(author, bookId, base, content, BookVersion.Kind.AUTOSAVE).version();
    }

    private List<Integer> versionNumbers() {
        return versions.findByBookIdOrderByVersionNoDesc(bookId).stream().map(BookVersion::getVersionNo).toList();
    }

    private String file(int versionNo) {
        return "books/" + bookId + "/versions/" + versionNo + ".md";
    }

    @Test
    void booksKeepEveryVersionByDefault() {
        for (int i = 0; i < 5; i++) {
            saveContent("draft " + i);
        }
        assertThat(books.get(bookId).book().getVersionsToKeep()).isEqualTo(Book.KEEP_ALL);
        assertThat(versionNumbers()).containsExactly(6, 5, 4, 3, 2, 1);
    }

    @Test
    void keepsOnlyTheNewestNAndDeletesTheirFiles() {
        books.setVersionsToKeep(bookId, 3);
        for (int i = 0; i < 5; i++) {
            saveContent("draft " + i);
        }

        assertThat(versionNumbers()).containsExactly(6, 5, 4);
        assertThat(storage.exists(file(1))).isFalse();
        assertThat(storage.exists(file(3))).isFalse();
        assertThat(storage.exists(file(4))).isTrue();
        assertThat(books.getContent(bookId).content()).isEqualTo("draft 4");
        assertThat(books.versionCount(bookId)).isEqualTo(3);
    }

    @Test
    void loweringTheLimitPrunesStraightAwayWithoutCreatingAVersion() {
        for (int i = 0; i < 4; i++) {
            saveContent("draft " + i);
        }

        BookService.BookView view = books.setVersionsToKeep(bookId, 2);

        assertThat(view.book().getCurrentVersion()).isEqualTo(5);
        assertThat(versionNumbers()).containsExactly(5, 4);
    }

    @Test
    void keepingOneLeavesOnlyTheCurrentVersion() {
        saveContent("first");
        saveContent("second");

        books.setVersionsToKeep(bookId, 1);

        assertThat(versionNumbers()).containsExactly(3);
        assertThat(books.getContent(bookId).content()).isEqualTo("second");
    }

    @Test
    void aFileStillUsedByAKeptMetadataVersionIsNotDeleted() {
        saveContent("the manuscript"); // v2, file versions/2.md
        books.updateMetadata(author, bookId, "Renamed", null, null); // v3 -> still versions/2.md
        books.updateMetadata(author, bookId, "Renamed again", null, null); // v4 -> still versions/2.md

        books.setVersionsToKeep(bookId, 2); // drops v1 and v2, keeps v3 and v4

        assertThat(versionNumbers()).containsExactly(4, 3);
        assertThat(storage.exists(file(1))).isFalse();
        assertThat(storage.exists(file(2))).isTrue();
        assertThat(books.getContent(bookId).content()).isEqualTo("the manuscript");
    }

    @Test
    void raisingTheLimitOrKeepingAllDeletesNothingMore() {
        books.setVersionsToKeep(bookId, 2);
        saveContent("a");
        saveContent("b");
        books.setVersionsToKeep(bookId, Book.KEEP_ALL);
        saveContent("c");

        assertThat(versionNumbers()).containsExactly(4, 3, 2);
    }

    @ParameterizedTest
    @ValueSource(ints = {0, -2, 100_001})
    void rejectsInvalidLimits(int keep) {
        assertThatThrownBy(() -> books.setVersionsToKeep(bookId, keep))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_VERSIONS_TO_KEEP"));
    }

    @Test
    void patchSetsTheLimitAndResponsesReportIt() {
        saveContent("a");
        saveContent("b");

        assertThat(mvc.patch().uri("/api/books/" + bookId).with(user(author)).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"versionsToKeep\":2}"))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("{\"versionsToKeep\":2,\"versionCount\":2,\"currentVersion\":3}");

        assertThat(mvc.patch().uri("/api/books/" + bookId).with(user(author)).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"versionsToKeep\":0}"))
                .hasStatus(HttpStatus.BAD_REQUEST);
    }
}
