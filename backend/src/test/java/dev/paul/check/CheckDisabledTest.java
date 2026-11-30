package dev.paul.check;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import dev.paul.support.IntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

/** With no LanguageTool configured (the default), checking reports itself as off. */
class CheckDisabledTest extends IntegrationTest {

    @Autowired
    MockMvcTester mvc;

    @Test
    void statusSaysDisabledAndChecksAre503() {
        assertThat(mvc.get().uri("/api/check/status").with(user("anyone"))).hasStatusOk()
                .bodyJson().isLenientlyEqualTo("{\"enabled\":false}");
        assertThat(mvc.post().uri("/api/check").with(user("anyone")).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"Hello\",\"language\":\"en-GB\"}"))
                .hasStatus(HttpStatus.SERVICE_UNAVAILABLE)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("CHECKER_DISABLED"));
        assertThat(mvc.get().uri("/api/check/languages").with(user("anyone")))
                .hasStatus(HttpStatus.SERVICE_UNAVAILABLE);
    }
}
