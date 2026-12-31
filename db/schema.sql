-- The complete database schema. A fresh database runs this file, then any files in db/migrations in
-- name order, then a seed (see db/Dockerfile). Schema changes made after this file go in
-- db/migrations, and into this file too, so fresh databases get them.
--
-- Every statement creates only what is missing, so running this again over a database that is up
-- to date changes nothing. It does not upgrade an older database: CREATE TABLE IF NOT EXISTS skips
-- a table that exists, even if it lacks newer columns. Use db/migrations for that.
BEGIN;

-- Admin accounts and sessions ----------------------------------------------------------------------

-- One row per Microsoft Entra user who has signed in to the admin area. role comes from the
-- account's Entra app role at its latest sign-in (lib/admin/roles.ts).
CREATE TABLE IF NOT EXISTS admin_accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL,
    object_id uuid NOT NULL,
    display_name text NOT NULL,
    email text,
    role text NOT NULL CHECK (role IN ('admin', 'editor', 'student_worker')),
    created_at timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, object_id)
);

-- Sessions are found by a hash of the cookie token, so the table never holds a usable token.
CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    account_id uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('admin', 'editor', 'student_worker')),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS admin_sessions_account_id
    ON admin_sessions (account_id);

CREATE INDEX IF NOT EXISTS admin_sessions_expires_at
    ON admin_sessions (expires_at);

-- Topics -------------------------------------------------------------------------------------------

-- A top-level topic has a NULL parent_slug, never an empty one, so the app only has to treat NULL
-- as top level.
CREATE TABLE IF NOT EXISTS topics (
    slug text PRIMARY KEY,
    title text NOT NULL,
    description text NOT NULL DEFAULT '',
    sort_order integer NOT NULL DEFAULT 0,
    parent_slug text,
    icon text NOT NULL DEFAULT 'book-open',
    CONSTRAINT topics_parent_slug_not_empty CHECK (parent_slug <> '')
);

CREATE INDEX IF NOT EXISTS topics_parent_order
    ON topics (parent_slug, sort_order, title);

-- Articles -----------------------------------------------------------------------------------------

-- An article's search keywords as one text for its search vector. array_to_string is only STABLE,
-- because some element types print differently with different settings, and a generated column
-- needs an IMMUTABLE expression. Text elements always print the same, so this wrapper is immutable.
CREATE OR REPLACE FUNCTION article_keywords_text(keywords text[]) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    RETURN array_to_string(keywords, ' ');

-- topic_slug is the primary topic; article_topics holds every topic an article is listed under.
-- body is the Tiptap document that pages and the editor show, and body_text its plain-text copy
-- for search. keywords are extra search terms editors add, which readers never see; search weighs
-- them like the title, since an editor adds one to say "this is the guide for that word".
CREATE TABLE IF NOT EXISTS articles (
    slug text PRIMARY KEY,
    title text NOT NULL,
    summary text NOT NULL DEFAULT '',
    topic_slug text NOT NULL,
    body jsonb NOT NULL,
    body_text text NOT NULL,
    published boolean NOT NULL DEFAULT false,
    updated timestamptz NOT NULL,
    search_document tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', title), 'A') ||
        setweight(to_tsvector('english', article_keywords_text(keywords)), 'A') ||
        setweight(to_tsvector('english', summary), 'B') ||
        setweight(to_tsvector('english', body_text), 'C')
    ) STORED,
    author_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    last_editor_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    published_at timestamptz,
    owner_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    review_due_on date,
    last_reviewed_at timestamptz,
    last_reviewer_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    -- Advanced by a trigger below whenever the review fields change, so a stale review form can't
    -- overwrite a newer one.
    review_version bigint NOT NULL DEFAULT 0,
    -- The trash: deleting an article sets deleted_at, who did it, and whether it was published, and
    -- unpublishes it. The app treats a trashed article as gone, restores it unpublished, and removes
    -- it for good 30 days later. A trashed article can never be published.
    deleted_at timestamptz,
    deleted_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    was_published boolean,
    CONSTRAINT articles_trash_fields CHECK (
        (deleted_at IS NULL AND deleted_by IS NULL AND was_published IS NULL)
        OR (deleted_at IS NOT NULL AND was_published IS NOT NULL)
    ),
    CONSTRAINT articles_trash_not_published CHECK (deleted_at IS NULL OR NOT published),
    keywords text[] NOT NULL DEFAULT '{}',
    -- Who the article is written for: a label readers see and can filter lists by, never access
    -- control. Working drafts and revisions keep their own copy.
    audience text NOT NULL DEFAULT 'everyone' CHECK (audience IN ('everyone', 'students', 'faculty_staff'))
);

