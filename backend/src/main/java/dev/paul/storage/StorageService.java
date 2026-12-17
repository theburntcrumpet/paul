package dev.paul.storage;

import java.util.Optional;

/**
 * Stores text files (manuscripts, notes, whiteboards) by key, e.g.
 * {@code books/42/versions/3.md}. Keys use forward slashes and must stay inside the store.
 * Backed by the filesystem today; an S3 implementation can replace it without touching callers.
 */
public interface StorageService {

    /** Writes the file atomically: readers see either the old or the new content, never a mix. */
    void write(String key, String content);

    Optional<String> read(String key);

    boolean exists(String key);

    /** Deletes one file; missing files are ignored. */
    void delete(String key);

    /** Deletes everything under {@code prefix} (a "directory"); missing prefixes are ignored. */
    void deleteTree(String prefix);

    /**
     * A local directory for {@code prefix}, created if missing, for work that needs real files on
     * disk (exports run command-line tools). It's deleted along with its book like any other prefix.
     */
    java.nio.file.Path directory(String prefix);
}
