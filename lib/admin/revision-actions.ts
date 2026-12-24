"use server";

import { getAdminSession } from "@/lib/admin/auth";
import { isArticleSlug } from "@/lib/admin/validation";
import { queryRows } from "@/lib/postgres";

export type RevisionTextResult = { bodyText: string } | { error: string; signInRequired?: boolean };

const revisionId = /^[1-9]\d{0,18}$/;

/** Loads one revision's body text when an editor opens it in the history panel. */
export async function readArticleRevisionText(slug: unknown, id: unknown): Promise<RevisionTextResult> {
  try {
    const session = await getAdminSession();
    if (session?.role !== "admin" && session?.role !== "editor") {
      return { error: "Sign in with an editorial account to view revisions.", signInRequired: true };
    }
    if (typeof slug !== "string" || !isArticleSlug(slug) || typeof id !== "string" || !revisionId.test(id)
      || (id.length === 19 && id > "9223372036854775807")) {
      return { error: "Choose an existing article revision." };
    }

    const [revision] = await queryRows<{ bodyText: string }>(
      'SELECT body_text AS "bodyText" FROM article_revisions WHERE article_slug = $1 AND id = $2',
      [slug, id],
    );
    return revision ?? { error: "This revision is no longer available. Reload the page." };
  } catch (error) {
    console.error("Article revision text lookup failed.", error);
    return { error: "The revision could not be loaded. Try again." };
  }
}
