-- Student workers: a third role, whose changes an editor or administrator approves before they are
-- published, the review requests that carry them, and who alone has saved a working draft. Same definitions as in db/schema.sql.
BEGIN;

-- The role checks gain 'student_worker'. Each is replaced only while it lacks it, so running this
-- again changes nothing.
DO $roles$
DECLARE
    target record;
BEGIN
    FOR target IN
        SELECT * FROM (VALUES
            ('admin_accounts', 'admin_accounts_role_check', 'role'),
            ('admin_sessions', 'admin_sessions_role_check', 'role'),
            ('audit_events', 'audit_events_actor_role_check', 'actor_role')
        ) AS checks(relation, name, column_name)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = target.relation::regclass AND conname = target.name
              AND pg_get_constraintdef(oid) LIKE '%student_worker%'
        ) THEN
            EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', target.relation, target.name);
            EXECUTE format(
                'ALTER TABLE %I ADD CONSTRAINT %I CHECK (%I IN (''admin'', ''editor'', ''student_worker''))',
                target.relation, target.name, target.column_name
            );
        END IF;
    END LOOP;
END;
$roles$;

CREATE TABLE IF NOT EXISTS article_review_requests (
    article_slug text PRIMARY KEY REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    submitted_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    submitted_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    returned_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    returned_at timestamptz,
    return_note text CHECK (char_length(return_note) BETWEEN 1 AND 500 AND btrim(return_note) <> ''),
    CONSTRAINT article_review_requests_return_fields CHECK ((returned_at IS NULL) = (return_note IS NULL))
);

-- Who started each working draft, while nobody else has saved it. Drafts that already exist are left
-- NULL, since who else saved them isn't known, so only editors and administrators can discard them.
ALTER TABLE article_working_drafts
    ADD COLUMN IF NOT EXISTS sole_editor_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL;

COMMIT;
