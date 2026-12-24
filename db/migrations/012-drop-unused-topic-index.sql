BEGIN;

-- Topic pages find their articles through article_topic_memberships, which this partial index
-- on the primary topic can't serve, so it only slowed down saves of published articles.
DROP INDEX IF EXISTS articles_published_topic_title;

COMMIT;
