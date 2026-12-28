import "server-only";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import type { ReviewRequest } from "@/lib/admin/review-request";
import { isArticleSlug } from "@/lib/admin/validation";
import type { Article } from "@/lib/data/articles";
import { queryRows } from "@/lib/postgres";

export type AdminArticle = Article & {
  topicTitle: string;
  topics: { slug: string; title: string }[];
  authorName: string | null;
  authorId: string | null;
  lastEditorName: string | null;
  lastEditorId: string | null;
  publishedAt: Date | null;
  updatedToken: string;
  ownerId: string | null;
  ownerName: string | null;
  ownerAssigned: boolean;
  reviewDueOn: string | null;
  reviewToken: string;
  lastReviewedAt: Date | null;
  lastReviewerName: string | null;
  workingDraftUpdated: Date | null;
  workingDraftToken: string | null;
  /** The working draft's title, which Duplicate names the copy after. */
  workingDraftTitle: string | null;
  workingDraftEditorName: string | null;
  workingDraftEditorId: string | null;
  /**
   * Whether the signed-in person started the working draft and nobody else has saved it: student
   * workers can discard only those.
   */
  workingDraftMine: boolean;
  workingDraft: WorkingDraft | null;
  reviewRequest: ReviewRequest | null;
  /** Search keywords, which readers never see. */
  keywords: string[];
  /** The live article's related guides, in order. */
  relatedSlugs: string[];
};

type WorkingDraft = Pick<Article, "slug" | "title" | "summary" | "topicSlug" | "topicSlugs" | "body" | "bodyText" | "updated" | "audience"> & {
  updatedToken: string;
  keywords: string[];
  relatedSlugs: string[];
};
export type AdminArticleSummary = Omit<AdminArticle, "body" | "bodyText" | "workingDraft">;

export function latestArticleEdit(article: AdminArticleSummary) {
  if (article.workingDraftUpdated && article.workingDraftToken && article.workingDraftToken >= article.updatedToken) {
    return {
      edited: article.workingDraftUpdated,
      token: article.workingDraftToken,
      editorName: article.workingDraftEditorName,
      editorId: article.workingDraftEditorId,
    };
  }
  return { edited: article.updated, token: article.updatedToken, editorName: article.lastEditorName, editorId: article.lastEditorId };
}

export type AdminTopic = { slug: string; title: string; parentSlug: string | null };
export type ArticleOwner = { id: string; name: string };
// Body text is left out of the list; the history panel fetches it when a revision is opened.
export type ArticleRevision = Pick<Article, "slug" | "title" | "summary" | "topicSlug" | "topicSlugs" | "published" | "audience"> & {
  id: string;
  keywords: string[];
  relatedSlugs: string[];
  kind: "baseline" | "draft" | "published" | "restored";
  createdAt: Date;
  editorName: string | null;
  bodyChanged: boolean;
  bodyTextChanged: boolean;
};
export const articleRevisionListLimit = 50;

