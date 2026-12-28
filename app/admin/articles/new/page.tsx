import Link from "next/link";
import { listAdminTopics, listArticleOwners, listRelatedGuideOptions } from "@/lib/admin/articles";
import { canPublish } from "@/lib/admin/roles";
import AdminFeedback from "../../admin-feedback";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage } from "../../shell";
import AdminArticleForm from "../editor";
import { adminStyles as styles } from "../../admin-styles";

export default function NewAdminArticle() {
  return (
    <AdminPage>
      <AdminGate section="articles" render={async (session) => {
        const [topics, owners, relatedOptions] = await Promise.all([listAdminTopics(), listArticleOwners(), listRelatedGuideOptions()]);
        return (
          <>
            <AdminHeader title="New article">
              <AdminBackLink section="articles" />
            </AdminHeader>
            {topics.length
              ? <AdminArticleForm role={session.role} topics={topics} owners={owners} relatedOptions={relatedOptions} />
              : (
                <AdminFeedback status="warning" className="max-w-3xl">
                  {canPublish(session.role) ? (
                    <>
                      <Link href="/admin/topics/new" className={styles.backLink} prefetch={false}>Create a topic</Link>
                      {" before adding an article."}
                    </>
                  ) : "Ask an editor or administrator to create a topic before adding an article."}
                </AdminFeedback>
              )}
          </>
        );
      }} />
    </AdminPage>
  );
}
