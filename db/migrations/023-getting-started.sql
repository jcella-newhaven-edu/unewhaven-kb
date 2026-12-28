-- Getting started groups for the public /getting-started pages, the guides each group's page lists,
-- and the audit log entity type for changes to them. Same definitions as in db/schema.sql.
BEGIN;

-- Created and seeded together, so the Students link an administrator deletes doesn't come back
-- when this runs again. The seed is the student getting started page the University already has.
DO $groups$
BEGIN
    IF to_regclass('getting_started_groups') IS NULL THEN
        CREATE TABLE getting_started_groups (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 96),
            title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120 AND btrim(title) <> ''),
            intro text NOT NULL DEFAULT '' CHECK (char_length(intro) <= 1000),
            external_url text CHECK (external_url LIKE 'https://_%' AND char_length(external_url) <= 2000),
            published boolean NOT NULL DEFAULT false,
            position integer NOT NULL CHECK (position >= 1),
            created_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
            updated_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
            created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
            updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
        );
        INSERT INTO getting_started_groups (slug, title, external_url, published, position)
        VALUES ('students', 'Students', 'https://studentsupport.newhaven.edu/newstudent/', true, 1);
    END IF;
END;
$groups$;

CREATE TABLE IF NOT EXISTS getting_started_items (
    group_id bigint NOT NULL REFERENCES getting_started_groups(id) ON DELETE CASCADE,
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 30),
    PRIMARY KEY (group_id, article_slug),
    UNIQUE (group_id, position)
);

CREATE INDEX IF NOT EXISTS getting_started_items_by_article
    ON getting_started_items (article_slug);

-- The audit log's entity types gain 'getting_started'. Replaced only while it lacks it, so running
-- this again changes nothing.
DO $entities$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'audit_events'::regclass AND conname = 'audit_events_entity_type_check'
          AND pg_get_constraintdef(oid) LIKE '%getting_started%'
    ) THEN
        ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_entity_type_check;
        ALTER TABLE audit_events ADD CONSTRAINT audit_events_entity_type_check
            CHECK (entity_type IN ('article', 'topic', 'alert', 'account', 'content', 'image', 'system', 'synonym', 'getting_started'));
    END IF;
END;
$entities$;

COMMIT;
