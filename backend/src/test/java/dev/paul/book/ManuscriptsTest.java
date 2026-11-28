package dev.paul.book;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class ManuscriptsTest {

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "''|0",
        "'   \n\t '|0",
        "One|1",
        "'# Chapter 1 – 24th December\n\nIt was cold.'|7",
        "'Before.\n\n* * *\n\nAfter.'|2",
        "'> A quote, with commas, here'|5",
        "'well-known t’kettle ‘eck'|3",
        "'She paused — then … nothing.'|4"
    })
    void countsWordsIgnoringMarkdownSyntax(String text, int expected) {
        assertThat(Manuscripts.wordCount(text)).isEqualTo(expected);
    }

    @Test
    void hashesContentAsSha256Hex() {
        assertThat(Manuscripts.sha256("")).isEqualTo("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        assertThat(Manuscripts.sha256("a")).hasSize(64).isNotEqualTo(Manuscripts.sha256("b"));
    }

    @Test
    void buildsStorageKeys() {
        assertThat(Manuscripts.contentKey(42, 3)).isEqualTo("books/42/versions/3.md");
        assertThat(Manuscripts.bookPrefix(42)).isEqualTo("books/42");
    }
}