CREATE INDEX IF NOT EXISTS article_search
    ON articles USING gin (search_document) WHERE published;

CREATE INDEX IF NOT EXISTS articles_published_updated
    ON articles (updated DESC) WHERE published;

-- The Trash page and the automatic purge read trashed articles by age.
CREATE INDEX IF NOT EXISTS articles_trash
    ON articles (deleted_at) WHERE deleted_at IS NOT NULL;

-- No index on topic_slug: topic pages load every published article and group them in code, and
-- the search Topic filter's lookup through article_topic_memberships scans articles, which is
-- cheap at this size. Add one if that filter shows up as slow.

-- Image cleanup and the public image route check every body that could still show an uploaded
-- image. The app's queries use this exact expression, so each check is an index probe.
CREATE INDEX IF NOT EXISTS articles_image_sources
    ON articles USING gin ((jsonb_path_query_array(body, '$.** ? (@.type == "image").attrs.src')) jsonb_path_ops);

-- Every topic an article is listed under, the primary one included.
CREATE TABLE IF NOT EXISTS article_topics (
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    topic_slug text NOT NULL,
    PRIMARY KEY (article_slug, topic_slug)
);

CREATE INDEX IF NOT EXISTS article_topics_by_topic ON article_topics (topic_slug, article_slug);

-- Previous slugs of published articles, which redirect to the current one. A slug is either an
-- article's or a redirect's, never both; the triggers below keep it that way.
CREATE TABLE IF NOT EXISTS article_slug_redirects (
    old_slug text PRIMARY KEY,
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS article_slug_redirects_by_article
    ON article_slug_redirects (article_slug);

-- Unpublished changes to an article, at most one set per article.
CREATE TABLE IF NOT EXISTS article_working_drafts (
    article_slug text PRIMARY KEY REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    slug text NOT NULL,
    title text NOT NULL,
    summary text NOT NULL,
    topic_slug text NOT NULL,
    topic_slugs text[] NOT NULL,
    body jsonb NOT NULL,
    body_text text NOT NULL,
    updated timestamptz NOT NULL,
    last_editor_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    -- Who started the working draft, while nobody else has saved it; NULL once someone else does.
    -- Student workers may discard only working drafts that are theirs alone, and a save by
    -- somebody else can't make a draft theirs.
    sole_editor_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    keywords text[] NOT NULL DEFAULT '{}',
    -- The related guides' current slugs, in order. The trigger below follows renames and deletions.
    related_slugs text[] NOT NULL DEFAULT '{}' CHECK (cardinality(related_slugs) <= 5),
    audience text NOT NULL DEFAULT 'everyone' CHECK (audience IN ('everyone', 'students', 'faculty_staff'))
);

CREATE INDEX IF NOT EXISTS article_working_drafts_image_sources
    ON article_working_drafts USING gin ((jsonb_path_query_array(body, '$.** ? (@.type == "image").attrs.src')) jsonb_path_ops);

-- The trigger that follows a renamed or deleted related guide finds the drafts that pick it here.
CREATE INDEX IF NOT EXISTS article_working_drafts_related
    ON article_working_drafts USING gin (related_slugs);

-- A student worker's request to publish an article's draft or working draft, at most one per
-- article. The reviewer sees the latest saved version. An editor or administrator publishes it,
-- which deletes the row, or returns it with a note, which stays until the student worker submits
-- again, withdraws, or the working draft is discarded. Workflow state, so content export leaves it
-- out.
CREATE TABLE IF NOT EXISTS article_review_requests (
    article_slug text PRIMARY KEY REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    submitted_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    submitted_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    returned_by uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    returned_at timestamptz,
    return_note text CHECK (char_length(return_note) BETWEEN 1 AND 500 AND btrim(return_note) <> ''),
    CONSTRAINT article_review_requests_return_fields CHECK ((returned_at IS NULL) = (return_note IS NULL))
);

-- Article history: each draft save, publish and restore.
CREATE TABLE IF NOT EXISTS article_revisions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    slug text NOT NULL,
    title text NOT NULL,
    summary text NOT NULL,
    topic_slug text NOT NULL,
    topic_slugs text[] NOT NULL,
    body jsonb NOT NULL,
    body_text text NOT NULL,
    published boolean NOT NULL,
    kind text NOT NULL CHECK (kind IN ('baseline', 'draft', 'published', 'restored')),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    editor_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    -- Rapid draft saves by one editor update the latest mergeable revision instead of adding rows.
    -- Only draft saves set it, so publishes, restores and imported history are never merged into.
    mergeable boolean NOT NULL DEFAULT false,
    -- When a merged revision got its first save, so merging stops after a bounded span.
    merged_since timestamptz,
    keywords text[] NOT NULL DEFAULT '{}',
    related_slugs text[] NOT NULL DEFAULT '{}' CHECK (cardinality(related_slugs) <= 5),
    audience text NOT NULL DEFAULT 'everyone' CHECK (audience IN ('everyone', 'students', 'faculty_staff'))
);

