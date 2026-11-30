package dev.paul.check;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.util.UUID;

import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import dev.paul.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

class DictionaryTest extends IntegrationTest {

    @Autowired
    DictionaryService dictionary;

    @Autowired
    UserService users;

    @Autowired
    MockMvcTester mvc;

    String writer;

    @BeforeEach
    void writer() {
        writer = "d" + UUID.randomUUID().toString().substring(0, 8);
        users.create(writer, "initial-pass");
        users.changeOwnPassword(writer, "initial-pass", "settled-pass");
    }

    @Test
    void wordsAreAddedOnceListedAlphabeticallyAndRemoved() {
        dictionary.add(writer, " Crumpet ");
        dictionary.add(writer, "t’kettle");
        dictionary.add(writer, "Crumpet");
        dictionary.add(writer, "abernathy");

        assertThat(dictionary.list(writer)).containsExactly("abernathy", "Crumpet", "t’kettle");
        assertThat(dictionary.lookup(writer)).containsExactly("abernathy", "crumpet", "t’kettle");

        dictionary.remove(writer, "Crumpet");
        assertThat(dictionary.list(writer)).containsExactly("abernathy", "t’kettle");
    }

    @Test
    void dictionariesArePersonal() {
        String other = "o" + UUID.randomUUID().toString().substring(0, 8);
        users.create(other, "initial-pass");
        dictionary.add(writer, "Paulish");

        assertThat(dictionary.list(other)).isEmpty();
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"two words", "tab\tword"})
    void rejectsAnythingButASingleWord(String word) {
        assertThatThrownBy(() -> dictionary.add(writer, word))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_WORD"));
    }

    @Test
    void rejectsOverlongWords() {
        assertThatThrownBy(() -> dictionary.add(writer, "x".repeat(101))).isInstanceOf(ApiException.class);
    }

    @Test
    void endpoints() {
        var asWriter = user(writer);

        assertThat(mvc.post().uri("/api/dictionary").with(asWriter).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"word\":\" Crumpet \"}"))
                .hasStatus(HttpStatus.CREATED)
                .bodyJson().isLenientlyEqualTo("{\"word\":\"Crumpet\"}");
        assertThat(mvc.get().uri("/api/dictionary").with(asWriter)).hasStatusOk()
                .bodyJson().isStrictlyEqualTo("[\"Crumpet\"]");
        assertThat(mvc.delete().uri("/api/dictionary/Crumpet").with(asWriter).with(csrf()))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(mvc.get().uri("/api/dictionary").with(asWriter)).hasStatusOk()
                .bodyJson().isStrictlyEqualTo("[]");
        assertThat(mvc.post().uri("/api/dictionary").with(asWriter).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"word\":\"a b\"}"))
                .hasStatus(HttpStatus.BAD_REQUEST);
    }
}
