-- Publishing export. Each book remembers its export options (trim size, author name, …) as JSON;
-- updated_by lets a new book default to the author name its user last exported under.
CREATE TABLE export_settings (
    book_id    INTEGER   PRIMARY KEY REFERENCES books (id) ON DELETE CASCADE,
    options    TEXT      NOT NULL,
    updated_by INTEGER   REFERENCES users (id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL
);

CREATE INDEX idx_export_settings_updated_by ON export_settings (updated_by, updated_at);

-- An export of the manuscript to a print PDF or an EPUB. Jobs run one at a time in the background;
-- the output file lives in the book's storage (books/<book>/exports/<job>/) until the job is
-- cleaned up. options and result are JSON.
CREATE TABLE export_jobs (
    id          INTEGER      PRIMARY KEY AUTOINCREMENT,
    book_id     INTEGER      NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    format      VARCHAR(10)  NOT NULL,
    status      VARCHAR(20)  NOT NULL,
    step        INTEGER      NOT NULL,
    steps       INTEGER      NOT NULL,
    step_label  VARCHAR(100) NOT NULL,
    version_no  INTEGER      NOT NULL,
    options     TEXT         NOT NULL,
    result      TEXT,
    error       TEXT,
    created_by  INTEGER      REFERENCES users (id) ON DELETE SET NULL,
    created_at  TIMESTAMP    NOT NULL,
    finished_at TIMESTAMP
);

CREATE INDEX idx_export_jobs_book ON export_jobs (book_id, created_at);
