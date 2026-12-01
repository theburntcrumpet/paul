CREATE TABLE characters (
    id           INTEGER      PRIMARY KEY AUTOINCREMENT,
    book_id      INTEGER      NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    name         VARCHAR(120) NOT NULL,
    aliases_json TEXT         NOT NULL DEFAULT '[]',
    summary      VARCHAR(300) NOT NULL DEFAULT '',
    description  TEXT         NOT NULL DEFAULT '',
    colour       VARCHAR(7),
    created_at   TIMESTAMP    NOT NULL,
    updated_at   TIMESTAMP    NOT NULL
);

CREATE INDEX idx_characters_book ON characters (book_id);

-- PARENT is directed (from = parent, to = child); the other types are symmetric and stored
-- with from_id < to_id so each pair is recorded once.
CREATE TABLE relationships (
    id         INTEGER     PRIMARY KEY AUTOINCREMENT,
    book_id    INTEGER     NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    from_id    INTEGER     NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
    to_id      INTEGER     NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
    type       VARCHAR(20) NOT NULL,
    label      VARCHAR(60) NOT NULL DEFAULT '',
    created_at TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (from_id, to_id, type)
);

CREATE INDEX idx_relationships_book ON relationships (book_id);

-- Where each character sits in the relationship graph, as JSON {"<characterId>": {"x":…, "y":…}}.
CREATE TABLE character_layouts (
    book_id     INTEGER   PRIMARY KEY REFERENCES books (id) ON DELETE CASCADE,
    layout_json TEXT      NOT NULL,
    updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
