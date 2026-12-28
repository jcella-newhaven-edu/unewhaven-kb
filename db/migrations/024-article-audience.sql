-- Who an article is written for, on articles, their working drafts and revisions: 'everyone' (the
-- default, which existing rows get), 'students' or 'faculty_staff'. Every guide stays public; the
-- audience is only a label readers see and can filter by. Same definitions as in db/schema.sql.
-- ADD COLUMN IF NOT EXISTS skips the whole clause, its CHECK constraint included, when the column
-- is already there, so running this again changes nothing.
BEGIN;

ALTER TABLE articles ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'everyone'
    CHECK (audience IN ('everyone', 'students', 'faculty_staff'));
ALTER TABLE article_working_drafts ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'everyone'
    CHECK (audience IN ('everyone', 'students', 'faculty_staff'));
ALTER TABLE article_revisions ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'everyone'
    CHECK (audience IN ('everyone', 'students', 'faculty_staff'));

COMMIT;
