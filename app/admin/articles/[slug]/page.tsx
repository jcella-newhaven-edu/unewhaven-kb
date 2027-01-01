import Link from "next/link";
import { notFound } from "next/navigation";
import {
  articleRevisionListLimit,
  getAdminArticle,
  latestArticleEdit,
  listAdminTopics,
  listArticleOwners,
  listArticleRevisions,
  listRelatedGuideOptions,
  type AdminArticle,
  type AdminTopic,
  type ArticleRevision,
} from "@/lib/admin/articles";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage, adminDetailsMetadata } from "../../shell";
import AdminArticleForm from "../editor";
import ArticleRevisions from "../revision-history";
import { adminStyles as styles } from "../../admin-styles";
import SiteTime from "../../site-time";
import { TRASH_RETENTION_DAYS } from "@/lib/trash";
import AdminFeedback from "../../admin-feedback";
import { ClearNoticeQuery } from "../../clear-notice-query";

function ArticleHistory({ article, topics, guideTitles, revisions, hasOlderRevisions, showAttribution }: {
  article: AdminArticle;
  topics: AdminTopic[];
  guideTitles: ReadonlyMap<string, string>;
  revisions: ArticleRevision[];
  hasOlderRevisions: boolean;
  showAttribution: boolean;
}) {
  const { slug, title, summary, topicSlug, topicSlugs, bodyText, keywords, relatedSlugs, audience } = article.workingDraft ?? article;
  const { edited, editorName } = latestArticleEdit(article);

  return (
    <section className={styles.detailsPanel} aria-label="Article history">
      <h2>Article history</h2>
      <dl>
        {showAttribution && (
          <div>
            <dt>Author</dt>
            <dd>{article.authorName ?? "Not recorded"}</dd>
          </div>
        )}
        <div>
          <dt>First published</dt>
          <dd>
            {article.publishedAt
              ? <SiteTime date={article.publishedAt} />
              : "Not recorded"}
          </dd>
        </div>
        <div>
          <dt>Last edited</dt>
          <dd><SiteTime date={edited} /></dd>
        </div>
        {showAttribution && (
          <div>
            <dt>Last edited by</dt>
            <dd>{editorName ?? "Not recorded"}</dd>
          </div>
        )}
      </dl>
      {showAttribution && (
        // The audit log is for administrators only, like the attribution above.
        <p className="mt-3">
          <Link
            href={`/admin/activity?${new URLSearchParams({ article: article.slug })}`}
            className={styles.textAction}
            prefetch={false}
          >
            Activity for this article
          </Link>
        </p>
      )}
      <ArticleRevisions
        current={{
          slug, title, summary, topicSlug, topicSlugs, bodyText, keywords, relatedSlugs, audience,
          published: article.published && !article.workingDraft,
        }}
        revisions={revisions}
        hasOlder={hasOlderRevisions}
        limit={articleRevisionListLimit}
        topics={topics}
        guideTitles={guideTitles}
        version={{
          slug: article.slug,
          updatedToken: article.updatedToken,
          draftToken: article.workingDraft?.updatedToken ?? "",
          published: article.published,
        }}
        showAttribution={showAttribution}
      />
    </section>
  );
}

// The admin area's title, or the not-found page's for an article that doesn't exist.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return adminDetailsMetadata("articles", undefined, async () => getAdminArticle((await params).slug));
}

export default function EditAdminArticle({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saved?: string | string[] }>;
}) {
  return (
    <AdminPage>
      <AdminGate section="articles" render={async (session) => {
        const { slug } = await params;
        const [article, topics, owners, { revisions, hasOlder }, query] = await Promise.all([
          getAdminArticle(slug), listAdminTopics(), listArticleOwners(slug), listArticleRevisions(slug), searchParams,
        ]);
        if (!article) notFound();
        if ("trashed" in article) {
          // A trashed article can't be edited; every action refuses it too.
          return (
            <>
              <AdminHeader title="Article in the trash">
                <AdminBackLink section="articles" />
              </AdminHeader>
              <AdminFeedback status="warning" className="max-w-3xl">
                <strong>{article.title}</strong> is in the trash, so it can’t be edited.{" "}
                {session.role === "admin" ? (
                  <>
                    Restore it from{" "}
                    <Link href="/admin/trash" className={styles.backLink} prefetch={false}>Trash</Link>{" "}
                    to edit it again. Articles are deleted permanently {TRASH_RETENTION_DAYS} days after they are moved there.
                  </>
                ) : (
                  <>Ask an administrator to restore it from Trash. Articles are deleted permanently {TRASH_RETENTION_DAYS} days after they are moved there.</>
                )}
              </AdminFeedback>
            </>
          );
        }

        // Every article the live version, working draft and shown revisions pick, so the editor and
        // history can name them, trashed ones included.
        const picked = [...new Set([
          ...article.relatedSlugs, ...article.workingDraft?.relatedSlugs ?? [], ...revisions.flatMap(({ relatedSlugs }) => relatedSlugs),
        ])];
        const relatedOptions = await listRelatedGuideOptions(picked);
        const guideTitles = new Map(relatedOptions.map(({ slug: related, title }) => [related, title]));

        return (
          <>
            <AdminHeader title="Edit article">
              <AdminBackLink section="articles" />
            </AdminHeader>
            <AdminArticleForm
              key={`${article.slug}:${article.updatedToken}:${article.workingDraft?.updatedToken ?? ""}:${article.reviewToken}:${article.reviewRequest?.token ?? ""}`}
              role={session.role}
              article={{
                slug: article.slug,
                title: article.title,
                summary: article.summary,
                topicSlug: article.topicSlug,
                topicSlugs: article.topicSlugs,
                published: article.published,
                updatedToken: article.updatedToken,
                body: article.body,
                keywords: article.keywords,
                relatedSlugs: article.relatedSlugs,
                audience: article.audience,
                workingDraft: article.workingDraft,
                ownerId: article.ownerId,
                reviewDueOn: article.reviewDueOn,
                reviewToken: article.reviewToken,
                lastReviewedAt: article.lastReviewedAt,
                lastReviewerName: article.lastReviewerName,
                reviewRequest: article.reviewRequest,
                workingDraftMine: article.workingDraftMine,
              }}
              topics={topics}
              owners={owners}
              relatedOptions={relatedOptions}
              history={
                <ArticleHistory
                  article={article}
                  topics={topics}
                  guideTitles={guideTitles}
                  revisions={revisions}
                  hasOlderRevisions={hasOlder}
                  showAttribution={session.role === "admin"}
                />
              }
              saved={typeof query.saved === "string" ? query.saved : undefined}
              canTrash={session.role === "admin"}
            />
            <ClearNoticeQuery names={["saved"]} />
          </>
        );
      }} />
    </AdminPage>
  );
}
