package dev.paul.check;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Splits markdown into LanguageTool "annotated text": prose is checked, markdown syntax is marked
 * as markup and skipped. Offsets in LanguageTool's results still refer to the original text, so
 * the editor can underline the right characters.
 */
final class MarkdownAnnotator {

    /** One piece of annotated text: either prose to check or markup to skip. */
    record Part(String text, boolean markup) {}

    /** A whole line that is only markup: scene breaks like {@code * * *}, rules, code fences. */
    private static final Pattern MARKUP_LINE = Pattern.compile("^\\s*(?:(?:\\*\\s*){3,}|(?:-\\s*){3,}|(?:_\\s*){3,}|```.*|~~~.*)\\s*$");
    /** Syntax at the start of a line: headings, quotes, list bullets, numbered lists. */
    private static final Pattern LINE_PREFIX = Pattern.compile("^(\\s*(?:#{1,6}\\s+|>\\s?|[*+-]\\s+|\\d+[.)]\\s+))");
    /** Inline syntax: emphasis/strong markers, inline code, link targets. */
    private static final Pattern INLINE = Pattern.compile("(`[^`\\n]*`|\\]\\([^)\\n]*\\)|\\*{1,3}|(?<![\\p{L}\\p{N}])_{1,3}|_{1,3}(?![\\p{L}\\p{N}])|\\[)");

    private MarkdownAnnotator() {}

    static List<Part> annotate(String markdown) {
        List<Part> parts = new ArrayList<>();
        int start = 0;
        while (start <= markdown.length()) {
            int end = markdown.indexOf('\n', start);
            String line = end == -1 ? markdown.substring(start) : markdown.substring(start, end);
            annotateLine(line, parts);
            if (end == -1) {
                break;
            }
            add(parts, "\n", false);
            start = end + 1;
        }
        return parts;
    }

    private static void annotateLine(String line, List<Part> parts) {
        if (MARKUP_LINE.matcher(line).matches()) {
            add(parts, line, true);
            return;
        }
        int from = 0;
        Matcher prefix = LINE_PREFIX.matcher(line);
        if (prefix.find()) {
            add(parts, prefix.group(1), true);
            from = prefix.end();
        }
        Matcher inline = INLINE.matcher(line);
        inline.region(from, line.length());
        while (inline.find()) {
            add(parts, line.substring(from, inline.start()), false);
            add(parts, inline.group(), true);
            from = inline.end();
        }
        add(parts, line.substring(from), false);
    }

    /** Appends, merging with the previous part of the same kind and dropping empty pieces. */
    private static void add(List<Part> parts, String text, boolean markup) {
        if (text.isEmpty()) {
            return;
        }
        if (!parts.isEmpty() && parts.getLast().markup() == markup) {
            parts.set(parts.size() - 1, new Part(parts.getLast().text() + text, markup));
        } else {
            parts.add(new Part(text, markup));
        }
    }
}
