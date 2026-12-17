package dev.paul.export;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.util.List;
import java.util.UUID;

import dev.paul.book.BookService;
import dev.paul.book.BookVersion;
import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

class TypographyEndpointTest extends IntegrationTest {

    @Autowired
    BookService books;

    @Autowired
    UserService users;

    @Autowired
    MockMvcTester mvc;

    @Test
    void reportsUnbalancedQuotesInTheCurrentManuscript() {
        String author = "t" + UUID.randomUUID().toString().substring(0, 8);
        users.create(author, "initial-pass");
        users.changeOwnPassword(author, "initial-pass", "settled-pass");
        long bookId = books.create(author, "Quoted", "", List.of()).book().getId();
        books.saveContent(author, bookId, 1, "# Chapter 1\n\n\"Hello, she said.\n", BookVersion.Kind.MANUAL);

        assertThat(mvc.get().uri("/api/books/" + bookId + "/export/typography").with(user(author)))
                .hasStatusOk().bodyJson().isStrictlyEqualTo("""
                        {"version": 2, "warnings": [
                          {"line": 3, "chapter": "Chapter 1", "excerpt": "“Hello, she said.", "opening": 1, "closing": 0}
                        ]}""");
        assertThat(mvc.get().uri("/api/books/999999/export/typography").with(user(author)))
                .hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri("/api/books/" + bookId + "/export/typography"))
                .hasStatus(HttpStatus.UNAUTHORIZED);
    }
}
