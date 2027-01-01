import { cache } from "react";
import { Chip } from "@heroui/react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { adminArticleHref } from "@/lib/admin-links";
import { getManagedUser, type ManagedUserArticle } from "@/lib/admin/users";
import { adminStyles, adminTable } from "../../admin-styles";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage, adminDetailsMetadata } from "../../shell";
import { UserDate, UserRole } from "../account-display";

// Once per request: the tab title and the page look the account up alike.
const findUser = cache(getManagedUser);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return adminDetailsMetadata("users", "User details", async () => findUser((await params).id));
}

function ArticleActivity({ articles }: { articles: ManagedUserArticle[] }) {
  return (
    <section aria-labelledby="user-article-activity">
      <h2 id="user-article-activity" className="mb-1 text-lg font-semibold text-kb-heading">Article activity</h2>
      <p className="mb-4 text-sm text-kb-muted">Articles this user authored or most recently edited.</p>
      <div className={adminStyles.directory}>
        {articles.length ? (
          <table className={adminTable.table} aria-labelledby="user-article-activity">
            <thead className={adminTable.head}>
              <tr>
                <th scope="col" className={`${adminTable.column} w-[30%] rounded-ss-xl`}>Article</th>
                <th scope="col" className={`${adminTable.column} w-[13%]`}>Status</th>
                <th scope="col" className={`${adminTable.column} w-[19%]`}>Contribution</th>
                <th scope="col" className={adminTable.column}>First published</th>
                <th scope="col" className={`${adminTable.column} rounded-se-xl`}>Last edited</th>
              </tr>
            </thead>
            <tbody className={adminTable.body}>
              {articles.map((article) => (
                <tr key={article.slug} className={adminTable.row}>
                  <th scope="row" className={adminTable.name}>
                    <Link
                      href={adminArticleHref(article.slug)}
                      className={adminStyles.rowLink}
                      prefetch={false}
                    >
                      {article.title}
                    </Link>
                  </th>
                  <td data-label="Status" className={adminTable.cell}>
                    <Chip color={article.published ? "success" : "default"} variant="soft" size="sm">
                      <Chip.Label>{article.published ? "Published" : "Draft"}</Chip.Label>
                    </Chip>
                  </td>
                  <td data-label="Contribution" className={adminTable.cell}>
                    <div className="flex flex-wrap gap-1.5">
                      {article.isAuthor && <Chip variant="soft" size="sm"><Chip.Label>Author</Chip.Label></Chip>}
                      {article.isLastEditor && <Chip variant="soft" size="sm"><Chip.Label>Latest editor</Chip.Label></Chip>}
                    </div>
                  </td>
                  <td data-label="First published" className={`${adminTable.cell} ${adminTable.phoneHidden}`}>
                    {article.publishedAt ? <UserDate value={article.publishedAt} /> : <span className={adminStyles.rowDetail}>Not recorded</span>}
                  </td>
                  <td data-label="Last edited" className={adminTable.cell}><UserDate value={article.updated} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className={adminStyles.emptyResults}>No articles list this user as author or latest editor.</p>
        )}
      </div>
    </section>
  );
}

export default function AdminUserDetails({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AdminPage>
      <AdminGate section="users" render={async () => {
        const account = await findUser((await params).id);
        if (!account) notFound();
        const { user, articles } = account;

        return (
          <>
            <AdminHeader title={user.displayName}>
              <AdminBackLink section="users" />
            </AdminHeader>

            <div className="grid gap-5">
              <section className={adminStyles.detailsPanel} aria-label="Account details">
                <h2>Account details</h2>
                <dl className="grid-cols-1 phone:grid-cols-2 table:grid-cols-4">
                  <div>
                    <dt>Email</dt>
                    <dd>{user.email ?? "Not recorded"}</dd>
                  </div>
                  <div>
                    <dt>Role</dt>
                    <dd><UserRole role={user.role} /></dd>
                  </div>
                  <div>
                    <dt>First signed in</dt>
                    <dd><UserDate value={user.createdAt} /></dd>
                  </div>
                  <div>
                    <dt>Last signed in</dt>
                    <dd><UserDate value={user.lastLoginAt} /></dd>
                  </div>
                </dl>
              </section>
              <ArticleActivity articles={articles} />
            </div>
          </>
        );
      }} />
    </AdminPage>
  );
}
