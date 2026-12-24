-- The trash: a deleted article is kept, unpublished, for 30 days before the app removes it for good.
-- Same definition as in db/schema.sql.
BEGIN;

ALTER TABLE articles
    ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
    ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS was_published boolean;

DO $trash$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'articles'::regclass AND conname = 'articles_trash_fields'
    ) THEN
        ALTER TABLE articles ADD CONSTRAINT articles_trash_fields CHECK (
            (deleted_at IS NULL AND deleted_by IS NULL AND was_published IS NULL)
            OR (deleted_at IS NOT NULL AND was_published IS NOT NULL)
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'articles'::regclass AND conname = 'articles_trash_not_published'
    ) THEN
        ALTER TABLE articles ADD CONSTRAINT articles_trash_not_published CHECK (deleted_at IS NULL OR NOT published);
    END IF;
END;
$trash$;

CREATE INDEX IF NOT EXISTS articles_trash
    ON articles (deleted_at) WHERE deleted_at IS NOT NULL;

COMMIT;
