BEGIN;

-- Seed only an empty knowledge base, so re-running setup never brings back renamed or deleted
-- sample content. This uses only db/schema.sql objects and works before or after the migrations.
WITH empty AS (
    SELECT WHERE NOT EXISTS (SELECT 1 FROM topics) AND NOT EXISTS (SELECT 1 FROM articles)
),
sample_topic AS (
    INSERT INTO topics (slug, title, description, sort_order)
    SELECT 'cloud-dev-it', 'Development IT', 'Sample knowledge base topic', 1
    FROM empty
    ON CONFLICT (slug) DO NOTHING
    RETURNING slug
)
INSERT INTO articles (slug, title, summary, topic_slug, body, body_text, published, updated)
SELECT
    'cloud-dev-reset-password',
    'Reset your development password',
    'Sample password reset article',
    sample_topic.slug,
    '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Use the development account portal to reset your password."}]}]}'::jsonb,
    'Use the development account portal to reset your password.',
    true,
    '2025-01-01T00:00:00Z'::timestamptz
FROM sample_topic
ON CONFLICT (slug) DO NOTHING;

COMMIT;
