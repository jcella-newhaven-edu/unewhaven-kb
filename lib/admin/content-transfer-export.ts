import "server-only";
import { createHash } from "node:crypto";
import type { PoolClient, QueryResultRow } from "pg";
import { articleImageStore } from "@/lib/article-image-store";
import { articleImageIds } from "@/lib/article-media-server";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";
import { auditActorById, recordAudit } from "./audit";
import { defaultTopicIcon, isTopicIcon } from "@/lib/topic-icons";
import { synonymGroupKey, validTransferSlug } from "./content-transfer-format";
import {
  transferFormat,
  transferMaxBytes,
  transferMaxMiB,
  transferMaxRecords,
  transferVersion,
  type ContentTransfer,
  type ExportScope,
  type TransferArticle,
  type TransferGettingStartedGroup,
  type TransferImage,
  type TransferRedirect,
  type TransferSynonymGroup,
  type TransferTopic,
} from "./content-transfer-types";

type StoredImage = { id: string; contentType: string; content: Buffer | null; sha256: Buffer | null };
type ExportFailure = { error: string };

const limitError = {
  error: `An export can include up to ${transferMaxRecords.toLocaleString("en-US")} records per section and ${transferMaxMiB} MiB. Choose a smaller export scope.`,
};

// Leave room for the outer object and delimiters when budgeting the wire format.
const bundleOverhead = 256;

const topicFields = `t.slug, t.title, t.description, t.sort_order AS "sortOrder",
  t.parent_slug AS "parentSlug", t.icon`;
// Related guides include picks in the trash, which the editor and imports keep too, so importing
// an export into the site it came from finds every article unchanged and keeps those picks. On
// another site a pick that names no article there is left out on import.
const articleFields = `a.slug, a.title, a.summary, a.topic_slug AS "topicSlug",
  ARRAY(SELECT m.topic_slug FROM article_topics m
    WHERE m.article_slug = a.slug AND m.topic_slug <> a.topic_slug ORDER BY m.topic_slug) AS "additionalTopicSlugs",
  a.published, a.body, a.keywords, a.audience,
  ARRAY(SELECT g.related_slug FROM article_related_guides g
    WHERE g.article_slug = a.slug ORDER BY g.position) AS "relatedSlugs"`;
// Groups in the order the Getting started page lists them. A page's guides leave out any in the
// trash, which the export leaves out too, so every guide the file names is an article in it. A
// link has no guides.
const gettingStartedFields = `g.slug, g.title, g.intro, g.external_url AS "externalUrl", g.published,
  CASE WHEN g.external_url IS NULL THEN ARRAY(
    SELECT i.article_slug FROM getting_started_items i JOIN articles a ON a.slug = i.article_slug AND a.deleted_at IS NULL
    WHERE i.group_id = g.id ORDER BY i.position
  ) ELSE '{}'::text[] END AS "guideSlugs"`;

async function readBoundedRows<Row extends QueryResultRow>(
  client: PoolClient,
  select: string,
  values: unknown[],
  budget: number,
): Promise<{ rows: Row[]; bytes: number } | ExportFailure> {
  const limited = `${select} LIMIT ${transferMaxRecords + 1}`;
  const { rows: [stats] } = await client.query<{ count: number; bytes: string }>(
    `SELECT count(*)::integer AS count,
            COALESCE(sum(octet_length(row_to_json(limited)::text)::bigint + 1), 0)::text AS bytes
     FROM (${limited}) limited`,
    values,
  );
  const bytes = Number(stats.bytes);
  if (stats.count > transferMaxRecords || bytes > budget) return limitError;

  const { rows } = await client.query<Row>(limited, values);
  return { rows, bytes };
}

// Names the articles to fix, so one broken image doesn't leave the whole export unexplained.
function missingImages(articles: TransferArticle[], found: Set<string>): ExportFailure {
  const slugs = articles
    .filter(({ body }) => articleImageIds(body).some((id) => !found.has(id)))
    .map(({ slug }) => `“${slug}”`);
  const shown = slugs.length > 5 ? `${slugs.slice(0, 5).join(", ")} and ${slugs.length - 5} more` : slugs.join(", ");
  const subject = slugs.length === 1 ? `Article ${shown} references` : `Articles ${shown} reference`;
  return { error: `${subject} an uploaded image that could not be found. Remove the image or upload it again, then export again.` };
}

