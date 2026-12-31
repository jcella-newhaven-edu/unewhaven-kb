import "server-only";
import { createHash } from "node:crypto";
import { DatabaseError, type PoolClient } from "pg";
import { articleImageStore } from "@/lib/article-image-store";
import { articleImageIds } from "@/lib/article-media-server";
import { AUDIT_IMPORT_SLUG_LIMIT } from "@/lib/audit-events";
import { GETTING_STARTED_GROUPS_MAX } from "@/lib/getting-started";
import { SYNONYM_GROUPS_MAX } from "@/lib/search-synonyms";
import { withTransaction } from "@/lib/postgres";
import { recordBaselines } from "./article-editorial";
import { auditActorById, auditPersonName, recordAudit } from "./audit";
import { imageDimensions } from "./image-processing";
import type { ValidatedTransfer } from "./content-transfer-format";
import { templateTextSlugsListed, type TransferMode, type TransferResponse, type TransferSummary } from "./content-transfer-types";
import { findTemplateText } from "./template-text";

type Topic = ValidatedTransfer["topics"][number];
type Article = ValidatedTransfer["articles"][number];
type Image = ValidatedTransfer["images"][number];
type Redirect = ValidatedTransfer["redirects"][number];
type SynonymGroup = ValidatedTransfer["synonymGroups"][number];
type GettingStartedGroup = ValidatedTransfer["gettingStartedGroups"][number];
type StoredTopic = { slug: string; parentSlug: string | null; revision: string };
type StoredArticle = { slug: string; revision: string; draftRevision: string | null; trashed: boolean };
type StoredRedirect = { oldSlug: string; articleSlug: string; trashed: boolean };
type StoredImage = { id: string; revision: string; contentType: string; digest: string | null };
type StoredSynonymGroup = { id: string; terms: string[]; revision: string };
type StoredGettingStartedGroup = { id: string; slug: string; revision: string; guideSlugs: string[] };

type OldSlugUse = {
  slug: string;
  /** The article an existing redirect from the slug leads to, and whether it is in the trash. */
  articleSlug: string | null;
  targetTrashed: boolean;
  /** Set when an article here uses the slug, with whether it is in the trash. */
  revision: string | null;
  trashed: boolean;
};

type TransferPlan = {
  topics: Topic[];
  articles: Article[];
  images: Image[];
  redirects: Redirect[];
  synonymGroups: { created: SynonymGroup[]; updated: { id: string; terms: string[] }[] };
  gettingStartedGroups: { created: GettingStartedGroup[]; updated: GettingStartedGroup[] };
  summary: TransferSummary;
  issues: string[];
  revisions: [
    StoredTopic[], StoredArticle[], StoredRedirect[], StoredImage[], OldSlugUse[], StoredSynonymGroup[], StoredGettingStartedGroup[],
  ];
};

const issueLimit = 20;

function report(issues: string[], issue: string) {
  if (issues.length < issueLimit) issues.push(issue);
}

/**
 * New slugs, and in Update mode existing ones whose content differs. An entry that already matches
 * is skipped, so re-importing a file doesn't move every article's Updated date or add revisions.
 */
function selectChanges<Entry extends { slug: string }>(
  incoming: Entry[],
  stored: { slug: string }[],
  mode: TransferMode,
  unchanged: ReadonlySet<string>,
) {
  const existing = new Set(stored.map(({ slug }) => slug));
  const changes = incoming.filter(({ slug }) => !existing.has(slug) || (mode === "update" && !unchanged.has(slug)));
  const created = incoming.filter(({ slug }) => !existing.has(slug)).length;
  return {
    changes,
    counts: { created, updated: changes.length - created, skipped: incoming.length - changes.length },
  };
}

/** Slugs of the file's topics that already have exactly these fields here. */
async function unchangedTopics(client: PoolClient, topics: Topic[]) {
  const { rows } = await client.query<{ slug: string }>(
    `SELECT t.slug
     FROM jsonb_to_recordset($1::jsonb) AS incoming(
       slug text, title text, description text, "sortOrder" integer, "parentSlug" text, icon text
     )
     JOIN topics t ON t.slug = incoming.slug
     WHERE t.title = incoming.title AND t.description = incoming.description AND t.sort_order = incoming."sortOrder"
       AND t.parent_slug IS NOT DISTINCT FROM incoming."parentSlug" AND t.icon = incoming.icon`,
    [JSON.stringify(topics)],
  );
  return new Set(rows.map(({ slug }) => slug));
}

/**
 * Slugs from the file's `incoming` record's `picks` column as the import stores them: each slug as
 * the article it names here, directly or through an old URL, in the file's order, without repeats.
 * `known` is SQL for whether a resolved slug counts.
 */
function resolvedSlugs(picks: "relatedSlugs" | "guideSlugs", known: string) {
  return `ARRAY(
    SELECT resolved.slug FROM (
      SELECT COALESCE(redirect.article_slug, picked.slug) AS slug, min(picked.n) AS n
      FROM unnest(incoming."${picks}") WITH ORDINALITY AS picked(slug, n)
      LEFT JOIN article_slug_redirects redirect ON redirect.old_slug = picked.slug
      GROUP BY 1
    ) resolved
    WHERE ${known}
    ORDER BY resolved.n
  )`;
}

/**
 * An imported article's related guides as the import stores them, without the article itself.
 * `known` is SQL for whether a resolved slug counts: imports store only articles that exist, and
 * the unchanged check also counts the file's own articles, which may not exist yet, so one picking
 * a new article is updated.
 */
