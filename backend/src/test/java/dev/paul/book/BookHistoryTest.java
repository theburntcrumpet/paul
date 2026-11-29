package dev.paul.book;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import dev.paul.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

class BookHistoryTest extends IntegrationTest {

    @Autowired
    BookService books;

    @Autowired
    UserService users;

    @Autowired
    MockMvcTester mvc;

    String author;
    long bookId;

    @BeforeEach
    void book() {
        author = "h" + UUID.randomUUID().toString().substring(0, 8);
        users.create(author, "initial-pass");
        users.changeOwnPassword(author, "initial-pass", "settled-pass");
        bookId = books.create(author, "A Shag for Christmas", "", List.of()).book().getId();
        books.saveContent(author, bookId, 1, "First draft.", BookVersion.Kind.AUTOSAVE); // v2
        books.updateMetadata(author, bookId, "A Shag for Christmas", "Now with a blurb", null); // v3
        books.saveContent(author, bookId, 3, "Second draft, much better.", BookVersion.Kind.MANUAL); // v4
    }

    @Test
    void historyListsEveryVersionNewestFirstWithWhoMadeIt() {
        assertThat(mvc.get().uri("/api/books/" + bookId + "/versions").with(user(author)))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        [
                          {"version":4,"kind":"MANUAL","wordCount":4,"createdBy":"%1$s"},
                          {"version":3,"kind":"METADATA","wordCount":2,"createdBy":"%1$s"},
                          {"version":2,"kind":"AUTOSAVE","wordCount":2,"createdBy":"%1$s"},
                          {"version":1,"kind":"CREATE","wordCount":0,"createdBy":"%1$s"}
                        ]""".formatted(author));
    }

    @Test
    void oldVersionsCanBeRead() {
        assertThat(books.getContent(bookId, 2).content()).isEqualTo("First draft.");
        assertThat(books.getContent(bookId, 3).content()).isEqualTo("First draft.");
        assertThat(mvc.get().uri("/api/books/" + bookId + "/versions/2/content").with(user(author)))
                .hasStatusOk()
                .bodyJson().isLenientlyEqualTo("{\"version\":2,\"content\":\"First draft.\"}");
        assertThat(mvc.get().uri("/api/books/" + bookId + "/versions/99/content").with(user(author)))
                .hasStatus(HttpStatus.NOT_FOUND)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("VERSION_NOT_FOUND"));
    }

    @Test
    void revertingRestoresTheTextAsANewVersionAndKeepsTheMetadata() {
        BookService.Content restored = books.revert(author, bookId, 2, 4);

        assertThat(restored.version()).isEqualTo(5);
        assertThat(restored.content()).isEqualTo("First draft.");
        assertThat(books.getContent(bookId).content()).isEqualTo("First draft.");
        BookService.BookView view = books.get(bookId);
        assertThat(view.current().getKind()).isEqualTo(BookVersion.Kind.REVERT);
        assertThat(view.book().getDescription()).isEqualTo("Now with a blurb");
        // Nothing was lost: the version we reverted away from is still there.
        assertThat(books.getContent(bookId, 4).content()).isEqualTo("Second draft, much better.");
    }

    @Test
    void revertingNeedsTheCurrentBaseVersion() {
        assertThatThrownBy(() -> books.revert(author, bookId, 2, 3))
                .isInstanceOfSatisfying(VersionConflictException.class, e -> assertThat(e.getCurrentVersion()).isEqualTo(4));
        assertThatThrownBy(() -> books.revert(author, bookId, 4, 4))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("ALREADY_CURRENT"));
    }

    @Test
    void revertEndpoint() {
        assertThat(mvc.post().uri("/api/books/" + bookId + "/versions/2/revert").with(user(author)).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"baseVersion\":4}"))
                .hasStatusOk()
                .bodyJson().isLenientlyEqualTo("{\"version\":5,\"wordCount\":2}");
        assertThat(mvc.post().uri("/api/books/" + bookId + "/versions/2/revert").with(user(author)).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"baseVersion\":4}"))
                .hasStatus(HttpStatus.CONFLICT)
                .bodyJson().isLenientlyEqualTo("{\"code\":\"VERSION_CONFLICT\",\"currentVersion\":5}");
        assertThat(mvc.post().uri("/api/books/" + bookId + "/versions/2/revert").with(user(author))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"baseVersion\":5}"))
                .hasStatus(HttpStatus.FORBIDDEN);
    }

    @Test
    void downloadsTheCurrentManuscriptAsMarkdown() {
        MvcTestResult result = mvc.get().uri("/api/books/" + bookId + "/download").with(user(author)).exchange();

        assertThat(result).hasStatusOk().hasContentTypeCompatibleWith("text/markdown");
        var response = result.getMvcResult().getResponse();
        assertThat(response.getHeader(HttpHeaders.CONTENT_DISPOSITION))
                .startsWith("attachment;").contains("a-shag-for-christmas.md");
        assertThat(response.getCharacterEncoding()).isEqualToIgnoringCase("UTF-8");
        assertThat(new String(response.getContentAsByteArray(), StandardCharsets.UTF_8))
                .isEqualTo("Second draft, much better.");
    }

    @Test
    void downloadsASpecificVersion() {
        MvcTestResult result = mvc.get().uri("/api/books/" + bookId + "/download?version=2")
                .with(user(author)).exchange();

        assertThat(result).hasStatusOk();
        assertThat(result.getMvcResult().getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION))
                .contains("a-shag-for-christmas-v2.md");
        assertThat(new String(result.getMvcResult().getResponse().getContentAsByteArray(), StandardCharsets.UTF_8))
                .isEqualTo("First draft.");
        assertThat(mvc.get().uri("/api/books/" + bookId + "/download").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "A Shag for Christmas|''|a-shag-for-christmas.md",
        "Émile’s  Café – Part 2!|7|emile-s-cafe-part-2-v7.md",
        "「日本語」|''|book.md",
        "  --Spaces--  |''|spaces.md"
    })
    void buildsSafeFileNames(String title, String version, String expected) {
        Integer v = version.isEmpty() ? null : Integer.valueOf(version);
        assertThat(BookHistoryController.fileName(title, v)).isEqualTo(expected);
    }

    @Test
    void longTitlesAreShortened() {
        assertThat(BookHistoryController.fileName("word ".repeat(40), null)).hasSizeLessThanOrEqualTo(83).endsWith(".md");
    }
}
