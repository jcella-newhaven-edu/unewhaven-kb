-- Service alert banners. Same definition as in db/schema.sql.
BEGIN;

CREATE TABLE IF NOT EXISTS site_alerts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    severity text NOT NULL CHECK (severity IN ('info', 'warning', 'outage')),
    message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 300 AND btrim(message) <> ''),
    link_url text CHECK (link_url LIKE 'https://_%' AND char_length(link_url) <= 2000),
    link_text text CHECK (char_length(link_text) BETWEEN 1 AND 80),
    starts_at timestamptz NOT NULL DEFAULT now(),
    ends_at timestamptz NOT NULL,
    created_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    updated_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT site_alerts_ends_after_start CHECK (ends_at > starts_at),
    CONSTRAINT site_alerts_link_text_needs_url CHECK (link_text IS NULL OR link_url IS NOT NULL)
);

-- The banner reads alerts that haven't ended yet.
CREATE INDEX IF NOT EXISTS site_alerts_ends_at
    ON site_alerts (ends_at);

COMMIT;
