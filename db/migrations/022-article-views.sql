-- Anonymous article view counts: one row per article per Connecticut day, holding only a count.
-- Same definition as in db/schema.sql.
BEGIN;

CREATE TABLE IF NOT EXISTS article_view_daily (
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    day date NOT NULL,
    views integer NOT NULL DEFAULT 0 CHECK (views >= 0),
    PRIMARY KEY (article_slug, day)
);

CREATE INDEX IF NOT EXISTS article_view_daily_day
    ON article_view_daily (day);

COMMIT;
