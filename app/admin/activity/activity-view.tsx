import Link from "next/link";
import { Button, Input } from "@heroui/react";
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
import AdminFeedback from "../admin-feedback";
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

// Open article, Only this article and the rest: links standing on their own under an event, 44px
// tall on phones and touch screens.
const eventLink = "inline-flex items-center font-semibold text-link underline underline-offset-4 touch:min-h-11 kb-focus";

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

// A plain GET form that works before scripts load, or without them: the text and date boxes are
// HeroUI's Input (a native input underneath), and Person and Action stay native selects, styled
// like the admin's other fields (adminStyles.field), since HeroUI's Select needs scripts to open.
// The fields are uncontrolled, and React doesn't apply a changed defaultValue to a select that's
// already on the page, so the fields are keyed on the filters: a link to other filters (Clear
// filters, Only this article, another page) replaces them with ones showing them. Only the fields:
// the Filter button and Clear filters stay, so a keyboard user who followed Clear filters keeps
// focus on it.
function ActivityFilterForm({ filters, people }: { filters: ActivityFilters; people: ActivityPerson[] }) {
  return (
    <form action="/admin/activity" method="get" aria-label="Filter activity" className="grid gap-3 border-b border-kb-line px-4 py-3.5 max-sm:p-3">
      <ActivityFilterFields key={filterFormKey(filters)} filters={filters} people={people} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" className="touch:h-11">Filter</Button>
        <Link href="/admin/activity" className={adminStyles.textAction} prefetch={false}>Clear filters</Link>
      </div>
    </form>
  );
}

function ActivityFilterFields({ filters, people }: { filters: ActivityFilters; people: ActivityPerson[] }) {
  const actorIsKnown = filters.actor === null || filters.actor === "system" || people.some(({ id }) => id === filters.actor);
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
          <Input id="activity-article" name="article" type="text" fullWidth defaultValue={filters.article ?? filters.invalidArticle ?? ""} maxLength={200} autoComplete="off" spellCheck={false} />
        </div>
        <div className={adminStyles.field}>
          <label htmlFor="activity-from">From</label>
          <Input id="activity-from" name="from" type="date" fullWidth defaultValue={filters.from ?? ""} />
        </div>
        <div className={adminStyles.field}>
          <label htmlFor="activity-to">To</label>
          <Input id="activity-to" name="to" type="date" fullWidth defaultValue={filters.to ?? ""} />
        </div>
      </div>
      {filters.topic && <input type="hidden" name="topic" value={filters.topic} />}
      {filters.alert && <input type="hidden" name="alert" value={filters.alert} />}
    </>
  );
}

// Differs whenever anything the form shows (or the page it's on) does, including an article URL
// slug that isn't valid, which the address keeps but activityHref leaves out.
function filterFormKey(filters: ActivityFilters) {
  return `${activityHref(filters)}#${filters.invalidArticle ?? ""}`;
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
        <span className="text-md text-kb-heading">{summary}</span>
        {/* A deleted getting started group's intro keeps its line breaks, and its link can be long. */}
        {detail && <span className={`${adminStyles.rowDetail} whitespace-pre-line wrap-anywhere`}>{detail}</span>}
        {(event.href || showArticleActivity) && (
          <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {event.href && entity && (
              <Link href={event.href} className={eventLink} prefetch={false}>
                Open {entity}<span className="sr-only">{`: ${event.entityLabel ?? event.entityId}`}</span>
              </Link>
            )}
            {showArticleActivity && event.articleSlug && (
              <Link
                href={activityHref({ ...filters, article: event.articleSlug, page: 1 })}
                className={eventLink}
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
        <AdminFeedback status="accent" className="mb-5 max-w-3xl">
          Showing activity for {scope}. <Link href={activityHref({ ...filters, topic: null, alert: null, page: 1 })} className={adminStyles.backLink} prefetch={false}>Show all activity</Link>
        </AdminFeedback>
      )}
      {filters.invalidArticle !== null && (
        <AdminFeedback status="warning" role="status" className="mb-5 max-w-3xl">
          That article URL slug isn’t valid, so showing all activity.
        </AdminFeedback>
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
            <Link href={activityHref({ ...filters, page: filters.page - 1 })} className={adminStyles.textAction} prefetch={false}>
              Newer activity
            </Link>
          )}
          <span className="text-kb-muted">Page {filters.page}</span>
          {hasMore && filters.page < AUDIT_MAX_PAGE && (
            <Link href={activityHref({ ...filters, page: filters.page + 1 })} className={adminStyles.textAction} prefetch={false}>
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
