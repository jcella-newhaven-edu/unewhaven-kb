-- Search keywords on articles, their working drafts and revisions, folded into the search vector,
-- and the search synonym groups administrators manage, which replace the two groups that were built
-- into the app. Same definitions as in db/schema.sql.
BEGIN;

CREATE OR REPLACE FUNCTION article_keywords_text(keywords text[]) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    RETURN array_to_string(keywords, ' ');

ALTER TABLE articles ADD COLUMN IF NOT EXISTS keywords text[] NOT NULL DEFAULT '{}';
ALTER TABLE article_working_drafts ADD COLUMN IF NOT EXISTS keywords text[] NOT NULL DEFAULT '{}';
ALTER TABLE article_revisions ADD COLUMN IF NOT EXISTS keywords text[] NOT NULL DEFAULT '{}';

-- The search vector gains the keywords at the title's weight. SET EXPRESSION (PostgreSQL 17 and
-- later) rewrites the table and rebuilds its indexes, article_search included, so it runs only
-- while the expression lacks the keywords: running this again leaves the rows alone.
DO $search$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'articles' AND column_name = 'search_document'
          AND generation_expression LIKE '%article_keywords_text%'
    ) THEN
        ALTER TABLE articles ALTER COLUMN search_document SET EXPRESSION AS (
            setweight(to_tsvector('english', title), 'A') ||
            setweight(to_tsvector('english', article_keywords_text(keywords)), 'A') ||
            setweight(to_tsvector('english', summary), 'B') ||
            setweight(to_tsvector('english', body_text), 'C')
        );
    END IF;
END;
$search$;

CREATE INDEX IF NOT EXISTS article_search
    ON articles USING gin (search_document) WHERE published;

-- Created and seeded together, so a group an administrator deletes doesn't come back when this
-- runs again. The seed is the two groups the app had built in.
DO $synonyms$
BEGIN
    IF to_regclass('search_synonym_groups') IS NULL THEN
        CREATE TABLE search_synonym_groups (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            terms text[] NOT NULL CHECK (cardinality(terms) BETWEEN 2 AND 10),
            created_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
            updated_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
            created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
            updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
        );
        INSERT INTO search_synonym_groups (terms) VALUES
            (ARRAY['mfa', '2fa', 'authenticator', 'multifactor', 'twofactor',
                   'multi factor authentication', 'two factor authentication']),
            (ARRAY['wifi', 'wi-fi', 'wireless', 'wi fi']);
    END IF;
END;
$synonyms$;

-- The audit log's entity types gain 'synonym', for changes to synonym groups. Replaced only while
-- it lacks it, so running this again changes nothing.
DO $entities$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'audit_events'::regclass AND conname = 'audit_events_entity_type_check'
          AND pg_get_constraintdef(oid) LIKE '%synonym%'
    ) THEN
        ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_entity_type_check;
        ALTER TABLE audit_events ADD CONSTRAINT audit_events_entity_type_check
            CHECK (entity_type IN ('article', 'topic', 'alert', 'account', 'content', 'image', 'system', 'synonym'));
    END IF;
END;
$entities$;

COMMIT;