CREATE INDEX IF NOT EXISTS article_revisions_history
    ON article_revisions (article_slug, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS article_revisions_image_sources
    ON article_revisions USING gin ((jsonb_path_query_array(body, '$.** ? (@.type == "image").attrs.src')) jsonb_path_ops);

CREATE INDEX IF NOT EXISTS article_revisions_related
    ON article_revisions USING gin (related_slugs);

-- The related guides an article lists after its body, up to five, in order. These are the live
-- article's picks: a working draft and each revision keep theirs in related_slugs, and publishing
-- copies the draft's here. Only published targets are shown to readers, so a pick of a draft or a
-- trashed article stays until it is removed but isn't listed.
CREATE TABLE IF NOT EXISTS article_related_guides (
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    related_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 5),
    PRIMARY KEY (article_slug, related_slug),
    UNIQUE (article_slug, position),
    CONSTRAINT article_related_guides_not_self CHECK (article_slug <> related_slug)
);

CREATE INDEX IF NOT EXISTS article_related_guides_by_related
    ON article_related_guides (related_slug);

-- Uploaded images, served from /api/article-images/<id>. Cleanup removes old ones no body uses.
-- The bytes are files in the image store (lib/article-image-store.ts), named by id; this row holds
-- what is known about them and is what saves and cleanup lock. content holds the bytes only for an
-- image uploaded before 0.7.0 that the app has not moved to the store yet, which it does at startup.
CREATE TABLE IF NOT EXISTS article_images (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    content_type text NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp')),
    content bytea CHECK (octet_length(content) BETWEEN 1 AND 5242880),
    created_at timestamptz NOT NULL DEFAULT now(),
    -- Size and SHA-256 of the stored bytes. Import compares the checksum to spot a conflicting image.
    byte_size integer CHECK (byte_size BETWEEN 1 AND 5242880),
    sha256 bytea CHECK (octet_length(sha256) = 32),
    -- Shown size in pixels. Unknown for some images uploaded before 0.7.0.
    width integer CHECK (width > 0),
    height integer CHECK (height > 0),
    CONSTRAINT article_images_bytes_known CHECK (content IS NOT NULL OR (byte_size IS NOT NULL AND sha256 IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS article_images_created
    ON article_images (created_at);

-- Search insights ----------------------------------------------------------------------------------

-- Searches that found nothing, counted per day.
CREATE TABLE IF NOT EXISTS search_no_result_daily (
    query_date date NOT NULL,
    query text NOT NULL CHECK (char_length(query) BETWEEN 2 AND 64),
    hits integer NOT NULL DEFAULT 1 CHECK (hits BETWEEN 1 AND 1000000),
    PRIMARY KEY (query_date, query)
);

-- Today's search-miss labels per client, so each client counts once per label and can add only a
-- few labels a day. Client hashes use a key held only in app memory and are kept for one day.
CREATE TABLE IF NOT EXISTS search_no_result_clients (
    query_date date NOT NULL,
    client_hash bytea NOT NULL CHECK (octet_length(client_hash) = 32),
    query text NOT NULL CHECK (char_length(query) BETWEEN 2 AND 64),
    PRIMARY KEY (query_date, client_hash, query)
);

-- Groups of words search treats as the same, such as "wifi" and "wireless". A search with few
-- results that contains a term of a group also searches for the group's other terms. Terms are
-- stored as the app normalizes them (lib/search-synonyms.ts). Administrators manage them on the
-- Search synonyms page. The groups the app used to have built in are added only when the table is
-- created, so a group an administrator deletes doesn't come back when this file runs again.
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

-- Article feedback ---------------------------------------------------------------------------------

-- "Was this article helpful?" answers, counted per article per day. A "No" can carry one fixed
-- reason; there is no free text. Nothing identifies who answered: distinct_clients counts the
-- client addresses that answered that day, which the app tells apart in memory only. Rows older
-- than 400 days are deleted by the app.
CREATE TABLE IF NOT EXISTS article_feedback_daily (
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    day date NOT NULL,
    helpful integer NOT NULL DEFAULT 0 CHECK (helpful >= 0),
    not_helpful integer NOT NULL DEFAULT 0 CHECK (not_helpful >= 0),
    outdated integer NOT NULL DEFAULT 0 CHECK (outdated >= 0),
    steps_failed integer NOT NULL DEFAULT 0 CHECK (steps_failed >= 0),
    hard_to_follow integer NOT NULL DEFAULT 0 CHECK (hard_to_follow >= 0),
    not_what_i_needed integer NOT NULL DEFAULT 0 CHECK (not_what_i_needed >= 0),
    distinct_clients integer NOT NULL DEFAULT 0 CHECK (distinct_clients >= 0),
    PRIMARY KEY (article_slug, day),
    CONSTRAINT article_feedback_daily_reasons_within_not_helpful
        CHECK (outdated + steps_failed + hard_to_follow + not_what_i_needed <= not_helpful),
    CONSTRAINT article_feedback_daily_clients_within_answers
        CHECK (distinct_clients <= helpful + not_helpful)
);

CREATE INDEX IF NOT EXISTS article_feedback_daily_day
    ON article_feedback_daily (day);

-- Article views -----------------------------------------------------------------------------------

-- Views of published article pages, counted per article per Connecticut day. Only the count is
-- stored: no address, cookie, browser, account or time of day. The app caps what one client
-- address can add in memory only, skips signed-in administrators and likely bots, and deletes rows
-- older than 400 days.
CREATE TABLE IF NOT EXISTS article_view_daily (
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    day date NOT NULL,
    views integer NOT NULL DEFAULT 0 CHECK (views >= 0),
    PRIMARY KEY (article_slug, day)
);

CREATE INDEX IF NOT EXISTS article_view_daily_day
    ON article_view_daily (day);

-- Service alerts ---------------------------------------------------------------------------------

-- Service alerts shown in a banner on every page between starts_at and ends_at, such as a planned
-- outage. Only administrators post them. The message is plain text, and the optional link must be
-- an https:// address.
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

-- Getting started ------------------------------------------------------------------------------

-- The groups on the public Getting started page (/getting-started), in position order. A group is
-- either a link to a page on another site (external_url, https:// only) or a page on this site at
-- /getting-started/<slug> with an intro and the guides in getting_started_items. Only published
-- groups are shown. Editors and administrators manage them on Admin -> Getting started. The
-- Students link, to the student getting started page the University already has, is added only
-- when the table is created, so a group an administrator deletes doesn't come back when this file
-- runs again.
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

-- The guides a group's page lists, up to 30, in order. Only published guides are shown, so a guide
-- that is unpublished or in the trash stays listed here but drops off the page until it is
-- published again. A renamed guide stays listed and one deleted permanently is removed.
CREATE TABLE IF NOT EXISTS getting_started_items (
    group_id bigint NOT NULL REFERENCES getting_started_groups(id) ON DELETE CASCADE,
    article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 30),
    PRIMARY KEY (group_id, article_slug),
    UNIQUE (group_id, position)
);

CREATE INDEX IF NOT EXISTS getting_started_items_by_article
    ON getting_started_items (article_slug);

-- Audit log ----------------------------------------------------------------------------------------

-- Who changed what in the admin area, for the administrators' Activity page. Each row is written in
-- the same transaction as the change it records. actor_name and actor_role are copied at the time,
-- so history survives a removed account; both are NULL for changes the app makes itself. Details
-- hold field names and short old and new values, never article bodies, email addresses or tokens.
-- Repeated draft saves by one person update one row (repeat_count, last_occurred_at). The action
-- names are listed in lib/audit-events.ts; the check only fixes their form. The app deletes rows
-- older than 730 days.
CREATE TABLE IF NOT EXISTS audit_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    actor_id uuid REFERENCES admin_accounts(id) ON DELETE SET NULL,
    actor_name text,
    actor_role text CHECK (actor_role IN ('admin', 'editor', 'student_worker')),
    action text NOT NULL CHECK (action ~ '^[a-z_]+\.[a-z_]+$' AND char_length(action) <= 64),
    entity_type text NOT NULL
        CHECK (entity_type IN ('article', 'topic', 'alert', 'account', 'content', 'image', 'system', 'synonym', 'getting_started')),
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

-- Article slugs ------------------------------------------------------------------------------------

-- Writers which lock topic or article rows take this after topic locks and
-- before article row locks. Triggers also cover ordinary SQL imports.
CREATE OR REPLACE FUNCTION lock_article_slug_namespace()
RETURNS void
LANGUAGE sql
AS $lock$
    SELECT pg_advisory_xact_lock(hashtextextended('unewhaven-kb:article-slugs', 0));
$lock$;

-- An article can't take a slug a redirect uses, except its own former slug, whose redirect goes.
CREATE OR REPLACE FUNCTION guard_article_canonical_slug()
RETURNS trigger
LANGUAGE plpgsql
AS $guard$
DECLARE
    alias_owner text;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.slug = OLD.slug THEN
            RETURN NEW;
        END IF;
    END IF;

    PERFORM lock_article_slug_namespace();
    SELECT article_slug INTO alias_owner FROM article_slug_redirects WHERE old_slug = NEW.slug;

    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF alias_owner = OLD.slug THEN
            DELETE FROM article_slug_redirects WHERE old_slug = NEW.slug;
            RETURN NEW;
        END IF;
    END IF;

    RAISE unique_violation USING
        MESSAGE = 'An article redirect already uses this slug.',
        TABLE = 'article_slug_redirects',
        CONSTRAINT = 'article_slug_redirects_pkey';
END;
$guard$;

-- A redirect can't take a slug an article uses.
CREATE OR REPLACE FUNCTION guard_article_alias_slug()
RETURNS trigger
LANGUAGE plpgsql
AS $guard$
BEGIN
    PERFORM lock_article_slug_namespace();

    IF EXISTS (SELECT 1 FROM articles WHERE slug = NEW.old_slug) THEN
        RAISE unique_violation USING
            MESSAGE = 'An article already uses this slug.',
            TABLE = 'article_slug_redirects',
            CONSTRAINT = 'article_slug_redirects_pkey';
    END IF;

    RETURN NEW;
END;
$guard$;

-- A renamed article keeps a redirect from its old slug if that slug was ever public.
CREATE OR REPLACE FUNCTION record_article_slug_redirect()
RETURNS trigger
LANGUAGE plpgsql
AS $redirect$
BEGIN
    IF OLD.published OR EXISTS (
        SELECT 1 FROM article_revisions
        WHERE article_slug IN (OLD.slug, NEW.slug) AND slug = OLD.slug AND published
    ) THEN
        INSERT INTO article_slug_redirects (old_slug, article_slug) VALUES (OLD.slug, NEW.slug);
    END IF;
    RETURN NEW;
END;
$redirect$;

CREATE OR REPLACE TRIGGER guard_article_canonical_slug
    BEFORE INSERT OR UPDATE OF slug ON articles
    FOR EACH ROW EXECUTE FUNCTION guard_article_canonical_slug();

CREATE OR REPLACE TRIGGER guard_article_alias_slug
    BEFORE INSERT OR UPDATE OF old_slug, article_slug ON article_slug_redirects
    FOR EACH ROW EXECUTE FUNCTION guard_article_alias_slug();

CREATE OR REPLACE TRIGGER record_article_slug_redirect
    AFTER UPDATE OF slug ON articles
    FOR EACH ROW WHEN (OLD.slug IS DISTINCT FROM NEW.slug)
    EXECUTE FUNCTION record_article_slug_redirect();

-- Article reviews ----------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION advance_article_review_version()
RETURNS trigger
LANGUAGE plpgsql
AS $review$
BEGIN
    NEW.review_version := OLD.review_version + 1;
    RETURN NEW;
END;
$review$;

CREATE OR REPLACE TRIGGER advance_article_review_version
    BEFORE UPDATE OF owner_id, review_due_on, last_reviewed_at, last_reviewer_id ON articles
    FOR EACH ROW WHEN (
        (OLD.owner_id, OLD.review_due_on, OLD.last_reviewed_at, OLD.last_reviewer_id)
        IS DISTINCT FROM
        (NEW.owner_id, NEW.review_due_on, NEW.last_reviewed_at, NEW.last_reviewer_id)
    )
    EXECUTE FUNCTION advance_article_review_version();

-- Related guides ---------------------------------------------------------------------------------

-- Working drafts and revisions name their related guides by slug. When a picked article is renamed
-- they follow it, and when it is deleted for good it is taken out, so a slug left behind can never
-- come to mean a different article. article_related_guides follows through its foreign keys.
CREATE OR REPLACE FUNCTION follow_related_guide_slug()
RETURNS trigger
LANGUAGE plpgsql
AS $related$
BEGIN
    IF TG_OP = 'DELETE' THEN
        UPDATE article_working_drafts SET related_slugs = array_remove(related_slugs, OLD.slug)
        WHERE related_slugs @> ARRAY[OLD.slug];
        UPDATE article_revisions SET related_slugs = array_remove(related_slugs, OLD.slug)
        WHERE related_slugs @> ARRAY[OLD.slug];
        RETURN OLD;
    END IF;

    UPDATE article_working_drafts SET related_slugs = array_replace(related_slugs, OLD.slug, NEW.slug)
    WHERE related_slugs @> ARRAY[OLD.slug];
    UPDATE article_revisions SET related_slugs = array_replace(related_slugs, OLD.slug, NEW.slug)
    WHERE related_slugs @> ARRAY[OLD.slug];
    RETURN NEW;
END;
$related$;

CREATE OR REPLACE TRIGGER follow_renamed_related_guide
    AFTER UPDATE OF slug ON articles
    FOR EACH ROW WHEN (OLD.slug IS DISTINCT FROM NEW.slug)
    EXECUTE FUNCTION follow_related_guide_slug();

CREATE OR REPLACE TRIGGER follow_deleted_related_guide
    AFTER DELETE ON articles
    FOR EACH ROW EXECUTE FUNCTION follow_related_guide_slug();

-- Topic memberships ------------------------------------------------------------------------------

-- Every topic an article is listed under. Replacing the view locks it until COMMIT, so it comes
-- last. Keeping articles.topic_slug in it keeps the primary assignment visible if an SQL import
-- supplies only the article row.
CREATE OR REPLACE VIEW article_topic_memberships AS
SELECT slug AS article_slug, topic_slug FROM articles
UNION
SELECT article_slug, topic_slug FROM article_topics;

COMMIT;