async function readImages(
  client: PoolClient,
  articles: TransferArticle[],
  budget: number,
): Promise<TransferImage[] | ExportFailure> {
  const ids = [...new Set(articles.flatMap(({ body }) => articleImageIds(body)))];
  if (ids.length > transferMaxRecords) return limitError;
  if (!ids.length) return [];

  // Bound the base64 output before reading the image bytes.
  const { rows: [stats] } = await client.query<{ found: string[] | null; bytes: string }>(
    `SELECT array_agg(id::text) AS found,
            COALESCE(sum(4 * ((COALESCE(byte_size, octet_length(content))::bigint + 2) / 3) + 100), 0)::text AS bytes
     FROM article_images WHERE id = ANY($1::uuid[])`,
    [ids],
  );
  const found = new Set(stats.found ?? []);
  if (found.size !== ids.length) return missingImages(articles, found);
  if (Number(stats.bytes) > budget) return limitError;

  // Bytes still in the database (images uploaded before 0.7.0 and not moved yet) come with the row;
  // the rest are read from the image store and checked against the recorded checksum.
  const { rows } = await client.query<StoredImage>(
    `SELECT id::text, content_type AS "contentType", content, sha256
     FROM article_images WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [ids],
  );
  const store = articleImageStore();
  const images: TransferImage[] = [];
  for (const { id, contentType, content, sha256 } of rows) {
    const bytes = content ?? await store.read(id);
    if (!bytes) {
      log("error", "An article image's file is missing from the image store.", { id });
      found.delete(id);
    } else if (!content && (!sha256 || !createHash("sha256").update(bytes).digest().equals(sha256))) {
      log("error", "An article image's file doesn't match its checksum.", { id });
      found.delete(id);
    } else {
      images.push({ id, contentType, data: bytes.toString("base64") });
    }
  }
  if (found.size !== ids.length) return missingImages(articles, found);
  return images;
}

/**
 * Builds an export and records who exported what in the audit log. The export reads one consistent
 * snapshot; the event is written after it, and the export isn't returned if the event can't be.
 */
export async function exportContentTransfer(
  scope: ExportScope,
  topic: string | undefined,
  actorId: string,
): Promise<{ json: string } | ExportFailure> {
  const result = await readExport(scope, topic);
  if ("error" in result) return result;
  await withTransaction(async (client) => {
    await recordAudit(client, await auditActorById(client, actorId), {
      action: "content.exported",
      details: { scope, topic: scope === "topic" ? topic : null, ...result.counts },
    });
  });
  return { json: result.json };
}

async function readExport(
  scope: ExportScope,
  topic?: string,
): Promise<{ json: string; counts: Record<string, number> } | ExportFailure> {
  return withTransaction(async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    // Large exports can take longer than the pool's 30-second statement limit.
    await client.query("SET LOCAL statement_timeout = '5min'");

    let topicSlugs: string[] = [];
    if (scope === "topic") {
      if (!topic) return { error: "Choose a topic to export." };
      const { rows } = await client.query<{ slug: string }>(
        "SELECT slug FROM topics WHERE slug = $1 OR parent_slug = $1 ORDER BY slug LIMIT $2",
        [topic, transferMaxRecords + 1],
      );
      if (rows.length > transferMaxRecords) return limitError;
      if (!rows.some(({ slug }) => slug === topic)) return { error: "Choose an existing topic to export." };
      topicSlugs = rows.map(({ slug }) => slug);
    }

    let budget = transferMaxBytes - bundleOverhead;
    let articles: TransferArticle[] = [];
    if (scope !== "topics") {
      // Articles in the trash are left out: they are deleted as far as the knowledge base is concerned.
      const selection = scope === "topic"
        ? `WHERE a.deleted_at IS NULL AND EXISTS (SELECT 1 FROM article_topic_memberships m
             WHERE m.article_slug = a.slug AND m.topic_slug = ANY($1::text[]))`
        : "WHERE a.deleted_at IS NULL";
      const results = await readBoundedRows<TransferArticle>(
        client,
        `SELECT ${articleFields} FROM articles a ${selection} ORDER BY a.slug`,
        scope === "topic" ? [topicSlugs] : [],
        budget,
      );
      if ("error" in results) return results;
      // Trashed guides are left out above, as trashed articles are. A slug import couldn't route
      // is left out too: import refuses such an article, so the pick could never be restored.
      articles = results.rows.map((article) => ({
        ...article,
        relatedSlugs: (article.relatedSlugs ?? []).filter((related) => validTransferSlug(related)),
      }));
      budget -= results.bytes;
    }

    // Old URLs of the exported articles, so a renamed article isn't imported as a new one.
    let redirects: TransferRedirect[] = [];
    if (articles.length) {
      const redirectRows = await readBoundedRows<TransferRedirect>(
        client,
        `SELECT r.old_slug AS "oldSlug", r.article_slug AS "articleSlug" FROM article_slug_redirects r
         WHERE r.article_slug = ANY($1::text[]) ORDER BY r.old_slug`,
        [articles.map(({ slug }) => slug)],
        budget,
      );
      if ("error" in redirectRows) return redirectRows;
      // Import refuses slugs it can't route, so leave those old URLs out rather than fail the file.
      redirects = redirectRows.rows.filter(({ oldSlug }) => validTransferSlug(oldSlug));
      budget -= redirectRows.bytes;
    }

    // Search synonyms and the Getting started page belong to the whole site, so only an export of
    // all content has them.
    let site: { synonymGroups: TransferSynonymGroup[]; gettingStartedGroups: TransferGettingStartedGroup[] } | null = null;
    if (scope === "all") {
      const synonymRows = await readBoundedRows<TransferSynonymGroup>(
        client,
        "SELECT g.terms FROM search_synonym_groups g ORDER BY g.id",
        [],
        budget,
      );
      if ("error" in synonymRows) return synonymRows;
      budget -= synonymRows.bytes;
      const groupRows = await readBoundedRows<TransferGettingStartedGroup>(
        client,
        `SELECT ${gettingStartedFields} FROM getting_started_groups g ORDER BY g.position, g.id`,
        [],
        budget,
      );
      if ("error" in groupRows) return groupRows;
      budget -= groupRows.bytes;
      // The Search synonyms form allows a second group with the same terms, which adds nothing to
      // search, but a file can't repeat one, so the export lists it once.
      const synonymKeys = new Set<string>();
      site = {
        synonymGroups: synonymRows.rows.filter(({ terms }) => {
          const key = synonymGroupKey(terms);
          if (synonymKeys.has(key)) return false;
          synonymKeys.add(key);
          return true;
        }),
        // As with related guides, a slug import couldn't route is left out.
        gettingStartedGroups: groupRows.rows.map((group) => ({
          ...group,
          guideSlugs: group.guideSlugs.filter((guide) => validTransferSlug(guide)),
        })),
      };
    }

    const ancestors = scope === "topic"
      ? `WITH RECURSIVE included(slug) AS (
          SELECT unnest($1::text[])
          UNION
          SELECT t.parent_slug FROM topics t JOIN included i ON i.slug = t.slug
          WHERE t.parent_slug IS NOT NULL
        )`
      : "";
    const topicSelection = scope === "topic" ? "JOIN included i ON i.slug = t.slug" : "";
    const referenced = scope === "topic" ? [...new Set([
      ...topicSlugs,
      ...articles.flatMap(({ topicSlug, additionalTopicSlugs }) => [topicSlug, ...additionalTopicSlugs]),
    ])] : [];
    if (referenced.length > transferMaxRecords) return limitError;

    const results = await readBoundedRows<TransferTopic>(
      client,
      `${ancestors} SELECT ${topicFields} FROM topics t ${topicSelection} ORDER BY t.sort_order, t.title, t.slug`,
      scope === "topic" ? [referenced] : [],
      budget,
    );
    if ("error" in results) return results;
    const topics = results.rows.map((row) => isTopicIcon(row.icon) ? row : { ...row, icon: defaultTopicIcon });

    const images = await readImages(client, articles, budget - results.bytes);
    if ("error" in images) return images;

    const data: ContentTransfer = { format: transferFormat, version: transferVersion, topics, articles, images, redirects, ...site };
    const json = JSON.stringify(data);
    if (Buffer.byteLength(json) > transferMaxBytes) return limitError;
    return {
      json,
      counts: {
        topics: topics.length,
        articles: articles.length,
        images: images.length,
        ...(site && { synonymGroups: site.synonymGroups.length, gettingStartedGroups: site.gettingStartedGroups.length }),
      },
    };
  });
}
