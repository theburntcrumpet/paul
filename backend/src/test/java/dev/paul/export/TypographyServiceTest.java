package dev.paul.export;

import static org.assertj.core.api.Assertions.assertThat;

import dev.paul.export.TypographyService.QuoteWarning;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class TypographyServiceTest {

    TypographyService typography = new TypographyService();

    @Test
    void ellipsisAndSpacedHyphenBecomeEllipsisAndEnDash() {
        assertThat(typography.apply("Well... I never - not once."))
                .isEqualTo("Well… I never – not once.");
    }

    @Test
    void chapterHeadingsGetTheirEnDash() {
        assertThat(typography.apply("# Chapter 1 - 24th December"))
                .isEqualTo("# Chapter 1 – 24th December");
    }

    @Test
    void hyphenatedWordsAndIndentedListItemsKeepTheirHyphens() {
        assertThat(typography.apply("A well-known fact.\n- first\n  - nested"))
                .isEqualTo("A well-known fact.\n- first\n  - nested");
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', quoteCharacter = '`', textBlock = """
            `"Hello," she said.`                 | `“Hello,” she said.`
            `He said "no" twice.`                | `He said “no” twice.`
            `("Quite.")`                         | `(“Quite.”)`
            `It was – "enough".`                 | `It was – “enough”.`
            `*"Run!"* he shouted.`               | `*“Run!”* he shouted.`
            `She said—"stop".`                   | `She said—“stop”.`
            """)
    void doubleQuotesOpenAfterSpacesBracketsDashesAndEmphasis(String raw, String expected) {
        assertThat(typography.apply(raw)).isEqualTo(expected);
    }

    @Test
    void aQuoteAtTheStartOfTheFileOrALineOpens() {
        assertThat(typography.apply("\"One.\"\n\"Two.\"")).isEqualTo("“One.”\n“Two.”");
    }

    @Test
    void everySingleQuoteBecomesAnApostrophe() {
        assertThat(typography.apply("'Eck, put t'kettle on, it's Tom's."))
                .isEqualTo("’Eck, put t’kettle on, it’s Tom’s.");
    }

    @Test
    void lineBreaksAndAlreadyCurlyTextAreUntouched() {
        String typeset = "“Already,” he said.\n\n* * *\n\nIt’s fine…\n";
        assertThat(typography.apply(typeset)).isEqualTo(typeset);
    }

    @Test
    void reportsParagraphsWhoseQuotesDoNotBalance() {
        String manuscript = """
                Opening line before any chapter.

                # Chapter 1 – 24th December

                "Fine," she said. "All fine.

                "Balanced," he replied,
                "across two lines."

                ## Three Years Later

                He said: oh," and left.
                """;

        var warnings = typography.check(typography.apply(manuscript));

        assertThat(warnings).containsExactly(
                new QuoteWarning(5, "Chapter 1 – 24th December", "“Fine,” she said. “All fine.", 2, 1),
                new QuoteWarning(12, "Chapter 1 – 24th December", "He said: oh,” and left.", 0, 1));
    }

    @Test
    void longParagraphsAreShortenedInTheReport() {
        String paragraph = "\"" + "word ".repeat(40);

        var warning = typography.check(typography.apply(paragraph)).getFirst();

        assertThat(warning.excerpt()).hasSize(80).endsWith("…").startsWith("“word word");
        assertThat(warning.chapter()).isEmpty();
        assertThat(warning.line()).isEqualTo(1);
    }

    @Test
    void aBalancedManuscriptHasNoWarnings() {
        assertThat(typography.check(typography.apply("# Chapter 1\n\n\"Hi,\" she said.\n"))).isEmpty();
    }
}
