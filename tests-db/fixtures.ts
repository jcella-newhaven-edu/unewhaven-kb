// Test data, written with plain SQL through the app's own pool.
import { randomUUID } from "node:crypto";
import type { JSONContent } from "@tiptap/core";
import type { ArticleSnapshot } from "@/lib/admin/article-editorial";
import { queryRows } from "@/lib/postgres";

/** Slugs are unique per test, so tests never see each other's rows. */
export function uniqueSlug(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

export function paragraph(text: string): JSONContent {
  return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

export async function createEditor(name = "Test Editor", role: "admin" | "editor" = "editor") {
  const [account] = await queryRows<{ id: string }>(
    `INSERT INTO admin_accounts (tenant_id, object_id, display_name, role)
     VALUES (gen_random_uuid(), gen_random_uuid(), $1, $2) RETURNING id::text`,
    [name, role],
  );
  return account.id;
}

export async function createTopic(slug = uniqueSlug("topic")) {
  await queryRows("INSERT INTO topics (slug, title) VALUES ($1, $2)", [slug, `Topic ${slug}`]);
  return slug;
}

type ArticleFields = {
  slug?: string;
  topicSlug?: string;
  title?: string;
  body?: JSONContent;
  bodyText?: string;
  published?: boolean;
};

/** Inserts an article row the way an SQL import would: no revisions, no topic rows. */
export async function createArticle(fields: ArticleFields = {}) {
  const slug = fields.slug ?? uniqueSlug("article");
  const topicSlug = fields.topicSlug ?? await createTopic();
  const bodyText = fields.bodyText ?? `Body of ${slug}`;
  await queryRows(
    `INSERT INTO articles (slug, title, summary, topic_slug, body, body_text, published, updated)
     VALUES ($1, $2, '', $3, $4::jsonb, $5, $6, statement_timestamp())`,
    [slug, fields.title ?? `Title ${slug}`, topicSlug, JSON.stringify(fields.body ?? paragraph(bodyText)), bodyText,
      fields.published ?? true],
  );
  return { slug, topicSlug };
}

export function snapshot(slug: string, topicSlug: string, text: string): ArticleSnapshot {
  return { slug, title: `Title ${text}`, summary: "", topicSlug, topicSlugs: [topicSlug], body: paragraph(text), bodyText: text, keywords: [], relatedSlugs: [], audience: "everyone" };
}

export type RevisionRow = {
  id: string;
  kind: string;
  slug: string;
  bodyText: string;
  title: string;
  published: boolean;
  mergeable: boolean;
  editorId: string | null;
  createdAt: Date;
  mergedSince: Date | null;
};

export function revisions(articleSlug: string) {
  return queryRows<RevisionRow>(
    `SELECT id::text, kind, slug, body_text AS "bodyText", title, published, mergeable,
            editor_id::text AS "editorId", created_at AS "createdAt", merged_since AS "mergedSince"
     FROM article_revisions WHERE article_slug = $1 ORDER BY created_at, id`,
    [articleSlug],
  );
}
