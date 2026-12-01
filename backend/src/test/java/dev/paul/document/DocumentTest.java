package dev.paul.document;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

import java.util.List;
import java.util.UUID;

import dev.paul.book.BookService;
import dev.paul.document.DocumentService.Kind;
import dev.paul.storage.StorageService;
import dev.paul.support.IntegrationTest;
import dev.paul.user.UserService;
import dev.paul.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

class DocumentTest extends IntegrationTest {

    @Autowired
    DocumentService documents;

    @Autowired
    BookService books;

    @Autowired
    UserService users;

    @Autowired
    StorageService storage;

    @Autowired
    MockMvcTester mvc;

    String author;
    long bookId;

    @BeforeEach
    void book() {
        author = "n" + UUID.randomUUID().toString().substring(0, 8);
        users.create(author, "initial-pass");
        users.changeOwnPassword(author, "initial-pass", "settled-pass");
        bookId = books.create(author, "Noted", "", List.of()).book().getId();
    }

    @Test
    void notesAreSeparateMarkdownFiles() {
        var note = documents.create(bookId, Kind.NOTE, "  Plot   ideas ", "- the pub burns down?");

        assertThat(note.title()).isEqualTo("Plot ideas");
        assertThat(note.revision()).isEqualTo(1);
        assertThat(storage.read("books/" + bookId + "/notes/" + note.id() + ".md")).contains("- the pub burns down?");
        assertThat(documents.get(bookId, Kind.NOTE, note.id()).content()).isEqualTo("- the pub burns down?");
    }

    @Test
    void untitledDocumentsGetSensibleDefaults() {
        var note = documents.create(bookId, Kind.NOTE, null, null);
        var board = documents.create(bookId, Kind.WHITEBOARD, " ", null);

        assertThat(note.title()).isEqualTo("Untitled note");
        assertThat(note.content()).isEmpty();
        assertThat(board.title()).isEqualTo("Untitled whiteboard");
        assertThat(board.content()).contains("\"elements\":[]");
        assertThat(storage.exists("books/" + bookId + "/whiteboards/" + board.id() + ".excalidraw.json")).isTrue();
    }

    @Test
    void savingBumpsTheRevisionAndRefusesStaleSaves() {
        var note = documents.create(bookId, Kind.NOTE, "Research", "v1");

        var saved = documents.save(bookId, Kind.NOTE, note.id(), 1, null, "v2");
        assertThat(saved.revision()).isEqualTo(2);
        assertThat(saved.title()).isEqualTo("Research");

        assertThatThrownBy(() -> documents.save(bookId, Kind.NOTE, note.id(), 1, null, "from another device"))
                .isInstanceOfSatisfying(RevisionConflictException.class, e -> assertThat(e.getCurrentRevision()).isEqualTo(2));
        assertThat(documents.get(bookId, Kind.NOTE, note.id()).content()).isEqualTo("v2");

        var renamed = documents.save(bookId, Kind.NOTE, note.id(), 2, "Research (old)", null);
        assertThat(renamed.revision()).isEqualTo(3);
        assertThat(renamed.content()).isEqualTo("v2");
    }

    @Test
    void listsMostRecentlyChangedFirstAndKeepsKindsApart() {
        var older = documents.create(bookId, Kind.NOTE, "Older", "");
        documents.create(bookId, Kind.NOTE, "Newer", "");
        documents.create(bookId, Kind.WHITEBOARD, "Map", null);
        documents.save(bookId, Kind.NOTE, older.id(), 1, null, "touched");

        assertThat(documents.list(bookId, Kind.NOTE)).extracting(DocumentService.Summary::title)
                .containsExactly("Older", "Newer");
        assertThat(documents.list(bookId, Kind.WHITEBOARD)).extracting(DocumentService.Summary::title)
                .containsExactly("Map");
        assertThatThrownBy(() -> documents.get(bookId, Kind.WHITEBOARD, older.id()))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void whiteboardsMustBeExcalidrawScenes() {
        for (String bad : new String[] {"not json", "[]", "{\"elements\":{}}", "null"}) {
            assertThatThrownBy(() -> documents.create(bookId, Kind.WHITEBOARD, "Bad", bad))
                    .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getCode()).isEqualTo("INVALID_WHITEBOARD"));
        }
        var board = documents.create(bookId, Kind.WHITEBOARD, "Good", "{\"type\":\"excalidraw\",\"elements\":[{\"id\":\"a\"}]}");
        assertThat(board.content()).contains("\"id\":\"a\"");
    }

    @Test
    void deletingRemovesTheFile() {
        var note = documents.create(bookId, Kind.NOTE, "Gone", "bye");

        documents.delete(bookId, Kind.NOTE, note.id());

        assertThat(documents.list(bookId, Kind.NOTE)).isEmpty();
        assertThat(storage.exists("books/" + bookId + "/notes/" + note.id() + ".md")).isFalse();
    }

    @Test
    void deletingTheBookRemovesItsNotesAndWhiteboards() {
        var note = documents.create(bookId, Kind.NOTE, "Gone", "bye");
        documents.create(bookId, Kind.WHITEBOARD, "Gone", null);

        books.delete(bookId, "delete me");

        assertThat(storage.exists("books/" + bookId + "/notes/" + note.id() + ".md")).isFalse();
        assertThatThrownBy(() -> documents.list(bookId, Kind.NOTE)).isInstanceOf(ApiException.class);
    }

    @Test
    void endpoints() throws Exception {
        var asAuthor = user(author);
        String base = "/api/books/" + bookId;

        var created = mvc.post().uri(base + "/notes").with(asAuthor).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Timeline\",\"content\":\"1999: born\"}")
                .exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED).bodyJson()
                .isLenientlyEqualTo("{\"title\":\"Timeline\",\"revision\":1,\"content\":\"1999: born\"}");
        String id = created.getMvcResult().getResponse().getContentAsString().replaceAll(".*\"id\":(\\d+).*", "$1");

        assertThat(mvc.get().uri(base + "/notes").with(asAuthor)).hasStatusOk().bodyJson()
                .isLenientlyEqualTo("[{\"title\":\"Timeline\",\"revision\":1}]");
        assertThat(mvc.put().uri(base + "/notes/" + id).with(asAuthor).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"baseRevision\":1,\"content\":\"2000: walked\"}"))
                .hasStatusOk().bodyJson().isLenientlyEqualTo("{\"revision\":2,\"content\":\"2000: walked\"}");
        assertThat(mvc.put().uri(base + "/notes/" + id).with(asAuthor).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"baseRevision\":1,\"content\":\"stale\"}"))
                .hasStatus(HttpStatus.CONFLICT).bodyJson()
                .isLenientlyEqualTo("{\"code\":\"REVISION_CONFLICT\",\"currentRevision\":2}");
        assertThat(mvc.get().uri(base + "/whiteboards").with(asAuthor)).hasStatusOk().bodyJson().isStrictlyEqualTo("[]");
        assertThat(mvc.get().uri(base + "/sketches").with(asAuthor)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.delete().uri(base + "/notes/" + id).with(asAuthor).with(csrf())).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(mvc.get().uri(base + "/notes").with(asAuthor)).hasStatusOk().bodyJson().isStrictlyEqualTo("[]");
        assertThat(mvc.get().uri(base + "/notes")).hasStatus(HttpStatus.UNAUTHORIZED);
    }
}