function resolvedRelatedSlugs(known: string) {
  return resolvedSlugs("relatedSlugs", `resolved.slug <> incoming.slug AND (${known})`);
}

/**
 * Slugs of the file's articles that already have this content, topics, related guides, audience
 * and publication status here. Bodies are compared as jsonb, which ignores key order, and topics as
 * sets. Stored topics come from article_topic_memberships, which counts articles.topic_slug even
 * without an article_topics row. Related guides compare in order, leaving out the file's picks of
 * articles that exist neither here nor in the file, since those are never stored.
 */
async function unchangedArticles(client: PoolClient, articles: Article[]) {
  const { rows } = await client.query<{ slug: string }>(
    `SELECT a.slug
     FROM jsonb_to_recordset($1::jsonb) AS incoming(
       slug text, title text, summary text, "topicSlug" text, "additionalTopicSlugs" text[],
       body jsonb, "bodyText" text, published boolean, keywords text[], "relatedSlugs" text[], audience text
     )
     JOIN articles a ON a.slug = incoming.slug
     WHERE a.title = incoming.title AND a.summary = incoming.summary AND a.topic_slug = incoming."topicSlug"
       AND a.body = incoming.body AND a.body_text = incoming."bodyText" AND a.published = incoming.published
       AND a.keywords = incoming.keywords AND a.audience = incoming.audience
       AND ARRAY(SELECT g.related_slug FROM article_related_guides g WHERE g.article_slug = a.slug ORDER BY g.position)
         = ${resolvedRelatedSlugs("resolved.slug = ANY($2::text[]) OR EXISTS (SELECT 1 FROM articles x WHERE x.slug = resolved.slug)")}
       AND ARRAY(SELECT topic_slug FROM article_topic_memberships WHERE article_slug = a.slug ORDER BY topic_slug)
         = ARRAY(SELECT DISTINCT topic_slug
                 FROM unnest(array_prepend(incoming."topicSlug", incoming."additionalTopicSlugs")) AS chosen(topic_slug)
                 ORDER BY topic_slug)`,
    [JSON.stringify(articles), articles.map(({ slug }) => slug)],
  );
  return new Set(rows.map(({ slug }) => slug));
}

async function readPlan(client: PoolClient, data: ValidatedTransfer, mode: TransferMode): Promise<TransferPlan> {
  const referencedTopics = new Set(data.topics.map(({ slug }) => slug));
  for (const { parentSlug } of data.topics) {
    if (parentSlug !== null) referencedTopics.add(parentSlug);
  }
  for (const { topicSlug, additionalTopicSlugs } of data.articles) {
    referencedTopics.add(topicSlug);
    for (const slug of additionalTopicSlugs) referencedTopics.add(slug);
  }

  const { rows: storedTopics } = await client.query<StoredTopic>(
    `SELECT slug, parent_slug AS "parentSlug", xmin::text AS revision
     FROM topics
     WHERE slug = ANY($1::text[]) OR parent_slug = ANY($2::text[])
     ORDER BY slug`,
    [[...referencedTopics], data.topics.map(({ slug }) => slug)],
  );
  const articleSlugs = data.articles.map(({ slug }) => slug);
  const { rows: storedArticles } = await client.query<StoredArticle>(
    `SELECT a.slug, a.xmin::text AS revision, d.xmin::text AS "draftRevision", a.deleted_at IS NOT NULL AS trashed
     FROM articles a LEFT JOIN article_working_drafts d ON d.article_slug = a.slug
     WHERE a.slug = ANY($1::text[]) ORDER BY a.slug`,
    [articleSlugs],
  );
  const { rows: redirects } = await client.query<StoredRedirect>(
    `SELECT r.old_slug AS "oldSlug", r.article_slug AS "articleSlug", a.deleted_at IS NOT NULL AS trashed
     FROM article_slug_redirects r JOIN articles a ON a.slug = r.article_slug
     WHERE r.old_slug = ANY($1::text[]) ORDER BY r.old_slug`,
    [articleSlugs],
  );

  const update = mode === "update";
  const topics = selectChanges(data.topics, storedTopics, mode, update ? await unchangedTopics(client, data.topics) : new Set());
  const articles = selectChanges(
    data.articles,
    storedArticles,
    mode,
    update && storedArticles.length ? await unchangedArticles(client, data.articles) : new Set(),
  );
  const issues = redirects.slice(0, 20).map(({ oldSlug, articleSlug, trashed }) => (trashed
    ? `Article slug “${oldSlug}” is reserved by a redirect to “${articleSlug}”, which is in the trash. `
      + "Restore that article and rename it, or delete it permanently, then import again."
    : `Article slug “${oldSlug}” is reserved by a redirect to “${articleSlug}”. Choose another slug.`
  ));
  // An article in the trash is never overwritten or brought back by an import, in either mode.
  for (const { slug, trashed } of storedArticles) {
    if (issues.length >= 20) break;
    if (trashed) {
      issues.push(`Article “${slug}” is in the trash here. Restore it or delete it permanently, then import again.`);
    }
  }
  const drafted = new Set(storedArticles.filter(({ draftRevision }) => draftRevision !== null).map(({ slug }) => slug));
  for (const { slug, published } of articles.changes) {
    if (issues.length >= 20) break;
    if (!published && drafted.has(slug)) {
      issues.push(`Article “${slug}” has a working draft. Publish or discard that draft before importing it as unpublished.`);
    }
  }
  validateReferences(storedTopics, topics.changes, articles.changes, issues);
  const imagePlan = await resolveImages(client, articles.changes, data.images, issues);
  const redirectPlan = await resolveRedirects(client, data.redirects, mode, issues);
  const synonymPlan = await planSynonymGroups(client, data.synonymGroups, mode, issues);
  const groupPlan = await planGettingStartedGroups(client, data, mode, issues);
  // Reported, not refused: an export of a site with such an article must still import, and the
  // article can be fixed in the editor afterwards.
  const templateText = articles.changes.filter(({ published, body }) => published && findTemplateText(body).length);

  return {
    topics: topics.changes,
    articles: articles.changes,
    images: imagePlan.created,
    redirects: redirectPlan.changes,
    synonymGroups: synonymPlan.changes,
    gettingStartedGroups: groupPlan.changes,
    summary: {
      topics: topics.counts,
      articles: articles.counts,
      images: { created: imagePlan.created.length, reused: imagePlan.reused },
      redirects: redirectPlan.counts,
      synonymGroups: synonymPlan.counts,
      gettingStartedGroups: groupPlan.counts,
      publishedArticles: articles.changes.filter(({ published }) => published).length,
      templateText: {
        articles: templateText.length,
        slugs: templateText.slice(0, templateTextSlugsListed).map(({ slug }) => slug),
      },
    },
    issues,
    revisions: [storedTopics, storedArticles, redirects, imagePlan.stored, redirectPlan.stored, synonymPlan.stored, groupPlan.stored],
  };
}

