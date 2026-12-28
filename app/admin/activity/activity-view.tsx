import Link from "next/link";
import { roleLabel } from "@/lib/admin/roles";
import type { ActivityEvent, ActivityPerson } from "@/lib/data/audit-log";
import {
  activityHref,
  AUDIT_MAX_PAGE,
  AUDIT_RETENTION_DAYS,
  auditActions,
  describeAuditEvent,
  type ActivityFilters,
} from "@/lib/audit-events";
import { adminStyles, adminTable } from "../admin-styles";
import SiteTime from "../site-time";

const entityNames: Record<string, string> = {
  article: "article",
  topic: "topic",
  alert: "alert",
  account: "user",
  synonym: "synonym group",
  getting_started: "getting started group",
};

const input = "min-h-10 min-w-0 w-full rounded-field border border-field-border bg-field px-3 py-2 text-sm text-kb-heading touch:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const secondaryButton = "inline-flex min-h-10 items-center justify-center rounded-lg border border-kb-line bg-kb-panel px-3.5 py-2 text-sm font-semibold text-kb-heading hover:bg-kb-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

function Actor({ event }: { event: ActivityEvent }) {
  if (event.actorName === null) {
    return (
      <>
        System
        <span className={adminStyles.rowDetail}>Done by the knowledge base itself</span>
      </>
    );
  }
  const role = event.actorRole && roleLabel(event.actorRole);
  return (
    <>
      {event.actorName}
      {role && <span className={adminStyles.rowDetail}>{role}</span>}
      {event.actorId === null && <span className={adminStyles.rowDetail}>(account removed)</span>}
    </>
  );
}

