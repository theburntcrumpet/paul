package dev.paul.export;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Optional;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;

import dev.paul.book.BookService;
import dev.paul.storage.StorageService;
import dev.paul.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * A book's Kindle cover image (JPEG or PNG), used by EPUB exports. Kindle's ideal is 1600 × 2560 px;
 * anything smaller than 625 × 1000 px, or far from that shape, gets a warning.
 */
@Service
public class CoverService {

    public static final int MAX_BYTES = 15 * 1024 * 1024;

    static final int MIN_WIDTH = 625;
    static final int MIN_HEIGHT = 1000;
    static final double IDEAL_RATIO = 1.6;

    public enum Type {
        JPEG("image/jpeg", "jpg"),
        PNG("image/png", "png");

        private final String contentType;
        private final String extension;

        Type(String contentType, String extension) {
            this.contentType = contentType;
            this.extension = extension;
        }

        public String contentType() {
            return contentType;
        }

        String fileName() {
            return "cover." + extension;
        }
    }

    /** What's known about the cover, with advice when it won't suit a Kindle. */
    public record CoverInfo(Type type, int width, int height, long size, List<String> warnings) {}

    /** The stored cover file and its type. */
    public record CoverFile(Path path, Type type) {}

    private final StorageService storage;
    private final BookService books;

    CoverService(StorageService storage, BookService books) {
        this.storage = storage;
        this.books = books;
    }

    public Optional<CoverInfo> info(long bookId) {
        return file(bookId).map(cover -> {
            try {
                return describe(Files.readAllBytes(cover.path()), cover.type());
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        });
    }

    public Optional<CoverFile> file(long bookId) {
        books.get(bookId);
        Path dir = storage.directory(prefix(bookId));
        for (Type type : Type.values()) {
            Path path = dir.resolve(type.fileName());
            if (Files.isRegularFile(path)) {
                return Optional.of(new CoverFile(path, type));
            }
        }
        return Optional.empty();
    }

    public CoverInfo save(long bookId, byte[] image) {
        books.get(bookId);
        if (image.length > MAX_BYTES) {
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "COVER_TOO_LARGE",
                    "The cover must be smaller than " + MAX_BYTES / 1024 / 1024 + " MB");
        }
        Type type = sniff(image);
        CoverInfo info = describe(image, type);
        Path dir = storage.directory(prefix(bookId));
        try {
            Path temp = Files.createTempFile(dir, ".upload-", ".part");
            Files.write(temp, image);
            for (Type other : Type.values()) {
                Files.deleteIfExists(dir.resolve(other.fileName()));
            }
            Files.move(temp, dir.resolve(type.fileName()));
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot store the cover", e);
        }
        return info;
    }

    public void delete(long bookId) {
        books.get(bookId);
        storage.deleteTree(prefix(bookId));
    }

    static String prefix(long bookId) {
        return "books/" + bookId + "/cover";
    }

    static Type sniff(byte[] image) {
        if (image.length > 3 && (image[0] & 0xFF) == 0xFF && (image[1] & 0xFF) == 0xD8 && (image[2] & 0xFF) == 0xFF) {
            return Type.JPEG;
        }
        if (image.length > 8 && (image[0] & 0xFF) == 0x89 && image[1] == 'P' && image[2] == 'N' && image[3] == 'G') {
            return Type.PNG;
        }
        throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "COVER_NOT_AN_IMAGE",
                "The cover must be a JPEG or PNG image");
    }

    /** Reads the image's size from its header, without decoding the whole picture. */
    static CoverInfo describe(byte[] image, Type type) {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(image))) {
            Iterator<ImageReader> readers = in == null ? null : ImageIO.getImageReaders(in);
            if (readers == null || !readers.hasNext()) {
                throw unreadable();
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(in, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                return new CoverInfo(type, width, height, image.length, warnings(width, height));
            } finally {
                reader.dispose();
            }
        } catch (IOException e) {
            throw unreadable();
        }
    }

    static List<String> warnings(int width, int height) {
        List<String> warnings = new ArrayList<>();
        if (width < MIN_WIDTH || height < MIN_HEIGHT) {
            warnings.add("This is smaller than Kindle's minimum of " + MIN_WIDTH + " × " + MIN_HEIGHT + " px.");
        }
        double ratio = (double) height / width;
        if (Math.abs(ratio - IDEAL_RATIO) > 0.1) {
            warnings.add("Kindle covers are 1.6 times as tall as they are wide; 1600 × 2560 px is ideal.");
        }
        return warnings;
    }

    private static ApiException unreadable() {
        return new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "COVER_NOT_AN_IMAGE",
                "That image couldn't be read. Save it as a JPEG or PNG and try again.");
    }
}
