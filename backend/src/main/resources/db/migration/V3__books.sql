CREATE TABLE books (
    id              INTEGER      PRIMARY KEY AUTOINCREMENT,
    title           VARCHAR(200) NOT NULL,
    description     TEXT         NOT NULL DEFAULT '',
    current_version INTEGER      NOT NULL,
    created_by      INTEGER      REFERENCES users (id) ON DELETE SET NULL,
    created_at      TIMESTAMP    NOT NULL,
    updated_at      TIMESTAMP    NOT NULL
);

CREATE TABLE book_tags (
    book_id INTEGER     NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    tag     VARCHAR(40) NOT NULL,
    PRIMARY KEY (book_id, tag)
);

-- Every change to a book (content or metadata) is a new, immutable version. Versions that only
-- change metadata point at the previous version's content file instead of copying it.
CREATE TABLE book_versions (
    id             INTEGER      PRIMARY KEY AUTOINCREMENT,
    book_id        INTEGER      NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    version_no     INTEGER      NOT NULL,
    kind           VARCHAR(20)  NOT NULL,
    title          VARCHAR(200) NOT NULL,
    description    TEXT         NOT NULL,
    tags_json      TEXT         NOT NULL,
    content_path   VARCHAR(500) NOT NULL,
    content_sha256 CHAR(64)     NOT NULL,
    word_count     INTEGER      NOT NULL,
    created_by     INTEGER      REFERENCES users (id) ON DELETE SET NULL,
    created_at     TIMESTAMP    NOT NULL,
    UNIQUE (book_id, version_no)
);
