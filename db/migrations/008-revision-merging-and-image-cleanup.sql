BEGIN;

-- Rapid draft saves by one editor update the latest mergeable revision instead of adding rows.
-- Existing revisions stay as they are and are never merged into.
ALTER TABLE article_revisions
    ADD COLUMN IF NOT EXISTS mergeable boolean NOT NULL DEFAULT false;

-- When a merged revision got its first save, so merging stops after a bounded span.
ALTER TABLE article_revisions
    ADD COLUMN IF NOT EXISTS merged_since timestamptz;

-- Image cleanup checks every body that could still show an uploaded image.
CREATE INDEX IF NOT EXISTS articles_image_sources
    ON articles USING gin ((jsonb_path_query_array(body, '$.** ? (@.type == "image").attrs.src')) jsonb_path_ops);

CREATE INDEX IF NOT EXISTS article_working_drafts_image_sources
    ON article_working_drafts USING gin ((jsonb_path_query_array(body, '$.** ? (@.type == "image").attrs.src')) jsonb_path_ops);

CREATE INDEX IF NOT EXISTS article_revisions_image_sources
    ON article_revisions USING gin ((jsonb_path_query_array(body, '$.** ? (@.type == "image").attrs.src')) jsonb_path_ops);

CREATE INDEX IF NOT EXISTS article_images_created
    ON article_images (created_at);

COMMIT;
