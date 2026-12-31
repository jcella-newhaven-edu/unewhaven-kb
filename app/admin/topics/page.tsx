import type { CSSProperties } from "react";
import Link from "next/link";
import { ArrowTurnDownRightIcon } from "@heroicons/react/20/solid";
import TopicIcon from "@/components/TopicIcon";
import { adminTopicHref } from "@/lib/admin-links";
import { listManagedTopics, type ManagedTopic } from "@/lib/admin/topics";
import { topicUsedByTrash } from "@/lib/trash";
import { AdminCreateLink, AdminGate, AdminHeader, AdminPage } from "../shell";
import AdminFeedback from "../admin-feedback";
import { adminStyles, adminTable } from "../admin-styles";
import { AdminEditLink } from "../row-actions";
import { ClearNoticeQuery } from "../clear-notice-query";
import {
  compareSortValues,
  MobileSort,
  nextSort,
  parseSort,
  SortHeader,
  type SortColumn,
  type SortState,
} from "../table-sort";
import { DeleteTopic } from "./delete";
import { topicTree } from "./topic-tree";

type TopicSortKey = "title" | "parent" | "articles" | "subtopics" | "order";

const columns = [
  { key: "title", label: "Topic", className: "rounded-ss-xl" },
  { key: "parent", label: "Parent topic", className: "w-[18%]" },
  { key: "articles", label: "Articles", className: "w-[15%]" },
  { key: "subtopics", label: "Subtopics", className: "w-[15%]" },
  { key: "order", label: "Sort order", className: "w-[13%]" },
] as const satisfies readonly (SortColumn<TopicSortKey> & { className: string })[];

const topicSortValue: Record<TopicSortKey, (topic: ManagedTopic) => string | number> = {
  title: (topic) => topic.title,
  parent: (topic) => topic.parentTitle || topic.parentSlug || "",
  articles: (topic) => topic.articleCount,
  subtopics: (topic) => topic.childCount,
  order: (topic) => topic.sortOrder,
};

// Sort order ascending, the default, shows the topics as a tree: subtopics under their parent,
// ordered by sort order within each level. Any other sort is a flat list.
const treeSort: SortState<TopicSortKey> = { key: "order", direction: "asc" };

function isTreeSort(sort: SortState<TopicSortKey>) {
  return sort.key === treeSort.key && sort.direction === treeSort.direction;
}

function topicsHref(sort: SortState<TopicSortKey>) {
  return isTreeSort(sort) ? "/admin/topics" : `/admin/topics?${new URLSearchParams({ sort: sort.key, dir: sort.direction })}`;
}

function topicDeleteBlocker(topic: ManagedTopic) {
  if (topic.articleCount && topic.childCount) return "Move or remove its articles and subtopics first.";
  if (topic.articleCount) return "Move or remove its articles first.";
  if (topic.childCount) return "Move or remove its subtopics first.";
  if (topic.trashedCount) return topicUsedByTrash(topic.trashedCount);
  return undefined;
}

export default function AdminTopics({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string | string[]; sort?: string | string[]; dir?: string | string[] }>;
}) {
  return (
    <AdminPage>
      <AdminGate section="topics" render={async (session) => {
        const [topics, query] = await Promise.all([listManagedTopics(), searchParams]);
        const sort = parseSort<TopicSortKey>(query, columns, treeSort);
        const tree = isTreeSort(sort);
        const value = topicSortValue[sort.key];
        const rows = tree
          ? topicTree(topics)
          : topics.toSorted((a, b) => compareSortValues(value(a), value(b), sort.direction)).map((topic) => ({ topic, depth: 0 }));
        // Phone cards leave these out unless the flat list is sorted by them.
        const phoneHidden = (key: TopicSortKey) => (!tree && sort.key === key ? "" : adminTable.phoneHidden);

        return (
          <>
            <AdminHeader title="Topics" actions={<AdminCreateLink href="/admin/topics/new" label="New topic" />} />
            {query.deleted === "1" && <AdminFeedback status="success" className="mb-5 max-w-3xl">Topic deleted.</AdminFeedback>}
            <ClearNoticeQuery names={["deleted"]} />

            <div className={adminStyles.directory}>
              {topics.length ? (
                <>
                  <MobileSort columns={columns} active={sort} hrefFor={topicsHref} />
                  <table className={adminTable.table} aria-label="Topics">
                    <thead className={adminTable.head}>
                      <tr>
                        {columns.map((column) => (
                          <SortHeader
                            key={column.key}
                            column={column}
                            active={sort}
                            href={topicsHref(nextSort(column, sort))}
                            className={column.className}
                          />
                        ))}
                        <th scope="col" className={`${adminTable.column} w-28 rounded-se-xl`}>Actions</th>
                      </tr>
                    </thead>
                    <tbody className={adminTable.body}>
                      {rows.map(({ topic, depth }) => {
                        const editHref = adminTopicHref(topic.slug);
                        // Indented 1.75rem a level, at most three levels, on the whole phone card.
                        const indent = { "--topic-depth": Math.min(depth, 3) } as CSSProperties;
                        return (
                          <tr
                            key={topic.slug}
                            className={`${adminTable.row} ${depth ? "max-table:ps-[calc(1rem+var(--topic-depth)*1.75rem)]" : ""}`}
                            style={depth ? indent : undefined}
                          >
                            <th scope="row" className={adminTable.name}>
                              <div className={`flex items-start gap-2.5 ${depth ? "table:ps-[calc(var(--topic-depth)*1.75rem)]" : ""}`}>
                                {/* The Parent topic column names the parent for screen readers. */}
                                {depth > 0 && <ArrowTurnDownRightIcon aria-hidden="true" className="-ms-6.5 mt-2 size-4 shrink-0 text-kb-muted" />}
                                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-kb-highlight text-kb-heading">
                                  <TopicIcon icon={topic.icon} drawing="mini" className="size-4.5" />
                                </span>
                                <div className="grid min-w-0 gap-1">
                                  <Link href={editHref} className={adminStyles.rowLink} prefetch={false}>{topic.title}</Link>
                                  {topic.description && <span className={adminStyles.rowDetail}>{topic.description}</span>}
                                </div>
                              </div>
                            </th>
                            <td data-label="Parent topic" className={adminTable.cell}>
                              {topic.parentSlug ? topic.parentTitle || topic.parentSlug : <span className={adminStyles.rowDetail}>Top level</span>}
                            </td>
                            <td data-label="Articles" className={adminTable.cell}>{topic.articleCount}</td>
                            <td data-label="Subtopics" className={`${adminTable.cell} ${phoneHidden("subtopics")}`}>{topic.childCount}</td>
                            <td data-label="Sort order" className={`${adminTable.cell} ${phoneHidden("order")}`}>{topic.sortOrder}</td>
                            <td className={adminTable.actions}>
                              <div className={adminTable.actionList}>
                                <AdminEditLink href={editHref} title={topic.title} />
                                {session.role === "admin" && (
                                  <DeleteTopic
                                    slug={topic.slug}
                                    title={topic.title}
                                    updatedToken={topic.updatedToken}
                                    compact
                                    blockedReason={topicDeleteBlocker(topic)}
                                  />
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              ) : (
                <p className={adminStyles.emptyResults}>No topics yet.</p>
              )}
            </div>
          </>
        );
      }} />
    </AdminPage>
  );
}
