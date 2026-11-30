package dev.paul.check;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Spelling and grammar checking via a LanguageTool server, bound from {@code paul.languagetool.*}.
 *
 * @param url LanguageTool's base URL, e.g. {@code http://languagetool:8010}; empty disables checking
 * @param timeout how long to wait for one check
 * @param maxChars the most text accepted in one check request (the editor sends paragraphs)
 */
@ConfigurationProperties("paul.languagetool")
public record LanguageToolProperties(
        @DefaultValue("") String url,
        @DefaultValue("20s") Duration timeout,
        @DefaultValue("20000") int maxChars) {

    public boolean enabled() {
        return url != null && !url.isBlank();
    }
}
