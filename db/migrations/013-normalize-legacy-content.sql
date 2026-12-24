BEGIN;

-- Some articles, drafts and revisions loaded from older data keep their text only in body_text,
-- with a body the article page, editor or export can't show, so those fell back to body_text.
-- Give them the body the fallback built: one paragraph per non-blank line, trimmed. body_text and
-- timestamps stay as they are (no trigger fires on a body-only update), and rows already in shape
-- aren't touched, so running this again changes nothing. The helpers are dropped at the end.

-- The characters JavaScript's String.prototype.trim removes.
CREATE OR REPLACE FUNCTION pg_temp.kb_space()
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $space$
    SELECT E'\t\n\x0b\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';
$space$;

-- Whether a URL host is fine as far as IPv4 goes: the URL parser reads a host whose last label
-- is a number as an IPv4 address, and rejects the URL if that address isn't valid.
CREATE OR REPLACE FUNCTION pg_temp.kb_ipv4(host text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $ipv4$
    SELECT parts[cardinality(parts)] !~* E'^([0-9]+|0x[0-9a-f]*)$' OR (
        cardinality(parts) <= 4 AND NOT EXISTS (
            SELECT 1
            FROM unnest(parts) WITH ORDINALITY AS labels(part, n)
            CROSS JOIN LATERAL (
                SELECT CASE WHEN part ~* E'^0x' THEN 16 WHEN part ~ E'^0.' THEN 8 ELSE 10 END AS base,
                       CASE WHEN part ~* E'^0x' THEN substr(part, 3) WHEN part ~ E'^0.' THEN substr(part, 2) ELSE part END AS digits
            ) number
            WHERE part = ''
               OR digits !~* CASE base WHEN 16 THEN E'^[0-9a-f]*$' WHEN 8 THEN E'^[0-7]*$' ELSE E'^[0-9]+$' END
               OR COALESCE((
                      SELECT sum((strpos('0123456789abcdef', lower(substr(digits, i, 1))) - 1)
                                 * base::numeric ^ (char_length(digits) - i))
                      FROM generate_series(1, char_length(digits)) AS i
                  ), 0) >= CASE WHEN n < cardinality(parts) THEN 256 ELSE 256::numeric ^ (5 - cardinality(parts)) END
        )
    )
    FROM (SELECT string_to_array(CASE WHEN host ~ E'.\\.$' THEN left(host, -1) ELSE host END, '.') AS parts) split;
$ipv4$;

-- Approximates validArticleImageSrc in lib/article-media.ts: an uploaded image path, or an https
-- URL with a host and no user name or password.
CREATE OR REPLACE FUNCTION pg_temp.kb_image_src(src jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $image$
    SELECT CASE
        WHEN jsonb_typeof(src) IS DISTINCT FROM 'string' THEN false
        WHEN char_length(value) + char_length(value) - char_length(regexp_replace(value, E'[\\U00010000-\\U0010ffff]', '', 'g')) > 2048
            OR translate(value, pg_temp.kb_space(), '') <> value
            OR value ~ E'[\\x01-\\x1f\\x7f\\\\]' THEN false
        WHEN left(value, 1) = '/' THEN value ~ E'^/api/article-images/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
        WHEN value !~* E'^https://' THEN false
        ELSE (
            SELECT (userinfo IS NULL OR userinfo IN ('', ':'))
                AND host_port ~ E'^(([^#%/:<>?@\\[\\]^|]|%[0-9A-Fa-f]{2})+|\\[[0-9A-Fa-f:.]+\\])(:[0-9]*)?$'
                AND host_port !~* E'%([01][0-9a-f]|2[035f]|3[acef]|40|5[b-e]|7c|7f)'
                AND COALESCE(NULLIF(ltrim(substring(host_port FROM E':([0-9]*)$'), '0'), '')::numeric, 0) <= 65535
                AND (left(host_port, 1) = '[' OR pg_temp.kb_ipv4(substring(host_port FROM E'^[^:]*')))
            FROM (
                SELECT substring(authority FROM E'^(.*)@') AS userinfo,
                       substring(authority FROM E'([^@]*)$') AS host_port
                FROM (SELECT substring(ltrim(substr(value, 9), '/') FROM E'^[^/?#]*') AS authority) a
            ) parts
        )
    END
    FROM (SELECT src #>> '{}' AS value) v;
$image$;

-- Whether the article page found anything to show in a body: non-blank text, a valid image, or a
-- non-empty tab group, accordion or alert, reached through node types it renders.
CREATE OR REPLACE FUNCTION pg_temp.kb_renders_content(body jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $renders$
    WITH RECURSIVE known(types) AS (
        SELECT ARRAY[
            'doc', 'text', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'codeBlock',
            'blockquote', 'hardBreak', 'horizontalRule', 'image', 'articleTabs', 'articleTab',
            'articleAccordion', 'articleAccordionItem', 'articleAlert'
        ]
    ), nodes(node) AS (
        SELECT body FROM known
        WHERE jsonb_typeof(body -> 'type') = 'string' AND body ->> 'type' = ANY(known.types)
        UNION ALL
        SELECT child FROM nodes
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(node -> 'content') = 'array' THEN node -> 'content' ELSE '[]'::jsonb END
        ) AS children(child)
        CROSS JOIN known
        WHERE jsonb_typeof(child -> 'type') = 'string' AND child ->> 'type' = ANY(known.types)
    )
    SELECT EXISTS (
        SELECT 1 FROM nodes
        WHERE (node ->> 'type' = 'text' AND jsonb_typeof(node -> 'text') = 'string'
               AND btrim(node ->> 'text', pg_temp.kb_space()) <> '')
           OR (node ->> 'type' = 'image' AND pg_temp.kb_image_src(node -> 'attrs' -> 'src'))
           OR (node ->> 'type' IN ('articleTabs', 'articleAccordion', 'articleAlert') AND (
                   (jsonb_typeof(node -> 'content') = 'array' AND node -> 'content' <> '[]'::jsonb)
                   OR (jsonb_typeof(node -> 'content') = 'string' AND node ->> 'content' <> '')))
    );
$renders$;

-- Whether the page, editor or export showed body_text instead of the body: the page did when it
-- found nothing to show, and the editor and export when the body isn't a document (the editor also
-- for a document without content, which the page never shows either). With blank text, only a body
-- that isn't a document and shows nothing is replaced, by the empty document the export wrote.
CREATE OR REPLACE FUNCTION pg_temp.kb_text_only(body jsonb, body_text text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $text_only$
    SELECT CASE
        WHEN btrim(body_text, pg_temp.kb_space()) <> '' THEN
            NOT pg_temp.kb_renders_content(body) OR body -> 'type' IS DISTINCT FROM '"doc"'::jsonb
        ELSE
            body -> 'type' IS DISTINCT FROM '"doc"'::jsonb AND NOT pg_temp.kb_renders_content(body)
    END;
$text_only$;

-- paragraphsFromText in lib/admin/content-transfer-format.ts.
CREATE OR REPLACE FUNCTION pg_temp.kb_paragraphs(body_text text)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $paragraphs$
    SELECT jsonb_build_object('type', 'doc', 'content', COALESCE(
        jsonb_agg(
            jsonb_build_object('type', 'paragraph', 'content',
                jsonb_build_array(jsonb_build_object('type', 'text', 'text', line)))
            ORDER BY line_number
        ),
        '[{"type": "paragraph"}]'::jsonb
    ))
    FROM (
        SELECT btrim(raw, pg_temp.kb_space()) AS line, line_number
        FROM regexp_split_to_table(body_text, E'\r?\n') WITH ORDINALITY AS lines(raw, line_number)
    ) trimmed
    WHERE line <> '';
$paragraphs$;

UPDATE articles SET body = pg_temp.kb_paragraphs(body_text)
WHERE pg_temp.kb_text_only(body, body_text);

UPDATE article_working_drafts SET body = pg_temp.kb_paragraphs(body_text)
WHERE pg_temp.kb_text_only(body, body_text);

UPDATE article_revisions SET body = pg_temp.kb_paragraphs(body_text)
WHERE pg_temp.kb_text_only(body, body_text);

DROP FUNCTION pg_temp.kb_paragraphs(text);
DROP FUNCTION pg_temp.kb_text_only(jsonb, text);
DROP FUNCTION pg_temp.kb_renders_content(jsonb);
DROP FUNCTION pg_temp.kb_image_src(jsonb);
DROP FUNCTION pg_temp.kb_ipv4(text);
DROP FUNCTION pg_temp.kb_space();

-- Some topics loaded from older data mark a top-level topic with an empty parent instead of NULL.
-- Convert them, and keep new ones out, so the app only has to treat NULL as top level. This runs last:
-- adding the constraint locks topics, which every page reads, until the transaction commits.
UPDATE topics SET parent_slug = NULL WHERE parent_slug = '';

DO $constraint$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'topics'::regclass AND conname = 'topics_parent_slug_not_empty'
    ) THEN
        ALTER TABLE topics ADD CONSTRAINT topics_parent_slug_not_empty CHECK (parent_slug <> '');
    END IF;
END
$constraint$;

COMMIT;
