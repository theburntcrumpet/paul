-- Notes (markdown) and whiteboards (Excalidraw scenes) that belong to a book. The content lives in
-- a file (books/<book>/notes/<id>.md or books/<book>/whiteboards/<id>.excalidraw.json); the row
-- holds the title and a revision number used to stop devices overwriting each other's saves.
CREATE TABLE book_documents (
    id         INTEGER      PRIMARY KEY AUTOINCREMENT,
    book_id    INTEGER      NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    kind       VARCHAR(20)  NOT NULL,
    title      VARCHAR(200) NOT NULL,
    revision   INTEGER      NOT NULL,
    created_at TIMESTAMP    NOT NULL,
    updated_at TIMESTAMP    NOT NULL
);

CREATE INDEX idx_book_documents_book_kind ON book_documents (book_id, kind);