const synonymLabel = (terms: string[]) => `“${terms.join(", ")}”`;
const synonymKey = (terms: string[]) => [...terms].sort().join("\n");

/**
 * The group here each of the file's synonym groups is, or undefined for a new one, and for a file
 * group that can't be told apart, the groups here it shares terms with. Groups have no slug, and a
 * site may have groups that share terms (the Search synonyms form allows it), so:
 *
 * 1. A group here with the same terms, in any order, is that group.
 * 2. Otherwise a file group and a group here that each share more terms with the other than with
 *    any other group not yet paired are the same group, changed. Pairing repeats until none is left.
 * 3. A file group that shares terms only with groups already paired is new, as on the site it came
 *    from, where it shared terms with them too. One that still shares terms with a group not paired
 *    ties with another, so it is ambiguous.
 */
function matchSynonymGroups(groups: SynonymGroup[], stored: StoredSynonymGroup[]) {
  const matched: (StoredSynonymGroup | undefined)[] = groups.map(() => undefined);
  const paired = new Set<string>();
  const byKey = new Map<string, StoredSynonymGroup[]>();
  for (const group of stored) byKey.set(synonymKey(group.terms), [...(byKey.get(synonymKey(group.terms)) ?? []), group]);
  for (const [index, { terms }] of groups.entries()) {
    const same = byKey.get(synonymKey(terms))?.find(({ id }) => !paired.has(id));
    if (same) {
      matched[index] = same;
      paired.add(same.id);
    }
  }

  const byId = new Map(stored.map((group) => [group.id, group]));
  const byTerm = new Map<string, string[]>();
  for (const { id, terms } of stored) {
    for (const term of terms) byTerm.set(term, [...(byTerm.get(term) ?? []), id]);
  }
  // How many terms each unmatched file group shares with each group here.
  const shared = groups.map(({ terms }, index) => {
    const counts = new Map<string, number>();
    if (matched[index]) return counts;
    for (const term of terms) {
      for (const id of byTerm.get(term) ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  });
  /** The one entry with the most, or undefined when none or a tie. */
  const best = <Key>(entries: Iterable<[Key, number]>) => {
    let top: Key | undefined;
    let most = 0;
    let tied = false;
    for (const [key, count] of entries) {
      if (count > most) [top, most, tied] = [key, count, false];
      else if (count === most) tied = true;
    }
    return tied ? undefined : top;
  };
  const open = (index: number) => [...shared[index]].filter(([id]) => !paired.has(id));

  for (let pairing = true; pairing;) {
    pairing = false;
    const unmatched = groups.flatMap((_, index) => (matched[index] ? [] : [index]));
    const sharers = new Map<string, [number, number][]>();
    for (const index of unmatched) {
      for (const [id, count] of open(index)) sharers.set(id, [...(sharers.get(id) ?? []), [index, count]]);
    }
    // Each round's choices are made before any of its pairs, so a pair never depends on another's.
    const choices = unmatched.map((index) => [index, best(open(index))] as const);
    for (const [index, id] of choices) {
      if (id !== undefined && best(sharers.get(id)!) === index) {
        matched[index] = byId.get(id);
        paired.add(id);
        pairing = true;
      }
    }
  }
  return groups.map((_, index) => ({
    match: matched[index],
    ambiguous: matched[index] ? [] : open(index).map(([id]) => byId.get(id)!),
  }));
}

/**
 * Synonym groups, matched to the groups here by matchSynonymGroups. One that matches none is new.
 * Skip mode leaves a matching group here as it is; Update mode replaces its terms with the file's,
 * unless they already match, term for term. A file group that can't be told apart from another is
 * skipped in Skip mode, and reported in Update mode instead of guessing.
 */
async function planSynonymGroups(client: PoolClient, groups: SynonymGroup[], mode: TransferMode, issues: string[]) {
  const changes: TransferPlan["synonymGroups"] = { created: [], updated: [] };
  const counts = { created: 0, updated: 0, skipped: 0 };
  // A file without groups leaves the groups here alone, so neither its preview nor its apply reads them.
  if (!groups.length) return { changes, counts, stored: [] };
  // Every group, since the limit counts them all. There are at most SYNONYM_GROUPS_MAX.
  const { rows: stored } = await client.query<StoredSynonymGroup>(
    "SELECT id::text, terms, xmin::text AS revision FROM search_synonym_groups ORDER BY id",
  );

  const matches = matchSynonymGroups(groups, stored);
  const reported = new Set<string>();
  for (const [index, group] of groups.entries()) {
    const { match, ambiguous } = matches[index];
    if (match) {
      if (mode === "skip" || (match.terms.length === group.terms.length && match.terms.every((term, n) => term === group.terms[n]))) {
        counts.skipped += 1;
      } else {
        changes.updated.push({ id: match.id, terms: group.terms });
        counts.updated += 1;
      }
    } else if (!ambiguous.length) {
      changes.created.push(group);
      counts.created += 1;
    } else if (mode === "skip") {
      counts.skipped += 1;
    } else if (ambiguous.length > 1) {
      report(issues, `Synonym group ${index + 1} in the file, ${synonymLabel(group.terms)}, shares terms with ${ambiguous.length} groups here: `
        + `${ambiguous.map(({ terms }) => synonymLabel(terms)).join(" and ")}. Merge them on Search synonyms, then import again.`);
    } else if (!reported.has(ambiguous[0].id)) {
      reported.add(ambiguous[0].id);
      const rivals = matches.flatMap((other, rival) => (other.ambiguous.some(({ id }) => id === ambiguous[0].id) ? [rival + 1] : []));
      report(issues, `Synonym groups ${rivals.join(" and ")} in the file share terms with the same group here, `
        + `${synonymLabel(ambiguous[0].terms)}, so the import can't tell which one it is. `
        + "Change that group on Search synonyms to match one of them, then import again.");
    }
  }
  const total = stored.length + counts.created;
  if (total > SYNONYM_GROUPS_MAX) {
    report(issues, `The import would make ${total} synonym groups, and up to ${SYNONYM_GROUPS_MAX} are allowed. `
      + "Delete or merge some on Search synonyms, or remove some from the file, then import again.");
  }
  return { changes, counts, stored };
}

/**
 * Slugs of the file's getting started groups that already have these fields and guides here. A
 * group's guides in the trash here are left out on both sides, as exports leave them out, so
 * importing an export into the site it came from finds its groups unchanged.
 */
async function unchangedGettingStartedGroups(client: PoolClient, groups: GettingStartedGroup[]) {
  const { rows } = await client.query<{ slug: string }>(
    `SELECT g.slug
     FROM jsonb_to_recordset($1::jsonb) AS incoming(
       slug text, title text, intro text, "externalUrl" text, published boolean, "guideSlugs" text[]
     )
     JOIN getting_started_groups g ON g.slug = incoming.slug
     WHERE g.title = incoming.title AND g.intro = incoming.intro AND g.published = incoming.published
       AND g.external_url IS NOT DISTINCT FROM incoming."externalUrl"
       AND ARRAY(SELECT i.article_slug FROM getting_started_items i JOIN articles a ON a.slug = i.article_slug
                 WHERE i.group_id = g.id AND a.deleted_at IS NULL ORDER BY i.position)
         = ${resolvedSlugs("guideSlugs", "NOT EXISTS (SELECT 1 FROM articles x WHERE x.slug = resolved.slug AND x.deleted_at IS NOT NULL)")}`,
    [JSON.stringify(groups)],
  );
  return new Set(rows.map(({ slug }) => slug));
}

/**
 * Getting started groups are matched by URL slug, like topics. A new group goes after the groups
 * here, in the file's order, as one added by hand does; a group here keeps its place. Each guide
 * must be an article in the file or here, directly or by an old URL.
 */
async function planGettingStartedGroups(client: PoolClient, data: ValidatedTransfer, mode: TransferMode, issues: string[]) {
  const groups = data.gettingStartedGroups;
  const changes: TransferPlan["gettingStartedGroups"] = { created: [], updated: [] };
  // A file without groups leaves the groups here alone, so neither its preview nor its apply reads them.
  if (!groups.length) return { changes, counts: { created: 0, updated: 0, skipped: 0 }, stored: [] };
  // Every group, since the limit counts them all. There are at most GETTING_STARTED_GROUPS_MAX.
  const { rows: stored } = await client.query<StoredGettingStartedGroup>(
    `SELECT g.id::text, g.slug, g.xmin::text AS revision,
            ARRAY(SELECT i.article_slug FROM getting_started_items i WHERE i.group_id = g.id ORDER BY i.position) AS "guideSlugs"
     FROM getting_started_groups g ORDER BY g.id`,
  );

  const existing = new Set(stored.map(({ slug }) => slug));
  const unchanged = mode === "update" && groups.some(({ slug }) => existing.has(slug))
    ? await unchangedGettingStartedGroups(client, groups)
    : new Set<string>();
  const selected = selectChanges(groups, stored, mode, unchanged);
  for (const group of selected.changes) (existing.has(group.slug) ? changes.updated : changes.created).push(group);

  const total = stored.length + changes.created.length;
  if (total > GETTING_STARTED_GROUPS_MAX) {
    report(issues, `The import would make ${total} getting started groups, and up to ${GETTING_STARTED_GROUPS_MAX} are allowed. `
      + "Delete some on Getting started, or remove some from the file, then import again.");
  }

  const guides = [...new Set(selected.changes.flatMap(({ guideSlugs }) => guideSlugs))];
  if (guides.length) {
    const inFile = [...data.articles.map(({ slug }) => slug), ...data.redirects.map(({ oldSlug }) => oldSlug)];
    const { rows: missing } = await client.query<{ slug: string }>(
      `SELECT picked.slug FROM unnest($1::text[]) AS picked(slug)
       WHERE picked.slug <> ALL($2::text[])
         AND NOT EXISTS (SELECT 1 FROM articles a WHERE a.slug = picked.slug)
         AND NOT EXISTS (SELECT 1 FROM article_slug_redirects r WHERE r.old_slug = picked.slug)`,
      [guides, inFile],
    );
    const unknown = new Set(missing.map(({ slug }) => slug));
    for (const { slug, guideSlugs } of selected.changes) {
      for (const guide of guideSlugs) {
        if (unknown.has(guide)) report(issues, `Getting started group “${slug}” refers to missing guide “${guide}”.`);
      }
    }
  }
  return { changes, counts: selected.counts, stored };
}

/**
 * Old slugs from the file. One that is still an article here means the article was renamed at the
 * source: that is reported instead of renaming or replacing it, so the admin decides what happens.
 */
async function resolveRedirects(client: PoolClient, redirects: Redirect[], mode: TransferMode, issues: string[]) {
  const { rows: stored } = await client.query<OldSlugUse>(
    `SELECT old.slug, r.article_slug AS "articleSlug", COALESCE(target.deleted_at IS NOT NULL, false) AS "targetTrashed",
            a.xmin::text AS revision, COALESCE(a.deleted_at IS NOT NULL, false) AS trashed
     FROM unnest($1::text[]) AS old(slug)
     LEFT JOIN article_slug_redirects r ON r.old_slug = old.slug
     LEFT JOIN articles target ON target.slug = r.article_slug
     LEFT JOIN articles a ON a.slug = old.slug
     WHERE r.old_slug IS NOT NULL OR a.slug IS NOT NULL
     ORDER BY old.slug`,
    [redirects.map(({ oldSlug }) => oldSlug)],
  );
  const existing = new Map(stored.map((use) => [use.slug, use]));
  const changes: Redirect[] = [];
  const counts = { created: 0, updated: 0, skipped: 0 };

  for (const redirect of redirects) {
    const { oldSlug, articleSlug } = redirect;
    const use = existing.get(oldSlug);
    if (use?.revision) {
      if (issues.length < 20) {
        issues.push(use.trashed
          ? `The file redirects “${oldSlug}” to “${articleSlug}”, but an article in the trash here still uses “${oldSlug}”. `
            + "Restore it and rename it, or delete it permanently, then import again."
          : `The file redirects “${oldSlug}” to “${articleSlug}”, but an article here still uses “${oldSlug}”. `
            + `Rename that article to “${articleSlug}”, or delete it and then delete it permanently from the trash, then import again.`);
      }
    } else if (!use) {
      changes.push(redirect);
      counts.created += 1;
    } else if (use.articleSlug !== articleSlug && mode === "update") {
      if (use.targetTrashed) {
        // Moving the redirect would take an old URL away from the trashed article for good.
        if (issues.length < 20) {
          issues.push(
            `The file redirects “${oldSlug}” to “${articleSlug}”, but “${oldSlug}” redirects to “${use.articleSlug}”, which is in the trash here. `
            + "Restore that article or delete it permanently, then import again.",
          );
        }
        continue;
      }
      changes.push(redirect);
      counts.updated += 1;
    } else {
      counts.skipped += 1;
    }
  }
  return { changes, counts, stored };
}

function validateReferences(stored: StoredTopic[], changes: Topic[], articles: Article[], issues: string[]) {
  const parents = new Map(stored.map(({ slug, parentSlug }) => [slug, parentSlug]));
  const changed = new Set(changes.map(({ slug }) => slug));
  for (const { slug, parentSlug } of changes) parents.set(slug, parentSlug);

  for (const [slug, parentSlug] of parents) {
    if (issues.length >= 20) return;
    if (parentSlug === null || (!changed.has(slug) && !changed.has(parentSlug))) continue;
    if (!parents.has(parentSlug)) {
      issues.push(`Topic “${slug}” refers to missing parent “${parentSlug}”.`);
    } else if (parents.get(parentSlug) !== null) {
      issues.push(`Topic “${slug}” needs a top-level parent. “${parentSlug}” would be a subtopic.`);
    }
  }
  for (const { slug, topicSlug, additionalTopicSlugs } of articles) {
    if (issues.length >= 20) return;
    for (const assigned of [topicSlug, ...additionalTopicSlugs]) {
      if (!parents.has(assigned)) issues.push(`Article “${slug}” refers to missing topic “${assigned}”.`);
      if (issues.length >= 20) return;
    }
  }
}

async function resolveImages(client: PoolClient, articles: Article[], images: Image[], issues: string[]) {
  const imageArticles = new Map<string, string>();
  for (const { slug, body } of articles) {
    for (const id of articleImageIds(body)) imageArticles.set(id, slug);
  }

  const incoming = new Map(images.filter(({ id }) => imageArticles.has(id)).map((image) => [image.id, image]));
  const { rows: stored } = await client.query<StoredImage>(
    `SELECT id::text, xmin::text AS revision, content_type AS "contentType",
            CASE WHEN id = ANY($2::uuid[]) THEN encode(COALESCE(sha256, sha256(content)), 'hex') END AS digest
     FROM article_images WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [[...imageArticles.keys()], [...incoming.keys()]],
  );
  const existing = new Map(stored.map((image) => [image.id, image]));
  const created: Image[] = [];
  let reused = 0;

  for (const [id, article] of imageArticles) {
    if (issues.length >= 20) break;
    const supplied = incoming.get(id);
    const original = existing.get(id);
    if (original) {
      if (supplied && (original.contentType !== supplied.contentType
        || original.digest !== createHash("sha256").update(supplied.content).digest("hex"))) {
        issues.push(`Image “${id}” in article “${article}” conflicts with an upload already in the database.`);
      } else {
        reused += 1;
      }
    } else if (supplied) {
      created.push(supplied);
    } else {
      issues.push(`Article “${article}” refers to missing image “${id}”.`);
    }
  }
  return { created, reused, stored };
}

async function applyPlan(client: PoolClient, plan: TransferPlan, actorId: string) {
  if (plan.topics.length) {
    await client.query(
      `INSERT INTO topics (slug, title, description, sort_order, parent_slug, icon)
       SELECT slug, title, description, "sortOrder", "parentSlug", icon
       FROM jsonb_to_recordset($1::jsonb) AS incoming(
         slug text, title text, description text, "sortOrder" integer, "parentSlug" text, icon text
       )
       ON CONFLICT (slug) DO UPDATE SET
         title = excluded.title,
         description = excluded.description,
         sort_order = excluded.sort_order,
         parent_slug = excluded.parent_slug,
         icon = excluded.icon`,
      [JSON.stringify(plan.topics)],
    );
  }

  if (plan.images.length) await saveImages(client, plan.images);

  if (plan.articles.length) await saveArticles(client, plan.articles, actorId);

  // After the articles, so each redirect's article exists.
  if (plan.redirects.length) {
    await client.query(
      `INSERT INTO article_slug_redirects (old_slug, article_slug)
       SELECT "oldSlug", "articleSlug" FROM jsonb_to_recordset($1::jsonb) AS incoming("oldSlug" text, "articleSlug" text)
       ON CONFLICT (old_slug) DO UPDATE SET article_slug = excluded.article_slug`,
      [JSON.stringify(plan.redirects)],
    );
  }

  // After the articles and redirects, so a related guide can be any article in the file, or one
  // here under an old URL, then the revisions, which record them.
  if (plan.articles.length) {
    await saveRelatedGuides(client, plan.articles);
    await recordImportedRevisions(client, plan.articles, actorId);
  }

  await saveSynonymGroups(client, plan.synonymGroups, actorId);
  // After the articles and redirects, so each guide is an article here.
  await saveGettingStartedGroups(client, plan.gettingStartedGroups, actorId);
}

/** Adds the new synonym groups in the file's order and replaces the terms of matched ones. */
async function saveSynonymGroups(client: PoolClient, { created, updated }: TransferPlan["synonymGroups"], actorId: string) {
  if (created.length) {
    await client.query(
      `INSERT INTO search_synonym_groups (terms, created_by, updated_by)
       SELECT ARRAY(SELECT term FROM jsonb_array_elements_text(incoming.terms) WITH ORDINALITY AS t(term, k) ORDER BY k),
              $2::uuid, $2::uuid
       FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS incoming(terms, n)
       ORDER BY incoming.n`,
      [JSON.stringify(created.map(({ terms }) => terms)), actorId],
    );
  }
  if (updated.length) {
    await client.query(
      `UPDATE search_synonym_groups g SET terms = incoming.terms, updated_by = $2::uuid, updated_at = statement_timestamp()
       FROM jsonb_to_recordset($1::jsonb) AS incoming(id bigint, terms text[])
       WHERE g.id = incoming.id`,
      [JSON.stringify(updated), actorId],
    );
  }
}

/**
 * Adds the new getting started groups after the ones here, in the file's order, updates matched
 * ones in place, and replaces both's guides. A guide is stored as the article it names here,
 * following an old URL, and two that name the same article keep the first, as the form does.
 */
async function saveGettingStartedGroups(
  client: PoolClient,
  { created, updated }: TransferPlan["gettingStartedGroups"],
  actorId: string,
) {
  if (created.length) {
    await client.query(
      `INSERT INTO getting_started_groups (slug, title, intro, external_url, published, position, created_by, updated_by)
       SELECT incoming.slug, incoming.title, incoming.intro, incoming."externalUrl", incoming.published,
              last.position + incoming.n, $2::uuid, $2::uuid
       FROM jsonb_to_recordset($1::jsonb) AS incoming(
         slug text, title text, intro text, "externalUrl" text, published boolean, n integer
       )
       CROSS JOIN (SELECT COALESCE(max(position), 0) AS position FROM getting_started_groups) last
       ORDER BY incoming.n`,
      [JSON.stringify(created.map((group, index) => ({ ...group, n: index + 1 }))), actorId],
    );
  }
  if (updated.length) {
    await client.query(
      `UPDATE getting_started_groups g
       SET title = incoming.title, intro = incoming.intro, external_url = incoming."externalUrl",
           published = incoming.published, updated_by = $2::uuid, updated_at = statement_timestamp()
       FROM jsonb_to_recordset($1::jsonb) AS incoming(
         slug text, title text, intro text, "externalUrl" text, published boolean
       )
       WHERE g.slug = incoming.slug`,
      [JSON.stringify(updated), actorId],
    );
  }

  const groups = [...created, ...updated];
  if (!groups.length) return;
  await client.query(
    `DELETE FROM getting_started_items i USING getting_started_groups g
     WHERE i.group_id = g.id AND g.slug = ANY($1::text[])`,
    [groups.map(({ slug }) => slug)],
  );
  await client.query(
    `INSERT INTO getting_started_items (group_id, article_slug, position)
     SELECT g.id, chosen.slug, chosen.position
     FROM jsonb_to_recordset($1::jsonb) AS incoming(slug text, "guideSlugs" text[])
     JOIN getting_started_groups g ON g.slug = incoming.slug
     CROSS JOIN LATERAL unnest(${resolvedSlugs("guideSlugs", "EXISTS (SELECT 1 FROM articles x WHERE x.slug = resolved.slug)")})
       WITH ORDINALITY AS chosen(slug, position)`,
    [JSON.stringify(groups.map(({ slug, guideSlugs }) => ({ slug, guideSlugs })))],
  );
}

/**
 * Replaces the imported articles' related guides. A related guide that names no article here,
 * such as one left out of a topic export, is left out rather than refusing the file. One in the
 * trash here is kept, as the editor keeps it, and readers don't see it.
 */
async function saveRelatedGuides(client: PoolClient, articles: Article[]) {
  await client.query("DELETE FROM article_related_guides WHERE article_slug = ANY($1::text[])", [articles.map(({ slug }) => slug)]);
  await client.query(
    `INSERT INTO article_related_guides (article_slug, related_slug, position)
     SELECT incoming.slug, chosen.slug, chosen.position
     FROM jsonb_to_recordset($1::jsonb) AS incoming(slug text, "relatedSlugs" text[])
     CROSS JOIN LATERAL unnest(${resolvedRelatedSlugs("EXISTS (SELECT 1 FROM articles x WHERE x.slug = resolved.slug)")})
       WITH ORDINALITY AS chosen(slug, position)`,
    [JSON.stringify(articles.map(({ slug, relatedSlugs }) => ({ slug, relatedSlugs })))],
  );
}

/** Records each imported article as a revision, keeping any separate working draft. */
async function recordImportedRevisions(client: PoolClient, articles: Article[], actorId: string) {
  const memberships = articles.map(({ slug, topicSlug, additionalTopicSlugs }) => ({
    slug,
    topicSlugs: [topicSlug, ...additionalTopicSlugs],
  }));
  await client.query(
    `INSERT INTO article_revisions (
       article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, keywords, related_slugs, audience, published, kind, editor_id
     )
     SELECT a.slug, a.slug, a.title, a.summary, a.topic_slug, incoming."topicSlugs", a.body, a.body_text, a.keywords,
            ARRAY(SELECT g.related_slug FROM article_related_guides g WHERE g.article_slug = a.slug ORDER BY g.position),
            a.audience, a.published, CASE WHEN a.published THEN 'published' ELSE 'draft' END, $2::uuid
     FROM articles a
     JOIN jsonb_to_recordset($1::jsonb) AS incoming(slug text, "topicSlugs" text[]) ON incoming.slug = a.slug`,
    [JSON.stringify(memberships), actorId],
  );
}

/**
 * Stores the file's images as they are, without compressing them again: exports hold images as
 * stored, and the conflict check compares checksums. Each file is written before its row, as
 * uploads do. If the import then rolls back, the files have no rows and the store's sweep removes
 * them a day later. The import's lock on article_images keeps that sweep away until it ends.
 */
async function saveImages(client: PoolClient, images: Image[]) {
  const store = articleImageStore();
  const rows = [];
  for (const { id, contentType, content } of images) {
    await store.put(id, content, contentType);
    const dimensions = await imageDimensions(content);
    rows.push({
      id,
      contentType,
      byteSize: content.length,
      sha256: createHash("sha256").update(content).digest("hex"),
      width: dimensions?.width ?? null,
      height: dimensions?.height ?? null,
    });
  }
  await client.query(
    `INSERT INTO article_images (id, content_type, byte_size, sha256, width, height)
     SELECT id, "contentType", "byteSize", decode(sha256, 'hex'), width, height
     FROM jsonb_to_recordset($1::jsonb) AS incoming(
       id uuid, "contentType" text, "byteSize" integer, sha256 text, width integer, height integer
     )`,
    [JSON.stringify(rows)],
  );
}

/**
 * Review requests aren't exported or imported: they are workflow state. A request is about the
 * article's working draft, or, with none, about the article itself, which the import has just
 * replaced. Those requests end, as a withdrawal by the importer marked byImport, so the editor
 * never shows imported content as "Submitted for review" by someone who didn't submit it. A
 * working draft is kept by an import, so a request about one is kept too. Only articles the import
 * changed are passed in.
 */
async function endReplacedReviewRequests(client: PoolClient, slugs: string[], actorId: string) {
  const { rows: ended } = await client.query<{ slug: string; title: string; submitter: string | null; returned: boolean }>(
    `DELETE FROM article_review_requests r USING articles a
     WHERE r.article_slug = a.slug AND a.slug = ANY($1::text[])
       AND NOT EXISTS (SELECT 1 FROM article_working_drafts d WHERE d.article_slug = a.slug)
     RETURNING a.slug, a.title, r.returned_at IS NOT NULL AS returned,
               (SELECT display_name FROM admin_accounts WHERE id = r.submitted_by) AS submitter`,
    [slugs],
  );
  if (!ended.length) return;
  const actor = await auditActorById(client, actorId);
  for (const { slug, title, submitter, returned } of ended.sort((a, b) => a.slug.localeCompare(b.slug))) {
    await recordAudit(client, actor, {
      action: "article.review_withdrawn",
      entityId: slug,
      entityLabel: title,
      details: { byImport: true, submittedBy: auditPersonName(submitter), returned },
    });
  }
}

async function saveArticles(client: PoolClient, articles: Article[], actorId: string) {
  // Keep the pre-import content of articles that have no history yet.
  await recordBaselines(client, articles.map(({ slug }) => slug));
  await client.query(
    `INSERT INTO articles AS current_article (
       slug, title, summary, topic_slug, body, body_text, keywords, audience, published, updated, author_id, last_editor_id, published_at
     )
     SELECT slug, title, summary, "topicSlug", body, "bodyText", keywords, audience, published,
            statement_timestamp(), $2::uuid, $2::uuid, CASE WHEN published THEN statement_timestamp() END
     FROM jsonb_to_recordset($1::jsonb) AS incoming(
       slug text, title text, summary text, "topicSlug" text, body jsonb, "bodyText" text, keywords text[], audience text,
       published boolean
     )
     ON CONFLICT (slug) DO UPDATE SET
       title = excluded.title,
       summary = excluded.summary,
       topic_slug = excluded.topic_slug,
       body = excluded.body,
       body_text = excluded.body_text,
       keywords = excluded.keywords,
       audience = excluded.audience,
       published = excluded.published,
       updated = GREATEST(excluded.updated, current_article.updated + interval '1 microsecond'),
       last_editor_id = excluded.last_editor_id,
       published_at = CASE WHEN excluded.published AND NOT current_article.published
                           THEN COALESCE(current_article.published_at, excluded.published_at)
                           ELSE current_article.published_at END`,
    [JSON.stringify(articles), actorId],
  );

  await endReplacedReviewRequests(client, articles.map(({ slug }) => slug), actorId);

  const memberships = articles.map(({ slug, topicSlug, additionalTopicSlugs }) => ({
    slug,
    topicSlugs: [topicSlug, ...additionalTopicSlugs],
  }));
  const membershipJson = JSON.stringify(memberships);
  await client.query(
    "DELETE FROM article_topics WHERE article_slug = ANY($1::text[])",
    [memberships.map(({ slug }) => slug)],
  );
  await client.query(
    `INSERT INTO article_topics (article_slug, topic_slug)
     SELECT incoming.slug, chosen.topic_slug
     FROM jsonb_to_recordset($1::jsonb) AS incoming(slug text, "topicSlugs" text[])
     CROSS JOIN LATERAL unnest(incoming."topicSlugs") AS chosen(topic_slug)`,
    [membershipJson],
  );
}

export async function planContentTransfer(
  data: ValidatedTransfer,
  mode: TransferMode,
  actorId: string,
  rawDigest: string,
  previewToken?: string,
): Promise<TransferResponse> {
  try {
    return await withTransaction<TransferResponse>(async (client) => {
      if (previewToken === undefined) {
        await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      } else {
        await client.query("SET LOCAL lock_timeout = '5s'");
        // Saving images writes each file between queries, which for a file with many images can
        // leave the transaction idle longer than the pool's 60-second idle-in-transaction limit.
        await client.query("SET LOCAL idle_in_transaction_session_timeout = '5min'");
        // Match article editing's topic, slug namespace, then article lock order.
        await client.query("LOCK TABLE topics IN EXCLUSIVE MODE");
        // Synonym and getting started saves don't touch topics. Saves that change a group lock its
        // table before the row, and getting started saves before their guides' articles, so it
        // comes before the article locks here too.
        if (data.synonymGroups.length) await client.query("LOCK TABLE search_synonym_groups IN SHARE ROW EXCLUSIVE MODE");
        if (data.gettingStartedGroups.length) {
          await client.query("LOCK TABLE getting_started_groups IN SHARE ROW EXCLUSIVE MODE");
        }
        // Getting started guides must stay articles until the import commits.
        if (data.articles.length || data.gettingStartedGroups.length) {
          await client.query("SELECT lock_article_slug_namespace()");
          await client.query("LOCK TABLE articles, article_working_drafts, article_images IN SHARE ROW EXCLUSIVE MODE");
        }
      }
      // Large files can take longer than the pool's 30-second statement limit.
      await client.query("SET LOCAL statement_timeout = '5min'");

      const plan = await readPlan(client, data, mode);
      const token = createHash("sha256")
        .update(JSON.stringify([actorId, mode, rawDigest, plan.revisions]))
        .digest("hex");
      if (previewToken !== undefined && previewToken !== token) {
        return { error: "The file, import mode, or matching database records changed. Preview the file again." };
      }
      if (plan.issues.length) {
        return { error: "The file has references that cannot be imported.", issues: plan.issues };
      }
      if (previewToken === undefined) return { summary: plan.summary, token };

      await applyPlan(client, plan, actorId);
      // Counts, and the first slugs changed; never article bodies or image data.
      const articleSlugs = plan.articles.map(({ slug }) => slug);
      const topicSlugs = plan.topics.map(({ slug }) => slug);
      const { templateText, ...counts } = plan.summary;
      await recordAudit(client, await auditActorById(client, actorId), {
        action: "content.imported",
        details: {
          mode,
          ...counts,
          templateTextArticles: templateText.articles,
          articleSlugs: articleSlugs.slice(0, AUDIT_IMPORT_SLUG_LIMIT),
          topicSlugs: topicSlugs.slice(0, AUDIT_IMPORT_SLUG_LIMIT),
          slugsListed: articleSlugs.length <= AUDIT_IMPORT_SLUG_LIMIT && topicSlugs.length <= AUDIT_IMPORT_SLUG_LIMIT,
        },
      });
      return { summary: plan.summary };
    });
  } catch (error) {
    // 55P03: a lock wasn't granted in time. 40P01: PostgreSQL ended this transaction to break a
    // deadlock with another save. Either way nothing was imported, and trying again works.
    if (error instanceof DatabaseError && (error.code === "55P03" || error.code === "40P01")) {
      return { error: "The database is busy. Try importing again." };
    }
    throw error;
  }
}
