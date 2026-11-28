package dev.paul.book;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.regex.Pattern;

/** Helpers for manuscript text. */
final class Manuscripts {

    private static final Pattern WHITESPACE = Pattern.compile("\\s+");
    /** Tokens that are only markdown syntax or punctuation (heading hashes, bullets, scene breaks, dashes). */
    private static final Pattern MARKUP_ONLY = Pattern.compile("^[#*\\-_>`~|=+–—…]+$");

    private Manuscripts() {}

    static String sha256(String content) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(content.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is always available", e);
        }
    }

    /** Counts words the way a writer would: markdown punctuation like {@code #} or {@code * * *} is not a word. */
    static int wordCount(String content) {
        String trimmed = content.strip();
        if (trimmed.isEmpty()) {
            return 0;
        }
        int count = 0;
        for (String token : WHITESPACE.split(trimmed)) {
            if (!MARKUP_ONLY.matcher(token).matches()) {
                count++;
            }
        }
        return count;
    }

    static String contentKey(long bookId, int versionNo) {
        return "books/" + bookId + "/versions/" + versionNo + ".md";
    }

    static String bookPrefix(long bookId) {
        return "books/" + bookId;
    }
}
