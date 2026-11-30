-- The language a book is written in, used for spelling and grammar checks (LanguageTool code).
ALTER TABLE books ADD COLUMN language VARCHAR(20) NOT NULL DEFAULT 'en-GB';

-- Words each writer has told the checker are correct (character names, dialect, invented words).
CREATE TABLE user_dictionary (
    user_id    INTEGER      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    word       VARCHAR(100) NOT NULL,
    created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, word)
);
