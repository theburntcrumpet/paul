-- How many versions to keep per book: -1 keeps every version; N >= 1 keeps the newest N.
ALTER TABLE books ADD COLUMN versions_to_keep INTEGER NOT NULL DEFAULT -1;
