package dev.paul.check;

import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import dev.paul.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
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
    private final DictionaryService dictionary;

    public CheckController(LanguageToolClient languageTool, LanguageToolProperties properties,
            DictionaryService dictionary) {
        this.languageTool = languageTool;
        this.properties = properties;
        this.dictionary = dictionary;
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

    /** Checks text; misspellings of words in the writer's personal dictionary are left out. */
    @PostMapping
    public CheckResponse check(@Valid @RequestBody CheckRequest body, Authentication auth) {
        Languages.validate(body.language());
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
        if (issues.stream().anyMatch(i -> "misspelling".equals(i.issueType()))) {
            Set<String> ownWords = dictionary.lookup(auth.getName());
            issues = issues.stream().filter(issue -> !isOwnWord(issue, body.text(), ownWords)).toList();
        }
        return new CheckResponse(issues);
    }

    private static boolean isOwnWord(Issue issue, String text, Set<String> ownWords) {
        if (!"misspelling".equals(issue.issueType()) || ownWords.isEmpty()) {
            return false;
        }
        int end = issue.offset() + issue.length();
        if (issue.offset() < 0 || end > text.length()) {
            return false;
        }
        return ownWords.contains(text.substring(issue.offset(), end).toLowerCase(Locale.ROOT));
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
