-- "Was this article helpful?" counts per article per day. Same definition as in db/schema.sql.
BEGIN;

CREATE TABLE IF NOT EXISTS article_feedback_daily (
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    day date NOT NULL,
    helpful integer NOT NULL DEFAULT 0 CHECK (helpful >= 0),
    not_helpful integer NOT NULL DEFAULT 0 CHECK (not_helpful >= 0),
    outdated integer NOT NULL DEFAULT 0 CHECK (outdated >= 0),
    steps_failed integer NOT NULL DEFAULT 0 CHECK (steps_failed >= 0),
    hard_to_follow integer NOT NULL DEFAULT 0 CHECK (hard_to_follow >= 0),
    not_what_i_needed integer NOT NULL DEFAULT 0 CHECK (not_what_i_needed >= 0),
    PRIMARY KEY (article_slug, day),
    CONSTRAINT article_feedback_daily_reasons_within_not_helpful
        CHECK (outdated + steps_failed + hard_to_follow + not_what_i_needed <= not_helpful)
);

CREATE INDEX IF NOT EXISTS article_feedback_daily_day
    ON article_feedback_daily (day);

COMMIT;
