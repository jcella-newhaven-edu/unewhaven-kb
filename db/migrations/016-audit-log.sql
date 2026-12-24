-- The audit log ("Activity" in the admin area). Same definition as in db/schema.sql.
BEGIN;

CREATE TABLE IF NOT EXISTS audit_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    actor_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    actor_name text,
    actor_role text CHECK (actor_role IN ('admin', 'editor')),
    action text NOT NULL CHECK (action ~ '^[a-z_]+\.[a-z_]+$' AND char_length(action) <= 64),
    entity_type text NOT NULL
        CHECK (entity_type IN ('article', 'topic', 'alert', 'account', 'content', 'image', 'system')),
    entity_id text,
    entity_label text,
    details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object'),
    repeat_count integer NOT NULL DEFAULT 1 CHECK (repeat_count >= 1),
    last_occurred_at timestamptz
);

CREATE INDEX IF NOT EXISTS audit_events_recent
    ON audit_events (occurred_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS audit_events_entity
    ON audit_events (entity_type, entity_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS audit_events_actor
    ON audit_events (actor_id, occurred_at DESC);

-- Follows an article from an old URL slug to the next one, to link old events to the article.
CREATE INDEX IF NOT EXISTS audit_events_slug_changes
    ON audit_events ((details->'slug'->>'from'), occurred_at) WHERE action = 'article.slug_changed';

COMMIT;
