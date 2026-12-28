import Link from "next/link";
import { feedbackReasons } from "@/lib/article-feedback";
import {
  FEEDBACK_MIN_SAMPLE,
  FEEDBACK_PER_ADDRESS_PER_ARTICLE,
  FEEDBACK_REPORT_DAYS,
  type ArticleFeedbackSummary,
} from "@/lib/data/article-feedback";
import { noViews, VIEW_REPORT_DAYS, type ArticleViewCounts } from "@/lib/data/article-views";
import { adminStyles, adminTable } from "./admin-styles";
import { ViewCount } from "./article-views";

/** Rows in the per-article table; the least helpful list is separate and always complete. */
const FEEDBACK_TABLE_LIMIT = 50;

function editorHref(slug: string) {
  return `/admin/articles/${encodeURIComponent(slug)}`;
}

function ArticleLink({ article }: { article: ArticleFeedbackSummary }) {
  return (
    <div className="grid gap-[0.2rem]">
      <Link href={editorHref(article.slug)} className={adminStyles.rowLink} prefetch={false}>
        {article.title}
      </Link>
      {!article.published && <span className={adminStyles.rowDetail}>Not published now</span>}
    </div>
  );
}

function answers(count: number) {
  return `${count} ${count === 1 ? "answer" : "answers"}`;
}

function readerDays(count: number) {
  return `${count} ${count === 1 ? "reader-day" : "reader-days"}`;
}

/** Reasons given with "No", most common first; answers without a reason are counted too. */
function ReasonBreakdown({ article }: { article: ArticleFeedbackSummary }) {
  const given = feedbackReasons
    .map(({ id, label }) => ({ id, label, count: article.reasons[id] }))
    .filter(({ count }) => count > 0)
    .sort((left, right) => right.count - left.count);
  const withoutReason = article.notHelpful - given.reduce((sum, { count }) => sum + count, 0);
  return (
    <ul className="m-0 grid list-none gap-0.5 p-0">
      {given.map(({ id, label, count }) => <li key={id}>{label}: {count}</li>)}
      {withoutReason > 0 && <li className="text-kb-muted">No reason given: {withoutReason}</li>}
    </ul>
  );
}

/**
 * "Was this article helpful?" answers on the admin dashboard, for every admin role, with each
 * article's anonymous views over the same period beside them, so a few answers can be read against
 * how many people saw the page. `feedback` or `views` is null when its counts couldn't be loaded.
 */
export default function ArticleFeedbackReport({
  feedback,
  views,
}: {
  feedback: { articles: ArticleFeedbackSummary[]; leastHelpful: ArticleFeedbackSummary[] } | null;
  views: Map<string, ArticleViewCounts> | null;
}) {
  const shown = feedback?.articles.slice(0, FEEDBACK_TABLE_LIMIT) ?? [];
  const viewsOf = (slug: string) => (views ? views.get(slug) ?? noViews : null);

  return (
    <section aria-labelledby="article-feedback-report" className="mt-10 grid gap-4">
      <div className="grid gap-1">
        <h2 id="article-feedback-report" className="text-xl font-[720] tracking-[-0.03em] text-kb-heading">Reader feedback</h2>
        <p className="max-w-3xl text-sm text-kb-muted">
          Answers to “Was this article helpful?” in the last {FEEDBACK_REPORT_DAYS} days. Each browser can answer once per
          article per day. Reader-days are the network addresses that answered each day, added up over the period:
          people who share a campus address count once a day, the same address answering on three days counts three
          times, and one address can add up to {FEEDBACK_PER_ADDRESS_PER_ARTICLE} answers a day. The least helpful list
          needs at least {FEEDBACK_MIN_SAMPLE} reader-days, which stops one address from listing an article in a single
          day. Treat it as a sign to check the article, not proof that {FEEDBACK_MIN_SAMPLE} different people found it
          unhelpful. Views are anonymous page views of the article in the same {VIEW_REPORT_DAYS} days, so a handful of
          answers can be weighed against how many people opened it. No names, addresses or comments are collected.
        </p>
      </div>

      {feedback === null ? (
        <p className={`${adminStyles.directory} ${adminStyles.emptyResults}`} role="status">Reader feedback couldn’t be loaded. Reload the page to try again.</p>
      ) : feedback.articles.length === 0 ? (
        <p className={`${adminStyles.directory} ${adminStyles.emptyResults}`}>No answers in the last {FEEDBACK_REPORT_DAYS} days.</p>
      ) : (
        <>
          <div className={adminStyles.directory}>
            <h3 className="border-b border-kb-line px-4 py-3 text-[0.9375rem] font-semibold text-kb-heading">Least helpful</h3>
            {feedback.leastHelpful.length ? (
              <table className={adminTable.table} aria-label="Least helpful articles">
                <thead className={adminTable.head}>
                  <tr>
                    <th scope="col" className={`${adminTable.column} w-[34%]`}>Article</th>
                    <th scope="col" className={adminTable.column}>Helpful</th>
                    <th scope="col" className={`${adminTable.column} w-[34%]`}>Why not</th>
                    <th scope="col" className={adminTable.column}>Views</th>
                  </tr>
                </thead>
                <tbody className={adminTable.body}>
                  {feedback.leastHelpful.map((article) => (
                    <tr key={article.slug} className={adminTable.row}>
                      <th scope="row" className={adminTable.name}><ArticleLink article={article} /></th>
                      <td data-label="Helpful" className={adminTable.cell}>
                        {article.helpfulPercent}%
                        <span className={adminStyles.rowDetail}>
                          {article.helpful} of {answers(article.total)} from {readerDays(article.readers)}
                        </span>
                      </td>
                      <td data-label="Why not" className={adminTable.cell}><ReasonBreakdown article={article} /></td>
                      <td data-label="Views" className={adminTable.cell}><ViewCount views={viewsOf(article.slug)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className={adminStyles.emptyResults}>
                No article has answers on at least {FEEDBACK_MIN_SAMPLE} reader-days including a “No” yet.
              </p>
            )}
          </div>

          <div className={adminStyles.directory}>
            <h3 className="border-b border-kb-line px-4 py-3 text-[0.9375rem] font-semibold text-kb-heading">All answers by article</h3>
            <table className={adminTable.table} aria-label="Reader feedback by article">
              <thead className={adminTable.head}>
                <tr>
                  <th scope="col" className={`${adminTable.column} w-[36%]`}>Article</th>
                  <th scope="col" className={adminTable.column}>Helpful</th>
                  <th scope="col" className={adminTable.column}>Yes</th>
                  <th scope="col" className={adminTable.column}>No</th>
                  <th scope="col" className={adminTable.column}>Reader-days</th>
                  <th scope="col" className={adminTable.column}>Views</th>
                </tr>
              </thead>
              <tbody className={adminTable.body}>
                {shown.map((article) => (
                  <tr key={article.slug} className={adminTable.row}>
                    <th scope="row" className={adminTable.name}><ArticleLink article={article} /></th>
                    <td data-label="Helpful" className={adminTable.cell}>{article.helpfulPercent}%</td>
                    <td data-label="Yes" className={adminTable.cell}>{article.helpful}</td>
                    <td data-label="No" className={adminTable.cell}>{article.notHelpful}</td>
                    <td data-label="Reader-days" className={adminTable.cell}>{article.readers}</td>
                    <td data-label="Views" className={adminTable.cell}><ViewCount views={viewsOf(article.slug)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {feedback.articles.length > shown.length && (
              <p className="border-t border-kb-line px-4 py-3 text-sm text-kb-muted">
                Showing the {shown.length} articles with the most answers, of {feedback.articles.length}.
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
