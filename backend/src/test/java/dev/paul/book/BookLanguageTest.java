package dev.paul.book;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.util.List;
import java.util.UUID;

import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

class BookLanguageTest extends IntegrationTest {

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
        author = "l" + UUID.randomUUID().toString().substring(0, 8);
        users.create(author, "initial-pass");
        users.changeOwnPassword(author, "initial-pass", "settled-pass");
        bookId = books.create(author, "Bilingual", "", List.of()).book().getId();
    }

    @Test
    void booksAreInBritishEnglishByDefault() {
        assertThat(books.get(bookId).book().getLanguage()).isEqualTo("en-GB");
    }

    @Test
    void languageCanBeChangedWithoutCreatingAVersion() {
        assertThat(mvc.patch().uri("/api/books/" + bookId).with(user(author)).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"language\":\"de-DE\"}"))
                .hasStatusOk()
                .bodyJson().isLenientlyEqualTo("{\"language\":\"de-DE\",\"currentVersion\":1}");
        assertThat(books.get(bookId).book().getLanguage()).isEqualTo("de-DE");
    }

    @Test
    void invalidLanguagesAreRejected() {
        assertThat(mvc.patch().uri("/api/books/" + bookId).with(user(author)).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"language\":\"English please\"}"))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("INVALID_LANGUAGE"));
    }
}
