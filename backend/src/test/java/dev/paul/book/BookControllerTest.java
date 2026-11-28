package dev.paul.book;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.util.UUID;

import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class BookControllerTest extends IntegrationTest {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    UserService users;

    @Autowired
    JsonMapper json;

    RequestPostProcessor asWriter;

    @BeforeEach
    void writer() {
        String name = "w" + UUID.randomUUID().toString().substring(0, 8);
        users.create(name, "initial-pass");
        users.changeOwnPassword(name, "initial-pass", "settled-pass");
        asWriter = user(name).roles("USER");
    }

    private JsonNode body(MvcTestResult result) {
        return json.readTree(result.getMvcResult().getResponse().getContentAsByteArray());
    }

    private long createBook(String title) {
        MvcTestResult result = mvc.post().uri("/api/books").with(asWriter).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"" + title + "\",\"description\":\"Desc\",\"tags\":[\"b\",\"A\"]}")
                .exchange();
        assertThat(result).hasStatus(HttpStatus.CREATED);
        return body(result).get("id").asLong();
    }

    @Test
    void requiresAuthentication() {
        assertThat(mvc.get().uri("/api/books")).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void createsABookAtVersionOne() {
        assertThat(mvc.post().uri("/api/books").with(asWriter).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"My Novella\",\"tags\":[\"b\",\"A\"]}"))
                .hasStatus(HttpStatus.CREATED)
                .bodyJson()
                .hasPathSatisfying("$.title", t -> t.assertThat().isEqualTo("My Novella"))
                .hasPathSatisfying("$.description", d -> d.assertThat().isEqualTo(""))
                .hasPathSatisfying("$.tags", t -> t.assertThat().asList().containsExactly("A", "b"))
                .hasPathSatisfying("$.currentVersion", v -> v.assertThat().isEqualTo(1))
                .hasPathSatisfying("$.wordCount", w -> w.assertThat().isEqualTo(0));
    }

    @Test
    void validatesNewBooks() {
        assertThat(mvc.post().uri("/api/books").with(asWriter).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("VALIDATION"));
        assertThat(mvc.post().uri("/api/books").with(asWriter).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"  \"}"))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("INVALID_TITLE"));
    }

    @Test
    void listsAndGetsBooks() {
        long id = createBook("Listed");

        assertThat(mvc.get().uri("/api/books").with(asWriter)).hasStatusOk()
                .bodyText().contains("\"title\":\"Listed\"");
        assertThat(mvc.get().uri("/api/books/" + id).with(asWriter)).hasStatusOk()
                .bodyJson().hasPathSatisfying("$.id", i -> i.assertThat().isEqualTo((int) id));
        assertThat(mvc.get().uri("/api/books/" + Long.MAX_VALUE).with(asWriter))
                .hasStatus(HttpStatus.NOT_FOUND)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("BOOK_NOT_FOUND"));
    }

    @Test
    void patchingMetadataCreatesANewVersion() {
        long id = createBook("Before");

        assertThat(mvc.patch().uri("/api/books/" + id).with(asWriter).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"After\",\"tags\":[\"new\"]}"))
                .hasStatusOk()
                .bodyJson()
                .hasPathSatisfying("$.title", t -> t.assertThat().isEqualTo("After"))
                .hasPathSatisfying("$.description", d -> d.assertThat().isEqualTo("Desc"))
                .hasPathSatisfying("$.tags", t -> t.assertThat().asList().containsExactly("new"))
                .hasPathSatisfying("$.currentVersion", v -> v.assertThat().isEqualTo(2));
    }

    @Test
    void patchingWithNothingChangedKeepsTheVersion() {
        long id = createBook("Unchanged");

        assertThat(mvc.patch().uri("/api/books/" + id).with(asWriter).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .hasStatusOk()
                .bodyJson().hasPathSatisfying("$.currentVersion", v -> v.assertThat().isEqualTo(1));
    }

    @Test
    void deletingNeedsTheConfirmationPhrase() {
        long id = createBook("Fragile");

        for (String body : new String[] {"", "{}", "{\"confirm\":\"yes\"}"}) {
            assertThat(mvc.delete().uri("/api/books/" + id).with(asWriter).with(csrf())
                            .contentType(MediaType.APPLICATION_JSON).content(body))
                    .hasStatus(HttpStatus.BAD_REQUEST)
                    .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("CONFIRMATION_REQUIRED"));
        }
        assertThat(mvc.get().uri("/api/books/" + id).with(asWriter)).hasStatusOk();

        assertThat(mvc.delete().uri("/api/books/" + id).with(asWriter).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"confirm\":\"delete me\"}"))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(mvc.get().uri("/api/books/" + id).with(asWriter)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void writesRequireCsrf() {
        long id = createBook("Protected");

        assertThat(mvc.post().uri("/api/books").with(asWriter)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"x\"}"))
                .hasStatus(HttpStatus.FORBIDDEN);
        assertThat(mvc.delete().uri("/api/books/" + id).with(asWriter)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"confirm\":\"delete me\"}"))
                .hasStatus(HttpStatus.FORBIDDEN);
    }
}
