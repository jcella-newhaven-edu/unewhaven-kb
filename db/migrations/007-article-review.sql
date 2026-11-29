BEGIN;

ALTER TABLE articles
    ADD COLUMN IF NOT EXISTS last_reviewed_at timestamptz,
    ADD COLUMN IF NOT EXISTS last_reviewer_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS review_version bigint NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION advance_article_review_version()
RETURNS trigger
LANGUAGE plpgsql
AS $review$
BEGIN
    NEW.review_version := OLD.review_version + 1;
    RETURN NEW;
END;
$review$;

DROP TRIGGER IF EXISTS advance_article_review_version ON articles;
CREATE TRIGGER advance_article_review_version
    BEFORE UPDATE OF owner_id, review_due_on, last_reviewed_at, last_reviewer_id ON articles
    FOR EACH ROW WHEN (
        (OLD.owner_id, OLD.review_due_on, OLD.last_reviewed_at, OLD.last_reviewer_id)
        IS DISTINCT FROM
        (NEW.owner_id, NEW.review_due_on, NEW.last_reviewed_at, NEW.last_reviewer_id)
    )
    EXECUTE FUNCTION advance_article_review_version();

COMMIT;
