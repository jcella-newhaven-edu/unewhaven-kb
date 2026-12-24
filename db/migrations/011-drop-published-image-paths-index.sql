BEGIN;

-- The public image route now checks the image-source index from 008, and a GIN index on the whole
-- body can't serve its any-depth lookup, so this one only slowed down saves of published articles.
DROP INDEX IF EXISTS articles_published_image_paths;

COMMIT;
