package dev.paul.check;

import java.net.http.HttpClient;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import dev.paul.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.databind.json.JsonMapper;

/** Talks to a LanguageTool server's HTTP API (v2). */
@Component
public class LanguageToolClient {

    @JsonIgnoreProperties(ignoreUnknown = true)
    record LtResponse(List<LtMatch> matches) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    record LtMatch(String message, String shortMessage, int offset, int length, List<LtReplacement> replacements,
            LtRule rule) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    record LtReplacement(String value) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    record LtRule(String id, String description, String issueType, LtCategory category) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    record LtCategory(String id, String name) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Language(String name, String code, String longCode) {}

    private final LanguageToolProperties properties;
    private final JsonMapper json;
    private final RestClient http;

    public LanguageToolClient(LanguageToolProperties properties, JsonMapper json) {
        this.properties = properties;
        this.json = json;
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(properties.timeout()).build());
        factory.setReadTimeout(properties.timeout());
        this.http = properties.enabled()
                ? RestClient.builder().baseUrl(properties.url().replaceAll("/+$", "")).requestFactory(factory).build()
                : null;
    }

    public boolean enabled() {
        return http != null;
    }

    /** Checks markdown text, skipping markdown syntax; offsets refer to {@code markdown}. */
    List<LtMatch> check(String markdown, String language) {
        requireEnabled();
        List<Map<String, String>> annotation = MarkdownAnnotator.annotate(markdown).stream()
                .map(p -> Map.of(p.markup() ? "markup" : "text", p.text()))
                .toList();
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("data", json.writeValueAsString(Map.of("annotation", annotation)));
        form.add("language", language);
        try {
            LtResponse response = http.post().uri("/v2/check")
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .body(form)
                    .retrieve()
                    .body(LtResponse.class);
            return response == null || response.matches() == null ? List.of() : response.matches();
        } catch (RestClientException e) {
            throw unavailable(e);
        }
    }

    List<Language> languages() {
        requireEnabled();
        try {
            Language[] languages = http.get().uri("/v2/languages").retrieve().body(Language[].class);
            return languages == null ? List.of() : List.of(languages);
        } catch (RestClientException e) {
            throw unavailable(e);
        }
    }

    private void requireEnabled() {
        if (!enabled()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "CHECKER_DISABLED",
                    "Spelling and grammar checking isn't set up on this server");
        }
    }

    private static ApiException unavailable(RestClientException e) {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "CHECKER_UNAVAILABLE",
                "The spelling and grammar checker isn't responding: " + e.getMostSpecificCause().getMessage());
    }
}