function ActivityFilterForm({ filters, people }: { filters: ActivityFilters; people: ActivityPerson[] }) {
  const actorIsKnown = filters.actor === null || filters.actor === "system" || people.some(({ id }) => id === filters.actor);
  return (
    <form action="/admin/activity" method="get" aria-label="Filter activity" className="grid gap-3 border-b border-kb-line px-4 py-3.5 max-[42rem]:p-3">
      <div className="grid grid-cols-1 gap-3 min-[42rem]:grid-cols-2 min-[64rem]:grid-cols-5">
        <div className={adminStyles.field}>
          <label htmlFor="activity-actor">Person</label>
          <select id="activity-actor" name="actor" defaultValue={filters.actor ?? ""}>
            <option value="">Everyone</option>
            <option value="system">System</option>
            {people.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            {!actorIsKnown && filters.actor && <option value={filters.actor}>Removed account</option>}
          </select>
        </div>
        <div className={adminStyles.field}>
          <label htmlFor="activity-action">Action</label>
          <select id="activity-action" name="action" defaultValue={filters.action ?? ""}>
            <option value="">All actions</option>
            {Object.entries(auditActions).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        <div className={adminStyles.field}>
          <label htmlFor="activity-article">Article URL slug</label>
          <input id="activity-article" name="article" type="text" className={input} defaultValue={filters.article ?? filters.invalidArticle ?? ""} maxLength={200} autoComplete="off" spellCheck={false} />
        </div>
        <div className={adminStyles.field}>
          <label htmlFor="activity-from">From</label>
          <input id="activity-from" name="from" type="date" className={input} defaultValue={filters.from ?? ""} />
        </div>
        <div className={adminStyles.field}>
          <label htmlFor="activity-to">To</label>
          <input id="activity-to" name="to" type="date" className={input} defaultValue={filters.to ?? ""} />
        </div>
      </div>
      {filters.topic && <input type="hidden" name="topic" value={filters.topic} />}
      {filters.alert && <input type="hidden" name="alert" value={filters.alert} />}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={secondaryButton}>Filter</button>
        <Link href="/admin/activity" className={adminStyles.backLink} prefetch={false}>Clear filters</Link>
      </div>
    </form>
  );
}

function ActivityRow({ event, filters }: { event: ActivityEvent; filters: ActivityFilters }) {
  const { summary, detail } = describeAuditEvent(event);
  const entity = entityNames[event.entityType];
  const showArticleActivity = event.articleSlug !== null && event.articleSlug !== filters.article;
  return (
    <tr className={adminTable.row}>
      <td data-label="When" className={adminTable.cell}>
        <SiteTime date={event.occurredAt} />
        {event.lastOccurredAt && (
          <span className={adminStyles.rowDetail}>Last save <SiteTime date={event.lastOccurredAt} /></span>
        )}
      </td>
      <td data-label="Who" className={adminTable.cell}><Actor event={event} /></td>
      <th scope="row" className={`${adminTable.name} font-normal`}>
        <span className="text-[0.9375rem] text-kb-heading">{summary}</span>
        {/* A deleted getting started group's intro keeps its line breaks, and its link can be long. */}
        {detail && <span className={`${adminStyles.rowDetail} whitespace-pre-line wrap-anywhere`}>{detail}</span>}
        {(event.href || showArticleActivity) && (
          <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]">
            {event.href && entity && (
              <Link href={event.href} className="font-semibold text-link underline underline-offset-4" prefetch={false}>
                Open {entity}<span className="sr-only">{`: ${event.entityLabel ?? event.entityId}`}</span>
              </Link>
            )}
            {showArticleActivity && event.articleSlug && (
              <Link
                href={activityHref({ ...filters, article: event.articleSlug, page: 1 })}
                className="font-semibold text-link underline underline-offset-4"
                prefetch={false}
              >
                Only this article<span className="sr-only">{`: ${event.entityLabel ?? event.articleSlug}`}</span>
              </Link>
            )}
          </span>
        )}
      </th>
    </tr>
  );
}

export function ActivityView({
  filters,
  events,
  hasMore,
  people,
}: {
  filters: ActivityFilters;
  events: ActivityEvent[];
  hasMore: boolean;
  people: ActivityPerson[];
}) {
  const filtered = Boolean(filters.actor || filters.action || filters.article || filters.topic || filters.alert || filters.from || filters.to);
  const scope = filters.topic ? `topic “${filters.topic}”` : filters.alert ? "one service alert" : null;
  return (
    <>
      <p className="mb-4 max-w-3xl text-sm text-kb-muted">
        Who changed what in the admin area, newest first. Times are Eastern Time. Activity is kept for {AUDIT_RETENTION_DAYS} days;
        only administrators can see it. Views, searches and failed attempts are not recorded.
      </p>
      {scope && (
        <p className={adminStyles.notice} role="status">
          Showing activity for {scope}. <Link href={activityHref({ ...filters, topic: null, alert: null, page: 1 })} className="text-link underline underline-offset-4" prefetch={false}>Show all activity</Link>
        </p>
      )}
      {filters.invalidArticle !== null && (
        <p className={adminStyles.notice} role="status">
          That article URL slug isn’t valid, so showing all activity.
        </p>
      )}
      <div className={adminStyles.directory}>
        <ActivityFilterForm filters={filters} people={people} />
        {events.length ? (
          <table className={adminTable.table}>
            <caption className="sr-only">
              Activity, newest first{filtered ? ", filtered" : ""}, page {filters.page}
            </caption>
            <thead className={adminTable.head}>
              <tr>
                <th scope="col" className={`${adminTable.column} w-[22%]`}>When</th>
                <th scope="col" className={`${adminTable.column} w-[20%]`}>Who</th>
                <th scope="col" className={adminTable.column}>What</th>
              </tr>
            </thead>
            <tbody className={adminTable.body}>
              {events.map((event) => <ActivityRow key={event.id} event={event} filters={filters} />)}
            </tbody>
          </table>
        ) : (
          <p className={adminStyles.emptyResults}>
            {filtered || filters.page > 1 ? "No activity matches these filters." : "No activity has been recorded yet."}
          </p>
        )}
      </div>
      {(filters.page > 1 || hasMore) && (
        <nav aria-label="Activity pages" className="mt-4 flex flex-wrap items-center gap-4 text-sm">
          {filters.page > 1 && (
            <Link href={activityHref({ ...filters, page: filters.page - 1 })} className={adminStyles.backLink} prefetch={false}>
              Newer activity
            </Link>
          )}
          <span className="text-kb-muted">Page {filters.page}</span>
          {hasMore && filters.page < AUDIT_MAX_PAGE && (
            <Link href={activityHref({ ...filters, page: filters.page + 1 })} className={adminStyles.backLink} prefetch={false}>
              Older activity
            </Link>
          )}
          {hasMore && filters.page >= AUDIT_MAX_PAGE && (
            <span className="text-kb-muted">This is the last page shown. Narrow the dates or other filters to see older activity.</span>
          )}
        </nav>
      )}
    </>
  );
}
