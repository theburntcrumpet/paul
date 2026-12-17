package dev.paul.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

class FileSystemStorageServiceTest {

    @TempDir
    Path tmp;

    FileSystemStorageService storage;

    @BeforeEach
    void setUp() {
        storage = new FileSystemStorageService(tmp.resolve("files"));
    }

    @Test
    void writesReadsAndOverwritesUtf8Text() {
        storage.write("books/1/versions/1.md", "“Curly” quotes – and an ellipsis…");

        assertThat(storage.exists("books/1/versions/1.md")).isTrue();
        assertThat(storage.read("books/1/versions/1.md")).contains("“Curly” quotes – and an ellipsis…");

        storage.write("books/1/versions/1.md", "replaced");
        assertThat(storage.read("books/1/versions/1.md")).contains("replaced");
    }

    @Test
    void leavesNoTemporaryFilesBehind() throws Exception {
        storage.write("books/1/notes/a.md", "x");

        try (var files = Files.list(tmp.resolve("files/books/1/notes"))) {
            assertThat(files.map(p -> p.getFileName().toString())).containsExactly("a.md");
        }
    }

    @Test
    void missingFilesAreEmptyAndDeletesAreIdempotent() {
        assertThat(storage.read("nope.md")).isEmpty();
        assertThat(storage.exists("nope.md")).isFalse();

        storage.delete("nope.md");
        storage.deleteTree("books/404");
    }

    @Test
    void deletesSingleFilesAndWholeTrees() {
        storage.write("books/1/versions/1.md", "a");
        storage.write("books/1/versions/2.md", "b");
        storage.write("books/2/versions/1.md", "other book");

        storage.delete("books/1/versions/1.md");
        assertThat(storage.exists("books/1/versions/1.md")).isFalse();
        assertThat(storage.exists("books/1/versions/2.md")).isTrue();

        storage.deleteTree("books/1");
        assertThat(tmp.resolve("files/books/1")).doesNotExist();
        assertThat(storage.read("books/2/versions/1.md")).contains("other book");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {" ", "../escape.md", "books/../../escape.md", "/etc/passwd", "books\\1.md", "a\0b"})
    void rejectsKeysThatCouldEscapeTheStore(String key) {
        assertThatThrownBy(() -> storage.write(key, "x")).isInstanceOf(IllegalArgumentException.class);
        assertThat(tmp.resolve("escape.md")).doesNotExist();
    }

    @Test
    void refusesToDeleteTheWholeStore() {
        assertThatThrownBy(() -> storage.deleteTree("books/..")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.deleteTree(".")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void handsOutLocalDirectoriesInsideTheStore() throws Exception {
        var dir = storage.directory("books/1/exports/7");

        assertThat(dir).isDirectory().isEqualTo(tmp.resolve("files/books/1/exports/7").toAbsolutePath().normalize());
        java.nio.file.Files.writeString(dir.resolve("book.pdf"), "pdf");
        storage.deleteTree("books/1");
        assertThat(dir).doesNotExist();
        assertThatThrownBy(() -> storage.directory("../outside")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.directory(".")).isInstanceOf(IllegalArgumentException.class);
    }
}
