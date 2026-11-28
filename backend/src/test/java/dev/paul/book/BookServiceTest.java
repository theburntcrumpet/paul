package dev.paul.book;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Collections;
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

class BookServiceTest extends IntegrationTest {

    @Autowired
    BookService books;

    @Autowired
    BookVersionRepository versions;

    @Autowired
    StorageService storage;

    @Autowired
    UserService users;

    String author;

    @BeforeEach
    void author() {
        author = "author" + UUID.randomUUID().toString().substring(0, 8);
        users.create(author, "initial-pass");
    }

    private BookService.BookView create(String title) {
        return books.create(author, title, "A story", List.of("Christmas", "comedy"));
    }

    @Test
    void createsABookAtVersionOneWithAnEmptyManuscriptFile() {
        BookService.BookView view = create("  A Shag   for Christmas ");

        Book book = view.book();
        assertThat(book.getId()).isNotNull();
        assertThat(book.getTitle()).isEqualTo("A Shag for Christmas");
        assertThat(book.getDescription()).isEqualTo("A story");
        assertThat(book.getTags()).containsExactlyInAnyOrder("Christmas", "comedy");
        assertThat(book.getCurrentVersion()).isEqualTo(1);
        assertThat(book.getCreatedBy()).isEqualTo(users.getByUsername(author).getId());

        BookVersion v1 = view.current();
        assertThat(v1.getVersionNo()).isEqualTo(1);
        assertThat(v1.getKind()).isEqualTo(BookVersion.Kind.CREATE);
        assertThat(v1.getContentPath()).isEqualTo("books/" + book.getId() + "/versions/1.md");
        assertThat(v1.getWordCount()).isZero();
        assertThat(v1.getTagsJson()).isEqualTo("[\"Christmas\",\"comedy\"]");
        assertThat(storage.read(v1.getContentPath())).contains("");
    }

    @Test
    void editingMetadataCreatesAVersionThatSharesTheManuscript() {
        BookService.BookView created = create("Draft title");
        long id = created.book().getId();

        BookService.BookView updated = books.updateMetadata(author, id, "Final title", null, List.of("comedy"));

        assertThat(updated.book().getTitle()).isEqualTo("Final title");
        assertThat(updated.book().getDescription()).isEqualTo("A story");
        assertThat(updated.book().getTags()).containsExactly("comedy");
        assertThat(updated.book().getCurrentVersion()).isEqualTo(2);
        BookVersion v2 = updated.current();
        assertThat(v2.getKind()).isEqualTo(BookVersion.Kind.METADATA);
        assertThat(v2.getContentPath()).isEqualTo(created.current().getContentPath());
        assertThat(v2.getContentSha256()).isEqualTo(created.current().getContentSha256());

        // The old version keeps the old metadata.
        assertThat(versions.findByBookIdOrderByVersionNoDesc(id))
                .extracting(BookVersion::getVersionNo, BookVersion::getTitle)
                .containsExactly(
                        org.assertj.core.groups.Tuple.tuple(2, "Final title"),
                        org.assertj.core.groups.Tuple.tuple(1, "Draft title"));
    }

    @Test
    void editingWithNoActualChangeCreatesNoVersion() {
        long id = create("Same").book().getId();

        BookService.BookView result = books.updateMetadata(author, id, " Same ", "A story", List.of("comedy", "Christmas"));

        assertThat(result.book().getCurrentVersion()).isEqualTo(1);
        assertThat(versions.findByBookIdOrderByVersionNoDesc(id)).hasSize(1);
    }

    @Test
    void changingOnlyATagsCapitalisationIsAChange() {
        long id = create("Caps").book().getId();

        BookService.BookView result = books.updateMetadata(author, id, null, null, List.of("comedy", "CHRISTMAS"));

        assertThat(result.book().getTags()).containsExactlyInAnyOrder("comedy", "CHRISTMAS");
        assertThat(result.book().getCurrentVersion()).isEqualTo(2);
    }

    @Test
    void clearingTagsAndDescriptionIsAChange() {
        long id = create("Tagged").book().getId();

        BookService.BookView result = books.updateMetadata(author, id, null, "", List.of());

        assertThat(result.book().getTags()).isEmpty();
        assertThat(result.book().getDescription()).isEmpty();
        assertThat(result.book().getCurrentVersion()).isEqualTo(2);
    }

    @Test
    void listsMostRecentlyUpdatedFirstAndGetsByIdWithCurrentVersion() {
        long older = create("Older").book().getId();
        long newer = create("Newer").book().getId();
        books.updateMetadata(author, older, "Older, edited", null, null);

        List<Long> ids = books.list().stream().map(v -> v.book().getId()).toList();
        assertThat(ids.indexOf(older)).isLessThan(ids.indexOf(newer));

        BookService.BookView fetched = books.get(older);
        assertThat(fetched.book().getTitle()).isEqualTo("Older, edited");
        assertThat(fetched.current().getVersionNo()).isEqualTo(2);
    }

    @Test
    void deletingRequiresTheExactConfirmation() {
        long id = create("Keep me").book().getId();

        for (String wrong : new String[] {null, "", "delete", "delete me please", "yes"}) {
            assertThatThrownBy(() -> books.delete(id, wrong))
                    .isInstanceOfSatisfying(ApiException.class, e -> {
                        assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
                        assertThat(e.getCode()).isEqualTo("CONFIRMATION_REQUIRED");
                    });
        }
        assertThat(books.get(id).book().getTitle()).isEqualTo("Keep me");
    }

    @Test
    void deletingRemovesTheBookItsVersionsAndItsFiles() {
        BookService.BookView view = create("Doomed");
        long id = view.book().getId();
        books.updateMetadata(author, id, "Doomed v2", null, null);

        books.delete(id, "  Delete Me ");

        assertThatThrownBy(() -> books.get(id))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.NOT_FOUND));
        assertThat(versions.findByBookIdOrderByVersionNoDesc(id)).isEmpty();
        assertThat(storage.exists(view.current().getContentPath())).isFalse();
        assertThat(dataDir.resolve("files/books/" + id)).doesNotExist();
    }

    @Test
    void unknownBooksAreNotFound() {
        assertThatThrownBy(() -> books.updateMetadata(author, Long.MAX_VALUE, "x", null, null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("BOOK_NOT_FOUND"));
        assertThatThrownBy(() -> books.delete(Long.MAX_VALUE, "delete me"))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("BOOK_NOT_FOUND"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "   "})
    void titleIsRequired(String title) {
        assertThatThrownBy(() -> books.create(author, title, "", List.of()))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_TITLE"));
    }

    @Test
    void enforcesLengthLimits() {
        assertThatThrownBy(() -> books.create(author, "x".repeat(201), "", List.of()))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_TITLE"));
        assertThatThrownBy(() -> books.create(author, "ok", "x".repeat(5001), List.of()))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_DESCRIPTION"));
        assertThatThrownBy(() -> books.create(author, "ok", "", List.of("x".repeat(41))))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_TAG"));
        assertThatThrownBy(() -> books.create(author, "ok", "", Collections.nCopies(21, "t").stream()
                        .map(t -> t + UUID.randomUUID()).toList()))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("TOO_MANY_TAGS"));
    }

    @Test
    void tagsAreTrimmedAndDeduplicatedCaseInsensitively() {
        assertThat(BookService.cleanTags(java.util.Arrays.asList(" Sci  Fi ", "sci fi", "", null, "Romance")))
                .containsExactly("Sci Fi", "Romance");
        assertThat(BookService.cleanTags(null)).isEmpty();
        assertThat(BookService.cleanDescription(null)).isEmpty();
    }
}