const draftToken = `to_char(draft.updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const fields = `
  a.slug, a.title, a.summary, a.topic_slug AS "topicSlug", COALESCE(t.title, a.topic_slug) AS "topicTitle",
  assigned.slugs AS "topicSlugs", assigned.topics, creator.display_name AS "authorName",
  creator.id AS "authorId", editor.display_name AS "lastEditorName", editor.id AS "lastEditorId", a.published_at AS "publishedAt", a.published, a.updated,
  a.keywords, a.audience,
  ARRAY(SELECT g.related_slug FROM article_related_guides g WHERE g.article_slug = a.slug ORDER BY g.position) AS "relatedSlugs",
  to_char(a.updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedToken",
  owner.id AS "ownerId", owner.display_name AS "ownerName", a.owner_id IS NOT NULL AS "ownerAssigned",
  to_char(a.review_due_on, 'YYYY-MM-DD') AS "reviewDueOn",
  a.review_version::text AS "reviewToken", a.last_reviewed_at AS "lastReviewedAt",
  reviewer.display_name AS "lastReviewerName",
  draft.updated AS "workingDraftUpdated", ${draftToken} AS "workingDraftToken", draft.title AS "workingDraftTitle",
  draft_editor.display_name AS "workingDraftEditorName", draft_editor.id AS "workingDraftEditorId",
  COALESCE(draft.sole_editor_id = $1, false) AS "workingDraftMine",
  review.submitted_at AS "reviewSubmittedAt", submitter.display_name AS "reviewSubmitterName",
  COALESCE(review.submitted_by = $1, false) AS "reviewSubmittedByMe",
  to_char(COALESCE(review.returned_at, review.submitted_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "reviewRequestToken",
  review.returned_at AS "reviewReturnedAt", returner.display_name AS "reviewReturnerName"
`;

type ReviewColumns = {
  reviewSubmittedAt: Date | null;
  reviewSubmitterName: string | null;
  reviewSubmittedByMe: boolean;
  reviewRequestToken: string | null;
  reviewReturnedAt: Date | null;
  reviewReturnerName: string | null;
  reviewReturnNote?: string | null;
};

/** A row with its review request columns gathered into reviewRequest. */
function withReviewRequest<T extends ReviewColumns>(row: T) {
  const {
    reviewSubmittedAt, reviewSubmitterName, reviewSubmittedByMe, reviewRequestToken, reviewReturnedAt, reviewReturnerName,
    reviewReturnNote, ...rest
  } = row;
  const reviewRequest: ReviewRequest | null = reviewSubmittedAt && reviewRequestToken ? {
    submittedAt: reviewSubmittedAt,
    submitterName: reviewSubmitterName,
    submittedByMe: reviewSubmittedByMe,
    token: reviewRequestToken,
    returnedAt: reviewReturnedAt,
    returnerName: reviewReturnerName,
    ...(reviewReturnNote !== undefined ? { returnNote: reviewReturnNote } : {}),
  } : null;
  return { ...rest, reviewRequest };
}
const from = `
  FROM articles a
  LEFT JOIN topics t ON a.topic_slug = t.slug
  LEFT JOIN admin_accounts viewer ON viewer.id = $1
  LEFT JOIN admin_accounts creator ON a.author_id = creator.id AND creator.tenant_id = viewer.tenant_id AND viewer.role = 'admin'
  LEFT JOIN admin_accounts editor ON a.last_editor_id = editor.id AND editor.tenant_id = viewer.tenant_id AND viewer.role = 'admin'
  LEFT JOIN admin_accounts owner ON a.owner_id = owner.id AND owner.tenant_id = viewer.tenant_id
  LEFT JOIN admin_accounts reviewer
    ON a.last_reviewer_id = reviewer.id AND reviewer.tenant_id = viewer.tenant_id AND viewer.role = 'admin'
  LEFT JOIN article_working_drafts draft ON draft.article_slug = a.slug
  LEFT JOIN admin_accounts draft_editor
    ON draft.last_editor_id = draft_editor.id AND draft_editor.tenant_id = viewer.tenant_id AND viewer.role = 'admin'
  -- A request is about unpublished changes: one left on a live article with no working draft
  -- means nothing and is ignored. Nothing should leave one, but this keeps it from showing.
  LEFT JOIN article_review_requests review
    ON review.article_slug = a.slug AND (NOT a.published OR draft.article_slug IS NOT NULL)
  LEFT JOIN admin_accounts submitter ON submitter.id = review.submitted_by AND submitter.tenant_id = viewer.tenant_id
  LEFT JOIN admin_accounts returner ON returner.id = review.returned_by AND returner.tenant_id = viewer.tenant_id
  LEFT JOIN LATERAL (
    SELECT array_agg(m.topic_slug ORDER BY (m.topic_slug = a.topic_slug) DESC, m.topic_slug) AS slugs,
           jsonb_agg(jsonb_build_object('slug', m.topic_slug, 'title', COALESCE(label.title, m.topic_slug))
                     ORDER BY (m.topic_slug = a.topic_slug) DESC, m.topic_slug) AS topics
    FROM article_topic_memberships m LEFT JOIN topics label ON label.slug = m.topic_slug
    WHERE m.article_slug = a.slug
  ) assigned ON true
`;

// Every role works on articles: student workers too, though they can't publish.
async function requireEditorialAccess() {
  const session = await getAdminSession();
  if (!session) redirect("/admin");
  return session;
}

/** Every article not in the trash, most recently edited first. */
export async function listAdminArticles(): Promise<AdminArticleSummary[]> {
  const session = await requireEditorialAccess();
  const rows = await queryRows<Omit<AdminArticleSummary, "reviewRequest"> & ReviewColumns>(
    `SELECT ${fields} ${from} WHERE a.deleted_at IS NULL ORDER BY GREATEST(draft.updated, a.updated) DESC, a.slug`,
    [session.id],
  );
  return rows.map(withReviewRequest);
}

/** An article in the trash, which the editor page shows a notice for instead of the form. */
export type TrashedArticleNotice = { trashed: true; slug: string; title: string };

/** The article to edit, a notice if it is in the trash, or null if there is none. */
export async function getAdminArticle(slug: string): Promise<AdminArticle | TrashedArticleNotice | null> {
  const session = await requireEditorialAccess();
  if (!isArticleSlug(slug)) return null;

  const [trashed] = await queryRows<{ title: string }>(
    "SELECT title FROM articles WHERE slug = $1 AND deleted_at IS NOT NULL",
    [slug],
  );
  if (trashed) return { trashed: true, slug, title: trashed.title };

  const [row] = await queryRows<Omit<AdminArticle, "workingDraft" | "reviewRequest"> & ReviewColumns & {
    workingDraft: Omit<WorkingDraft, "updated"> | null;
  }>(
    `SELECT ${fields}, a.body, a.body_text AS "bodyText", review.return_note AS "reviewReturnNote",
            CASE WHEN draft.article_slug IS NOT NULL THEN jsonb_build_object(
              'slug', draft.slug, 'title', draft.title, 'summary', draft.summary,
              'topicSlug', draft.topic_slug, 'topicSlugs', draft.topic_slugs,
              'body', draft.body, 'bodyText', draft.body_text, 'keywords', draft.keywords,
              'relatedSlugs', draft.related_slugs, 'audience', draft.audience, 'updatedToken', ${draftToken}
            ) END AS "workingDraft"
     ${from} WHERE a.slug = $2 AND a.deleted_at IS NULL`,
    [session.id, slug],
  );
  if (!row) return null;
  const article = withReviewRequest(row);
  const { workingDraft, workingDraftUpdated } = article;
  return {
    ...article,
    workingDraft: workingDraft && workingDraftUpdated ? { ...workingDraft, updated: workingDraftUpdated } : null,
  };
}

/**
 * The accounts the editor offers as review owners: editors and administrators, who can mark an
 * article reviewed, plus the article's current owner, so an owner whose role has since changed is
 * still shown. Student workers can't change the owner, so they get only the current one, not
 * every account's name.
 */
export async function listArticleOwners(slug?: string): Promise<ArticleOwner[]> {
  const session = await requireEditorialAccess();
  const current = slug && isArticleSlug(slug) ? slug : null;
  return queryRows<ArticleOwner>(
    `SELECT owner.id, owner.display_name AS name FROM admin_accounts viewer
     JOIN admin_accounts owner ON owner.tenant_id = viewer.tenant_id
     WHERE viewer.id = $1
       AND ((viewer.role IN ('admin', 'editor') AND owner.role IN ('admin', 'editor'))
            OR owner.id = (SELECT owner_id FROM articles WHERE slug = $2))
     ORDER BY owner.display_name, owner.id`,
    [session.id, current],
  );
}

export async function listArticleRevisions(slug: string): Promise<{ revisions: ArticleRevision[]; hasOlder: boolean }> {
  const session = await requireEditorialAccess();
  if (!isArticleSlug(slug)) return { revisions: [], hasOlder: false };
  // Read one extra row to tell whether older revisions exist.
  const rows = await queryRows<ArticleRevision>(
    `SELECT r.id::text, r.slug, r.title, r.summary, r.topic_slug AS "topicSlug", r.topic_slugs AS "topicSlugs",
            r.keywords, r.related_slugs AS "relatedSlugs", r.audience, r.published, r.kind, r.created_at AS "createdAt",
            editor.display_name AS "editorName",
            r.body IS DISTINCT FROM COALESCE(draft.body, a.body) AS "bodyChanged",
            r.body_text IS DISTINCT FROM COALESCE(draft.body_text, a.body_text) AS "bodyTextChanged"
     FROM article_revisions r
     JOIN articles a ON a.slug = r.article_slug AND a.deleted_at IS NULL
     LEFT JOIN article_working_drafts draft ON draft.article_slug = a.slug
     LEFT JOIN admin_accounts viewer ON viewer.id = $1 AND viewer.role = 'admin'
     LEFT JOIN admin_accounts editor ON editor.id = r.editor_id AND editor.tenant_id = viewer.tenant_id
     WHERE r.article_slug = $2 ORDER BY r.created_at DESC, r.id DESC LIMIT $3`,
    [session.role === "admin" ? session.id : null, slug, articleRevisionListLimit + 1],
  );
  return { revisions: rows.slice(0, articleRevisionListLimit), hasOlder: rows.length > articleRevisionListLimit };
}

export async function listAdminTopics(): Promise<AdminTopic[]> {
  await requireEditorialAccess();
  return queryRows<AdminTopic>(
    `SELECT slug, title, parent_slug AS "parentSlug" FROM topics ORDER BY sort_order, title, slug`,
  );
}

/** An article an editor can pick as a related guide, or one already picked. */
export type RelatedGuideOption = { slug: string; title: string; published: boolean; trashed: boolean };

/**
 * The articles the editor's related guides picker offers, A to Z: every article not in the trash,
 * published or not, since a draft may be published soon. `picked` adds the articles already picked
 * by the live article, its working draft or its revisions, trashed ones included, so the editor and
 * history can name them. The article itself is left for the picker to drop.
 */
export async function listRelatedGuideOptions(picked: string[] = []): Promise<RelatedGuideOption[]> {
  await requireEditorialAccess();
  return queryRows<RelatedGuideOption>(
    `SELECT a.slug, a.title, a.published, a.deleted_at IS NOT NULL AS trashed FROM articles a
     WHERE a.deleted_at IS NULL OR a.slug = ANY($1::text[])
     ORDER BY lower(a.title), a.slug`,
    [picked],
  );
}
