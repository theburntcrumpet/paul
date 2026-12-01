package dev.paul.character;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.util.List;
import java.util.UUID;

import dev.paul.book.BookService;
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
import tools.jackson.databind.json.JsonMapper;

class CharacterControllerTest extends IntegrationTest {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    UserService users;

    @Autowired
    BookService books;

    @Autowired
    JsonMapper json;

    RequestPostProcessor asWriter;
    String base;

    @BeforeEach
    void book() {
        String name = "cc" + UUID.randomUUID().toString().substring(0, 8);
        users.create(name, "initial-pass");
        users.changeOwnPassword(name, "initial-pass", "settled-pass");
        asWriter = user(name);
        base = "/api/books/" + books.create(name, "Cast", "", List.of()).book().getId();
    }

    private MvcTestResult send(String method, String path, String body) {
        var request = switch (method) {
            case "POST" -> mvc.post();
            case "PATCH" -> mvc.patch();
            case "PUT" -> mvc.put();
            default -> mvc.delete();
        };
        return request.uri(base + path).with(asWriter).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(body == null ? "" : body).exchange();
    }

    private long id(MvcTestResult result) {
        return json.readTree(result.getMvcResult().getResponse().getContentAsByteArray()).get("id").asLong();
    }

    @Test
    void fullRoundTrip() {
        MvcTestResult created = send("POST", "/characters",
                "{\"name\":\"Paul\",\"aliases\":[\"Paulie\"],\"summary\":\"Landlord\",\"colour\":\"#336699\"}");
        assertThat(created).hasStatus(HttpStatus.CREATED).bodyJson()
                .isLenientlyEqualTo("{\"name\":\"Paul\",\"aliases\":[\"Paulie\"],\"summary\":\"Landlord\",\"description\":\"\",\"colour\":\"#336699\"}");
        long paul = id(created);
        long maggie = id(send("POST", "/characters", "{\"name\":\"Maggie\"}"));

        assertThat(send("PATCH", "/characters/" + paul, "{\"description\":\"Runs the Red Lion.\"}")).hasStatusOk()
                .bodyJson().isLenientlyEqualTo("{\"name\":\"Paul\",\"description\":\"Runs the Red Lion.\"}");

        MvcTestResult related = send("POST", "/relationships",
                "{\"fromId\":" + paul + ",\"toId\":" + maggie + ",\"type\":\"PARTNER\"}");
        assertThat(related).hasStatus(HttpStatus.CREATED).bodyJson()
                .isLenientlyEqualTo("{\"type\":\"PARTNER\",\"label\":\"\"}");
        long relationship = id(related);

        assertThat(send("PUT", "/character-layout",
                        "{\"positions\":{\"" + paul + "\":{\"x\":10,\"y\":20},\"" + maggie + "\":{\"x\":200,\"y\":20}}}"))
                .hasStatusOk();

        assertThat(mvc.get().uri(base + "/characters").with(asWriter)).hasStatusOk().bodyJson()
                .isLenientlyEqualTo("""
                        {"characters":[{"name":"Maggie"},{"name":"Paul"}],
                         "relationships":[{"type":"PARTNER"}],
                         "layout":{"%d":{"x":10.0,"y":20.0},"%d":{"x":200.0,"y":20.0}}}""".formatted(paul, maggie));

        assertThat(send("DELETE", "/relationships/" + relationship, null)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(send("DELETE", "/characters/" + maggie, null)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(mvc.get().uri(base + "/characters").with(asWriter)).hasStatusOk().bodyJson()
                .hasPathSatisfying("$.characters.length()", n -> n.assertThat().isEqualTo(1))
                .hasPathSatisfying("$.relationships.length()", n -> n.assertThat().isEqualTo(0));
    }

    @Test
    void rejectsBadInput() {
        assertThat(send("POST", "/characters", "{\"name\":\"\"}")).hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("INVALID_NAME"));
        assertThat(send("POST", "/relationships", "{\"fromId\":1,\"toId\":2,\"type\":\"ENEMY\"}"))
                .hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(send("POST", "/relationships", "{\"fromId\":1}")).hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("VALIDATION"));
        assertThat(mvc.get().uri("/api/books/" + Long.MAX_VALUE + "/characters").with(asWriter))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void requiresSignInAndCsrf() {
        assertThat(mvc.get().uri(base + "/characters")).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri(base + "/characters").with(asWriter)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"X\"}"))
                .hasStatus(HttpStatus.FORBIDDEN);
    }
}
