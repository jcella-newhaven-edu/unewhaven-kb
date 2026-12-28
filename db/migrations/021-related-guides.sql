-- Related guides: up to five other articles an editor picks for each article, in order, which the
-- article page lists after the body. The live picks are rows of article_related_guides; working
-- drafts and revisions keep theirs as an array of slugs, which a trigger keeps current when a
-- picked article is renamed or deleted. Same definitions as in db/schema.sql.
BEGIN;

CREATE TABLE IF NOT EXISTS article_related_guides (
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    related_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 5),
    PRIMARY KEY (article_slug, related_slug),
    UNIQUE (article_slug, position),
    CONSTRAINT article_related_guides_not_self CHECK (article_slug <> related_slug)
);

CREATE INDEX IF NOT EXISTS article_related_guides_by_related
    ON article_related_guides (related_slug);

ALTER TABLE article_working_drafts
    ADD COLUMN IF NOT EXISTS related_slugs text[] NOT NULL DEFAULT '{}' CHECK (cardinality(related_slugs) <= 5);
ALTER TABLE article_revisions
    ADD COLUMN IF NOT EXISTS related_slugs text[] NOT NULL DEFAULT '{}' CHECK (cardinality(related_slugs) <= 5);

CREATE INDEX IF NOT EXISTS article_working_drafts_related
    ON article_working_drafts USING gin (related_slugs);

CREATE INDEX IF NOT EXISTS article_revisions_related
    ON article_revisions USING gin (related_slugs);

CREATE OR REPLACE FUNCTION follow_related_guide_slug()
RETURNS trigger
LANGUAGE plpgsql
AS $related$
BEGIN
    IF TG_OP = 'DELETE' THEN
        UPDATE article_working_drafts SET related_slugs = array_remove(related_slugs, OLD.slug)
        WHERE related_slugs @> ARRAY[OLD.slug];
        UPDATE article_revisions SET related_slugs = array_remove(related_slugs, OLD.slug)
        WHERE related_slugs @> ARRAY[OLD.slug];
        RETURN OLD;
    END IF;

    UPDATE article_working_drafts SET related_slugs = array_replace(related_slugs, OLD.slug, NEW.slug)
    WHERE related_slugs @> ARRAY[OLD.slug];
    UPDATE article_revisions SET related_slugs = array_replace(related_slugs, OLD.slug, NEW.slug)
    WHERE related_slugs @> ARRAY[OLD.slug];
    RETURN NEW;
END;
$related$;

CREATE OR REPLACE TRIGGER follow_renamed_related_guide
    AFTER UPDATE OF slug ON articles
    FOR EACH ROW WHEN (OLD.slug IS DISTINCT FROM NEW.slug)
    EXECUTE FUNCTION follow_related_guide_slug();

CREATE OR REPLACE TRIGGER follow_deleted_related_guide
    AFTER DELETE ON articles
    FOR EACH ROW EXECUTE FUNCTION follow_related_guide_slug();

COMMIT;
