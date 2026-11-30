package dev.paul.check;

import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.regex.Pattern;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import dev.paul.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Spelling and grammar checks, proxied to LanguageTool so it never has to be exposed. */
@RestController
@RequestMapping("/api/check")
public class CheckController {

    static final int MAX_REPLACEMENTS = 5;
    static final Pattern LANGUAGE = Pattern.compile("^(auto|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$");

    public record CheckRequest(@NotNull String text, @NotNull String language) {}

    /**
     * @param issueType LanguageTool's classification, e.g. {@code misspelling}, {@code grammar},
     *     {@code style}, {@code typographical}
     */
    public record Issue(int offset, int length, String message, String shortMessage, List<String> replacements,
            String ruleId, String category, String issueType) {}

    public record CheckResponse(List<Issue> matches) {}

    public record Status(boolean enabled) {}

    private final LanguageToolClient languageTool;
    private final LanguageToolProperties properties;

    public CheckController(LanguageToolClient languageTool, LanguageToolProperties properties) {
        this.languageTool = languageTool;
        this.properties = properties;
    }

    @GetMapping("/status")
    public Status status() {
        return new Status(languageTool.enabled());
    }

    @GetMapping("/languages")
    public List<LanguageToolClient.Language> languages() {
        return languageTool.languages().stream()
                .sorted(Comparator.comparing(LanguageToolClient.Language::name, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    @PostMapping
    public CheckResponse check(@Valid @RequestBody CheckRequest body) {
        if (!LANGUAGE.matcher(body.language()).matches()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_LANGUAGE", "Unknown language code");
        }
        if (body.text().length() > properties.maxChars()) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "TEXT_TOO_LARGE",
                    "Check at most " + properties.maxChars() + " characters at a time");
        }
        if (body.text().isBlank()) {
            return new CheckResponse(List.of());
        }
        List<Issue> issues = languageTool.check(body.text(), body.language()).stream()
                .map(CheckController::toIssue)
                .toList();
        return new CheckResponse(issues);
    }

    private static Issue toIssue(LanguageToolClient.LtMatch m) {
        List<String> replacements = m.replacements() == null ? List.of()
                : m.replacements().stream().map(LanguageToolClient.LtReplacement::value).filter(Objects::nonNull)
                        .limit(MAX_REPLACEMENTS).toList();
        LanguageToolClient.LtRule rule = m.rule();
        return new Issue(m.offset(), m.length(), m.message(), m.shortMessage(), replacements,
                rule == null ? null : rule.id(),
                rule == null || rule.category() == null ? null : rule.category().name(),
                rule == null ? null : rule.issueType());
    }
}
