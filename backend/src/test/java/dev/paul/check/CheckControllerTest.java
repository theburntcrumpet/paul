package dev.paul.check;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.io.IOException;
import java.util.UUID;

import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

class CheckControllerTest extends IntegrationTest {

    static final FakeLanguageTool languageTool = start();

    private static FakeLanguageTool start() {
        try {
            return new FakeLanguageTool();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void languageToolUrl(DynamicPropertyRegistry registry) {
        registry.add("paul.languagetool.url", languageTool::url);
        registry.add("paul.languagetool.max-chars", () -> "100");
    }

    @AfterAll
    static void stop() {
        languageTool.close();
    }

    @Autowired
    MockMvcTester mvc;

    @Autowired
    UserService users;

    String writer;

    @BeforeEach
    void setUp() {
        languageTool.checks.clear();
        languageTool.checkStatus = 200;
        languageTool.checkResponse = "{\"matches\":[]}";
        writer = "lt" + UUID.randomUUID().toString().substring(0, 8);
        users.create(writer, "initial-pass");
        users.changeOwnPassword(writer, "initial-pass", "settled-pass");
    }

    private org.springframework.test.web.servlet.assertj.MvcTestResult check(String json) {
        return mvc.post().uri("/api/check").with(user(writer)).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(json).exchange();
    }

    @Test
    void reportsThatCheckingIsAvailable() {
        assertThat(mvc.get().uri("/api/check/status").with(user(writer))).hasStatusOk()
                .bodyJson().isLenientlyEqualTo("{\"enabled\":true}");
    }

    @Test
    void sendsMarkdownAsAnnotatedTextAndReturnsSimplifiedMatches() {
        languageTool.checkResponse = """
                {"software":{"name":"LanguageTool"},"matches":[{
                  "message":"Possible spelling mistake found.","shortMessage":"Spelling mistake",
                  "offset":16,"length":5,"context":{"text":"..."},
                  "replacements":[{"value":"cold"},{"value":"could"},{"value":"cod"},{"value":"colt"},{"value":"coll"},{"value":"sold"}],
                  "rule":{"id":"MORFOLOGIK_RULE_EN_GB","description":"Possible spelling mistake","issueType":"misspelling",
                          "category":{"id":"TYPOS","name":"Possible Typo"}}}]}""";

        assertThat(check("{\"text\":\"# Snow\\n\\nIt was *colld*.\",\"language\":\"en-GB\"}"))
                .hasStatusOk()
                .bodyJson().isLenientlyEqualTo("""
                        {"matches":[{"offset":16,"length":5,"message":"Possible spelling mistake found.",
                          "shortMessage":"Spelling mistake","replacements":["cold","could","cod","colt","coll"],
                          "ruleId":"MORFOLOGIK_RULE_EN_GB","category":"Possible Typo","issueType":"misspelling"}]}""");

        var sent = languageTool.checks.getFirst();
        assertThat(sent.get("language")).isEqualTo("en-GB");
        assertThat(sent.get("data")).contains("{\"markup\":\"# \"}").contains("{\"text\":\"Snow\\n\\nIt was \"}")
                .contains("{\"markup\":\"*\"}");
    }

    @Autowired
    DictionaryService dictionary;

    @Test
    void misspellingsOfWordsInYourDictionaryAreLeftOut() {
        languageTool.checkResponse = """
                {"matches":[
                  {"message":"Spelling","offset":0,"length":7,"replacements":[],
                   "rule":{"id":"SPELL","issueType":"misspelling","category":{"name":"Typo"}}},
                  {"message":"Grammar","offset":8,"length":3,"replacements":[],
                   "rule":{"id":"GRAMMAR","issueType":"grammar","category":{"name":"Grammar"}}},
                  {"message":"Spelling","offset":12,"length":5,"replacements":[],
                   "rule":{"id":"SPELL","issueType":"misspelling","category":{"name":"Typo"}}}]}""";
        String json = "{\"text\":\"Crumpet was here colld\",\"language\":\"en-GB\"}";

        assertThat(check(json)).hasStatusOk().bodyJson()
                .hasPathSatisfying("$.matches.length()", n -> n.assertThat().isEqualTo(3));

        dictionary.add(writer, "crumpet");

        assertThat(check(json)).hasStatusOk().bodyJson()
                .hasPathSatisfying("$.matches[*].message", m -> m.assertThat().asList().containsExactly("Grammar", "Spelling"))
                .hasPathSatisfying("$.matches[1].offset", o -> o.assertThat().isEqualTo(12));
    }

    @Test
    void blankTextIsNotSentToLanguageTool() {
        assertThat(check("{\"text\":\"  \\n \",\"language\":\"en-GB\"}")).hasStatusOk()
                .bodyJson().isLenientlyEqualTo("{\"matches\":[]}");
        assertThat(languageTool.checks).isEmpty();
    }

    @Test
    void validatesLanguageAndSize() {
        assertThat(check("{\"text\":\"x\",\"language\":\"en-GB; rm\"}")).hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("INVALID_LANGUAGE"));
        assertThat(check("{\"text\":\"" + "x".repeat(101) + "\",\"language\":\"en-GB\"}"))
                .hasStatus(HttpStatus.CONTENT_TOO_LARGE)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("TEXT_TOO_LARGE"));
        assertThat(check("{\"text\":\"x\"}")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(check("{\"text\":\"x\",\"language\":\"auto\"}")).hasStatusOk();
    }

    @Test
    void languageToolErrorsBecome503() {
        languageTool.checkStatus = 500;
        languageTool.checkResponse = "{}";

        assertThat(check("{\"text\":\"Hello\",\"language\":\"en-GB\"}"))
                .hasStatus(HttpStatus.SERVICE_UNAVAILABLE)
                .bodyJson().hasPathSatisfying("$.code", c -> c.assertThat().isEqualTo("CHECKER_UNAVAILABLE"));
    }

    @Test
    void listsLanguagesSortedByName() {
        assertThat(mvc.get().uri("/api/check/languages").with(user(writer))).hasStatusOk()
                .bodyJson().isStrictlyEqualTo("""
                        [{"name":"English (GB)","code":"en","longCode":"en-GB"},
                         {"name":"english (US)","code":"en","longCode":"en-US"},
                         {"name":"German (Germany)","code":"de","longCode":"de-DE"}]""");
    }

    @Test
    void requiresSignInAndCsrf() {
        assertThat(mvc.get().uri("/api/check/languages")).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri("/api/check").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"x\",\"language\":\"en-GB\"}"))
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri("/api/check").with(user(writer)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"x\",\"language\":\"en-GB\"}"))
                .hasStatus(HttpStatus.FORBIDDEN);
    }
}
