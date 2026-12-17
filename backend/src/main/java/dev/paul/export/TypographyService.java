package dev.paul.export;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import org.springframework.stereotype.Service;

/**
 * The typography pass from BOOK_PIPELINE.md ({@code typo.py}), applied to a copy of the manuscript when
 * exporting. The manuscript itself is never changed.
 *
 * <ul>
 *   <li>{@code ...} becomes an ellipsis (…).</li>
 *   <li>A spaced hyphen, {@code " - "}, becomes a spaced en dash (" – ").</li>
 *   <li>A straight double quote opens (“) at the start of a line or after a space, an opening bracket, a
 *       dash or a markdown emphasis marker; anywhere else it closes (”).</li>
 *   <li>Every straight single quote becomes an apostrophe (’). That suits apostrophes and dialect
 *       elisions ('eck, t'kettle) but never produces an opening single quote.</li>
 * </ul>
 *
 * Afterwards {@link #check} reports each paragraph whose opening and closing double quotes don't
 * balance.
 */
@Service
public class TypographyService {

    /** A spaced hyphen with text before it; an indented list item ({@code "  - item"}) is left alone. */
    private static final Pattern SPACED_HYPHEN = Pattern.compile("(?<=\\S) - ");

    private static final String OPENS_AFTER = "([{—–*_";

    private static final int EXCERPT_LENGTH = 80;

    /**
     * A paragraph whose “ and ” don't balance.
     *
     * @param line the paragraph's first line in the manuscript, counted from 1
     * @param chapter the heading of the chapter it's in, or empty before the first chapter
     * @param excerpt the start of the paragraph, after the typography pass
     * @param opening how many “ it has
     * @param closing how many ” it has
     */
    public record QuoteWarning(int line, String chapter, String excerpt, int opening, int closing) {}

    /** Applies the typography pass. Line breaks are kept, so line numbers don't change. */
    public String apply(String markdown) {
        String s = markdown.replace("...", "…");
        s = SPACED_HYPHEN.matcher(s).replaceAll(" – ");
        StringBuilder out = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch == '"') {
                char prev = i > 0 ? s.charAt(i - 1) : '\n';
                out.append(Character.isWhitespace(prev) || OPENS_AFTER.indexOf(prev) >= 0 ? '“' : '”');
            } else if (ch == '\'') {
                out.append('’');
            } else {
                out.append(ch);
            }
        }
        return out.toString();
    }

    /** Checks text that has been through {@link #apply} for paragraphs with unbalanced double quotes. */
    public List<QuoteWarning> check(String typeset) {
        List<QuoteWarning> warnings = new ArrayList<>();
        String[] lines = typeset.split("\n", -1);
        String chapter = "";
        int start = -1;
        int opening = 0;
        int closing = 0;
        StringBuilder text = new StringBuilder();
        for (int i = 0; i <= lines.length; i++) {
            String line = i < lines.length ? lines[i].strip() : "";
            boolean heading = line.startsWith("#");
            if (line.isEmpty() || heading) {
                if (start >= 0 && opening != closing) {
                    warnings.add(new QuoteWarning(start + 1, chapter, excerpt(text), opening, closing));
                }
                start = -1;
                opening = closing = 0;
                text.setLength(0);
                if (heading && line.startsWith("# ")) {
                    chapter = line.substring(2).strip();
                }
                continue;
            }
            if (start < 0) {
                start = i;
            } else {
                text.append(' ');
            }
            text.append(line);
            opening += count(line, '“');
            closing += count(line, '”');
        }
        return warnings;
    }

    private static int count(String s, char c) {
        int n = 0;
        for (int i = 0; i < s.length(); i++) {
            if (s.charAt(i) == c) {
                n++;
            }
        }
        return n;
    }

    private static String excerpt(CharSequence text) {
        return text.length() <= EXCERPT_LENGTH ? text.toString() : text.subSequence(0, EXCERPT_LENGTH - 1) + "…";
    }
}
