package dev.paul.export;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.UUID;

import javax.imageio.ImageIO;

import dev.paul.book.BookService;
import dev.paul.export.CoverService.Type;
import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import dev.paul.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

class CoverServiceTest extends IntegrationTest {

    @Autowired
    CoverService covers;

    @Autowired
    BookService books;

    @Autowired
    UserService users;

    @Autowired
    MockMvcTester mvc;

    String author;
    long bookId;

    static byte[] png(int width, int height) {
        return image(width, height, "png");
    }

    static byte[] jpeg(int width, int height) {
        return image(width, height, "jpg");
    }

    private static byte[] image(int width, int height, String format) {
        try {
            var out = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), format, out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @BeforeEach
    void book() {
        author = "c" + UUID.randomUUID().toString().substring(0, 8);
        users.create(author, "initial-pass");
        users.changeOwnPassword(author, "initial-pass", "settled-pass");
        bookId = books.create(author, "Covered", "", List.of()).book().getId();
    }

    @Test
    void storesOneCoverAndReadsItsSize() {
        assertThat(covers.info(bookId)).isEmpty();

        var info = covers.save(bookId, png(1600, 2560));
        assertThat(info.type()).isEqualTo(Type.PNG);
        assertThat(info.width()).isEqualTo(1600);
        assertThat(info.height()).isEqualTo(2560);
        assertThat(info.warnings()).isEmpty();

        covers.save(bookId, jpeg(1000, 1600));
        assertThat(covers.file(bookId)).get().extracting(CoverService.CoverFile::type).isEqualTo(Type.JPEG);
        assertThat(covers.info(bookId)).get().extracting(CoverService.CoverInfo::width).isEqualTo(1000);

        covers.delete(bookId);
        assertThat(covers.file(bookId)).isEmpty();
    }

    @Test
    void warnsAboutCoversThatWontSuitAKindle() {
        assertThat(covers.save(bookId, png(500, 800)).warnings())
                .containsExactly("This is smaller than Kindle's minimum of 625 × 1000 px.");
        assertThat(covers.save(bookId, png(2000, 2000)).warnings())
                .containsExactly("Kindle covers are 1.6 times as tall as they are wide; 1600 × 2560 px is ideal.");
    }

    @Test
    void onlyAcceptsJpegAndPngImages() {
        assertThatThrownBy(() -> covers.save(bookId, "GIF89a not this".getBytes()))
                .isInstanceOf(ApiException.class).hasMessage("The cover must be a JPEG or PNG image");
        byte[] broken = png(10, 10);
        broken = java.util.Arrays.copyOf(broken, 12);
        byte[] truncated = broken;
        assertThatThrownBy(() -> covers.save(bookId, truncated)).isInstanceOf(ApiException.class)
                .hasMessageContaining("couldn't be read");
        assertThatThrownBy(() -> covers.save(bookId, new byte[CoverService.MAX_BYTES + 1]))
                .isInstanceOf(ApiException.class).hasMessage("The cover must be smaller than 15 MB");
    }

    @Test
    void endpoints() {
        var asAuthor = user(author);
        String base = "/api/books/" + bookId + "/export/cover";
        byte[] image = png(1600, 2560);

        assertThat(mvc.get().uri(base).with(asAuthor)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.put().uri(base).with(asAuthor).with(csrf()).contentType(MediaType.IMAGE_PNG).content(image))
                .hasStatusOk().bodyJson()
                .isLenientlyEqualTo("{\"type\": \"PNG\", \"width\": 1600, \"height\": 2560, \"warnings\": []}");
        assertThat(mvc.get().uri(base).with(asAuthor)).hasStatusOk().hasContentType(MediaType.IMAGE_PNG)
                .body().isEqualTo(image);
        assertThat(mvc.get().uri("/api/books/" + bookId + "/export/settings").with(asAuthor)).hasStatusOk()
                .bodyJson().isLenientlyEqualTo("{\"cover\": {\"type\": \"PNG\", \"width\": 1600}}");
        assertThat(mvc.put().uri(base).with(asAuthor).with(csrf()).contentType(MediaType.TEXT_PLAIN)
                .content("hello")).hasStatus(HttpStatus.UNSUPPORTED_MEDIA_TYPE).bodyJson()
                .isLenientlyEqualTo("{\"code\": \"COVER_NOT_AN_IMAGE\"}");
        assertThat(mvc.delete().uri(base).with(asAuthor).with(csrf())).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(mvc.get().uri(base).with(asAuthor)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.put().uri(base).with(csrf()).contentType(MediaType.IMAGE_PNG).content(image))
                .hasStatus(HttpStatus.UNAUTHORIZED);
    }
}
