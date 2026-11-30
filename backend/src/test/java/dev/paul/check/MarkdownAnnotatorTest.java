package dev.paul.check;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.stream.Collectors;

import dev.paul.check.MarkdownAnnotator.Part;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class MarkdownAnnotatorTest {

    /** Renders parts as text with markup in [brackets], e.g. "[# ]Chapter 1". */
    private static String show(List<Part> parts) {
        return parts.stream().map(p -> p.markup() ? "[" + p.text() + "]" : p.text()).collect(Collectors.joining());
    }

    @Test
    void preservesTheOriginalTextExactly() {
        String text = "# Chapter 1 – Snow\n\nIt was *very* cold.\n\n* * *\n\n> A quote with `code` and [a link](http://x).";
        String joined = MarkdownAnnotator.annotate(text).stream().map(Part::text).collect(Collectors.joining());
        assertThat(joined).isEqualTo(text);
    }

    @Test
    void headingsQuotesAndListsHaveTheirPrefixMarked() {
        assertThat(show(MarkdownAnnotator.annotate("## Three Years Later"))).isEqualTo("[## ]Three Years Later");
        assertThat(show(MarkdownAnnotator.annotate("> Said she."))).isEqualTo("[> ]Said she.");
        assertThat(show(MarkdownAnnotator.annotate("- milk\n2. eggs"))).isEqualTo("[- ]milk\n[2. ]eggs");
    }

    @ParameterizedTest
    @ValueSource(strings = {"* * *", "***", "---", "- - -", "___", "```java", "~~~"})
    void wholeMarkupLinesAreSkipped(String line) {
        assertThat(MarkdownAnnotator.annotate(line)).containsExactly(new Part(line, true));
    }

    @Test
    void emphasisCodeAndLinkTargetsAreMarkup() {
        assertThat(show(MarkdownAnnotator.annotate("It was *very* **really** _quite_ cold.")))
                .isEqualTo("It was [*]very[*] [**]really[**] [_]quite[_] cold.");
        assertThat(show(MarkdownAnnotator.annotate("Run `rm -rf` now")))
                .isEqualTo("Run [`rm -rf`] now");
        assertThat(show(MarkdownAnnotator.annotate("See [the site](https://example.com) today")))
                .isEqualTo("See [[]the site[](https://example.com)] today");
    }

    @Test
    void underscoresInsideWordsAreText() {
        assertThat(show(MarkdownAnnotator.annotate("snake_case_name"))).isEqualTo("snake_case_name");
    }

    @Test
    void newlinesAreText() {
        assertThat(MarkdownAnnotator.annotate("One.\n\nTwo.")).containsExactly(new Part("One.\n\nTwo.", false));
        assertThat(MarkdownAnnotator.annotate("")).isEmpty();
    }
}
