package dev.paul.export;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Year;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import dev.paul.export.ExportOptions.ChapterStart;
import tools.jackson.databind.json.JsonMapper;

/**
 * Fills in the export templates from BOOK_PIPELINE.md ({@code book.tex}, {@code meta.yaml}) for a
 * book and its options. Every value is escaped, so a title or author name can't inject LaTeX.
 */
final class BookTemplates {

    private static final Pattern PLACEHOLDER = Pattern.compile("@@([A-Z_]+)@@");

    /** polyglossia's name (and variant) for a book's language; anything else is typeset as English. */
    private static final Map<String, String> POLYGLOSSIA = Map.ofEntries(
            Map.entry("en-GB", "\\setdefaultlanguage[variant=british]{english}"),
            Map.entry("en-US", "\\setdefaultlanguage[variant=american]{english}"),
            Map.entry("en-CA", "\\setdefaultlanguage[variant=canadian]{english}"),
            Map.entry("en-AU", "\\setdefaultlanguage[variant=australian]{english}"),
            Map.entry("en-NZ", "\\setdefaultlanguage[variant=newzealand]{english}"),
            Map.entry("en", "\\setdefaultlanguage[variant=british]{english}"),
            Map.entry("de", "\\setdefaultlanguage{german}"),
            Map.entry("fr", "\\setdefaultlanguage{french}"),
            Map.entry("es", "\\setdefaultlanguage{spanish}"),
            Map.entry("it", "\\setdefaultlanguage{italian}"),
            Map.entry("nl", "\\setdefaultlanguage{dutch}"),
            Map.entry("pt", "\\setdefaultlanguage{portuguese}"),
            Map.entry("ca", "\\setdefaultlanguage{catalan}"),
            Map.entry("da", "\\setdefaultlanguage{danish}"),
            Map.entry("sv", "\\setdefaultlanguage{swedish}"),
            Map.entry("pl", "\\setdefaultlanguage{polish}"),
            Map.entry("ga", "\\setdefaultlanguage{gaelic}"));

    private BookTemplates() {}

    static String resource(String name) {
        try (InputStream in = BookTemplates.class.getResourceAsStream("/export/" + name)) {
            if (in == null) {
                throw new IllegalStateException("Missing export template " + name);
            }
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** The copyright line: the one given, or "© year author. All rights reserved.". */
    static String rights(ExportOptions options, Year year) {
        String rights = options.rights() == null ? "" : options.rights().strip();
        return rights.isEmpty() ? "© " + year + " " + options.author().strip() + ". All rights reserved." : rights;
    }

    /** {@code book.tex} for the print PDF. */
    static String bookTex(String title, String language, ExportOptions options, PrintLayout layout, Year year) {
        Map<String, String> values = new LinkedHashMap<>();
        values.put("CLASS_OPTIONS", options.fontSize() + "pt,twoside,"
                + (options.chapterStart() == ChapterStart.RIGHT ? "openright" : "openany"));
        values.put("GEOMETRY", layout.geometry());
        values.put("FONT", options.font().family());
        values.put("LANGUAGE", polyglossia(language));
        values.put("AUTHOR", latex(options.author().strip()));
        values.put("TITLE", latex(title.strip()));
        values.put("RIGHTS_PAGE", "\\clearpage\n\\null\\vfill{\\small\\noindent " + latex(rights(options, year)) + "\\par}");
        values.put("TOC", options.tableOfContents() ? "\\tableofcontents\n\\cleardoublepage" : "");
        return fill(resource("book.tex"), values);
    }

    /** {@code meta.yaml} for the EPUB, written as JSON (which pandoc reads as YAML). */
    static String epubMetadata(JsonMapper json, String title, String language, ExportOptions options, Year year) {
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("title", title.strip());
        Map<String, String> creator = new LinkedHashMap<>();
        creator.put("role", "author");
        creator.put("text", options.author().strip());
        meta.put("creator", List.of(creator));
        meta.put("lang", language == null || language.equals("auto") ? "en-GB" : language);
        meta.put("rights", rights(options, year));
        return json.writeValueAsString(meta);
    }

    static String polyglossia(String language) {
        if (language == null) {
            return POLYGLOSSIA.get("en-GB");
        }
        String exact = POLYGLOSSIA.get(language);
        if (exact != null) {
            return exact;
        }
        String base = language.split("-", 2)[0].toLowerCase(Locale.ROOT);
        return POLYGLOSSIA.getOrDefault(base, POLYGLOSSIA.get("en-GB"));
    }

    /** Escapes text for LaTeX. */
    static String latex(String text) {
        StringBuilder out = new StringBuilder(text.length());
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            switch (c) {
                case '\\' -> out.append("\\textbackslash{}");
                case '^' -> out.append("\\textasciicircum{}");
                case '~' -> out.append("\\textasciitilde{}");
                case '{', '}', '$', '&', '#', '_', '%' -> out.append('\\').append(c);
                case '\n', '\r', '\t' -> out.append(' ');
                default -> out.append(c);
            }
        }
        return out.toString();
    }

    private static String fill(String template, Map<String, String> values) {
        Matcher m = PLACEHOLDER.matcher(template);
        StringBuilder out = new StringBuilder();
        while (m.find()) {
            String value = values.get(m.group(1));
            if (value == null) {
                throw new IllegalStateException("No value for template placeholder " + m.group());
            }
            m.appendReplacement(out, Matcher.quoteReplacement(value));
        }
        m.appendTail(out);
        return out.toString();
    }
}
