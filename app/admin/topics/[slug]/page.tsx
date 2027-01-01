import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@heroui/react";
import { listManagedTopics } from "@/lib/admin/topics";
import { topicUsedByTrash } from "@/lib/trash";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage, adminDetailsMetadata } from "../../shell";
import AdminFeedback from "../../admin-feedback";
import { adminStyles } from "../../admin-styles";
import { ClearNoticeQuery } from "../../clear-notice-query";
import TopicForm from "../editor";
import { DeleteTopic } from "../delete";

// The admin area's title, or the not-found page's for a topic that doesn't exist.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return adminDetailsMetadata("topics", undefined, async () => {
    const { slug } = await params;
    return (await listManagedTopics()).some((topic) => topic.slug === slug);
  });
}

export default function EditAdminTopic({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saved?: string | string[] }>;
}) {
  return (
    <AdminPage>
      <AdminGate section="topics" render={async (session) => {
        const [{ slug }, topics, query] = await Promise.all([params, listManagedTopics(), searchParams]);
        const topic = topics.find((candidate) => candidate.slug === slug);
        if (!topic) notFound();

        const hasArticles = topic.articleCount > 0;
        const hasChildren = topic.childCount > 0;
        const deleteBlocker = hasArticles && hasChildren ? "its articles and subtopics"
          : hasArticles ? "its articles"
          : hasChildren ? "its subtopics"
          : undefined;

        return (
          <>
            <AdminHeader title="Edit topic">
              <AdminBackLink section="topics" />
            </AdminHeader>
            {query.saved === "1" && <AdminFeedback status="success" className="mb-5 max-w-3xl">Topic saved.</AdminFeedback>}
            <ClearNoticeQuery names={["saved"]} />
            <div className="grid items-start gap-5 md:grid-cols-[minmax(0,48rem)_minmax(14rem,19rem)]">
              <TopicForm
                key={`${topic.slug}:${topic.updatedToken}`}
                topic={topic}
                parentTopics={hasChildren ? [] : topics.filter((candidate) => !candidate.parentSlug && candidate.slug !== topic.slug)}
              />
              <aside className={adminStyles.detailsPanel} aria-label="Topic usage">
                <h2>Topic usage</h2>
                <dl>
                  <div>
                    <dt>Articles assigned</dt>
                    <dd>{topic.articleCount}</dd>
                  </div>
                  {session.role === "admin" && topic.trashedCount > 0 && (
                    <div>
                      <dt>Articles in the trash</dt>
                      <dd>{topic.trashedCount}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Subtopics</dt>
                    <dd>{topic.childCount}</dd>
                  </div>
                </dl>
                {session.role === "admin" && (
                  deleteBlocker || topic.trashedCount > 0 ? (
                    <div className="mt-3.5 grid justify-items-start gap-2.5 border-t border-kb-line pt-3.5">
                      <Button type="button" variant="danger-soft" className="touch:h-11" isDisabled>Delete topic</Button>
                      {deleteBlocker && (
                        <p className="text-sm text-kb-muted">
                          Move or remove {deleteBlocker} before deleting this topic.{hasArticles && " Drafts count as articles."}
                        </p>
                      )}
                      {topic.trashedCount > 0 && (
                        <p className="text-sm text-kb-muted">
                          {topicUsedByTrash(topic.trashedCount)}{" "}
                          <Link href="/admin/trash" className={adminStyles.backLink} prefetch={false}>Open Trash</Link>
                        </p>
                      )}
                    </div>
                  ) : (
                    <DeleteTopic slug={topic.slug} title={topic.title} updatedToken={topic.updatedToken} />
                  )
                )}
              </aside>
            </div>
          </>
        );
      }} />
    </AdminPage>
  );
}
