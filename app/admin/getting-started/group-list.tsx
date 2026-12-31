"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Button, Chip } from "@heroui/react";
import { ArrowDownIcon, ArrowUpIcon } from "@heroicons/react/20/solid";
import { moveGettingStartedGroup, type MoveGettingStartedResult } from "@/lib/admin/getting-started-actions";
import { guideCount } from "@/lib/browse-links";
import { externalSite, gettingStartedHref } from "@/lib/getting-started";
import AdminFeedback, { SignInAgain } from "../admin-feedback";
import { adminStyles, adminTable } from "../admin-styles";
import { IconTooltip } from "../icon-tooltip";
import { AdminEditLink } from "../row-actions";
import DeleteGettingStartedGroup from "./delete-group";

/** What the list needs of a group. */
export type GroupRow = {
  id: string;
  slug: string;
  title: string;
  externalUrl: string | null;
  published: boolean;
  guideSlugs: string[];
  publishedGuideCount: number;
};

type Direction = "up" | "down";

/**
 * Whether readers see the group, and why not when they don't, as a HeroUI Chip like the other admin
 * lists' statuses: green when readers see it, amber when it's published but hidden, grey when not
 * published. The words say it, so colour is never the only cue.
 */
function visibility(group: GroupRow) {
  if (!group.published) return { label: "Not published", detail: "Hidden from readers", color: "default" } as const;
  if (group.externalUrl === null && group.publishedGuideCount === 0) {
    return { label: "Published, but hidden", detail: "None of its guides are published", color: "warning" } as const;
  }
  return { label: "Published", detail: null, color: "success" } as const;
}

/** The guides a page lists, saying how many readers don't see. */
function guidesLine(group: GroupRow) {
  const unlisted = group.guideSlugs.length - group.publishedGuideCount;
  return {
    label: guideCount(group.guideSlugs.length),
    detail: unlisted > 0 ? `${unlisted} not published, so not listed` : null,
  };
}

/**
 * The groups in the order the Getting started page shows them, with Move up and Move down on each.
 * A move saves at once and the server sends the list back in its new order; focus stays on the
 * button that was pressed, or moves to the other one when the group reaches an end, and a polite
 * announcement says where the group is now.
 */
export default function GroupList({ groups, canDelete }: { groups: GroupRow[]; canDelete: boolean }) {
  const [moving, startMove] = useTransition();
  const [announcement, setAnnouncement] = useState("");
  const [failure, setFailure] = useState<MoveGettingStartedResult | null>(null);
  const table = useRef<HTMLTableElement>(null);
  // Where focus goes once the reordered list has rendered: the moved group's button, once the group
  // is at `target` (counted from 1). A ref, since setting it needn't render.
  const pendingFocus = useRef<{ id: string; control: Direction; target: number } | null>(null);

  useEffect(() => {
    const focus = pendingFocus.current;
    if (!focus) return;
    const row = table.current?.querySelector<HTMLElement>(`[data-group-id="${CSS.escape(focus.id)}"]`);
    if (!row) return;
    const position = Number(row.dataset.position);
    // Wait for the list in the new order: until then the row is still where it was.
    if (position !== focus.target) return;
    pendingFocus.current = null;
    const preferred = row.querySelector<HTMLButtonElement>(`[data-control="${focus.control}"]:not(:disabled)`);
    (preferred ?? row.querySelector<HTMLButtonElement>("[data-control]:not(:disabled)"))?.focus();
  }, [groups, announcement]);

  function move(group: GroupRow, index: number, direction: Direction) {
    if (moving) return;
    startMove(async () => {
      // Set before the call: the reordered list can arrive before the call returns.
      pendingFocus.current = { id: group.id, control: direction, target: direction === "up" ? index : index + 2 };
      const result = await moveGettingStartedGroup(group.id, direction);
      if (result.error) {
        pendingFocus.current = null;
        setFailure(result);
        return;
      }
      setFailure(null);
      setAnnouncement(`Moved “${group.title}” to position ${result.position} of ${result.count}.`);
    });
  }

  return (
    <>
      {failure?.error && (
        <AdminFeedback status="danger" className="mb-4 max-w-3xl">
          {failure.error}
          <SignInAgain state={failure} retry="move it again" keepsChanges={false} />
        </AdminFeedback>
      )}
      <div className={adminStyles.directory}>
        {groups.length ? (
          <table ref={table} className={adminTable.table} aria-label="Getting started groups" aria-busy={moving}>
            <thead className={adminTable.head}>
              <tr>
                <th scope="col" className={`${adminTable.column} w-[38%] rounded-ss-xl`}>Group</th>
                <th scope="col" className={adminTable.column}>Lists</th>
                <th scope="col" className={adminTable.column}>Status</th>
                {/* Room for Move up, Move down and Edit, and Delete's label, on one line. */}
                <th scope="col" className={`${adminTable.column} w-56 rounded-se-xl`}>Actions</th>
              </tr>
            </thead>
            <tbody className={adminTable.body}>
              {groups.map((group, index) => {
                const isPage = group.externalUrl === null;
                const shown = visibility(group);
                const lists = isPage ? guidesLine(group) : null;
                const editHref = `/admin/getting-started/${group.id}`;
                return (
                  <tr key={group.id} data-group-id={group.id} data-position={index + 1} className={adminTable.row}>
                    <th scope="row" className={adminTable.name}>
                      <div className="grid min-w-0 gap-1">
                        <Link href={editHref} className={adminStyles.rowLink} prefetch={false}>{group.title}</Link>
                        <span className={adminStyles.rowDetail}>
                          {isPage ? `Page: ${gettingStartedHref(group.slug)}` : `Link to ${externalSite(group.externalUrl!)}`}
                        </span>
                      </div>
                    </th>
                    <td data-label="Lists" className={adminTable.cell}>
                      {lists ? (
                        <>
                          {lists.label}
                          {lists.detail && <span className={adminStyles.rowDetail}>{lists.detail}</span>}
                        </>
                      ) : (
                        // The site's name, not the whole address, which broke over several lines in a
                        // narrow column. The edit page has the address.
                        <>
                          External link
                          <span className={`${adminStyles.rowDetail} wrap-anywhere`}>{externalSite(group.externalUrl!)}</span>
                        </>
                      )}
                    </td>
                    <td data-label="Status" className={adminTable.cell}>
                      <Chip color={shown.color} variant="soft" size="sm">
                        <Chip.Label>{shown.label}</Chip.Label>
                      </Chip>
                      {shown.detail && <span className={adminStyles.rowDetail}>{shown.detail}</span>}
                    </td>
                    <td className={adminTable.actions}>
                      <div className={adminTable.actionList}>
                        <IconTooltip label="Move up">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            isIconOnly
                            data-control="up"
                            aria-label={`Move “${group.title}” up`}
                            className={`${adminStyles.rowAction} ${adminStyles.rowActionIcon}`}
                            isDisabled={index === 0}
                            onPress={() => move(group, index, "up")}
                          >
                            <ArrowUpIcon aria-hidden="true" />
                          </Button>
                        </IconTooltip>
                        <IconTooltip label="Move down">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            isIconOnly
                            data-control="down"
                            aria-label={`Move “${group.title}” down`}
                            className={`${adminStyles.rowAction} ${adminStyles.rowActionIcon}`}
                            isDisabled={index === groups.length - 1}
                            onPress={() => move(group, index, "down")}
                          >
                            <ArrowDownIcon aria-hidden="true" />
                          </Button>
                        </IconTooltip>
                        <AdminEditLink href={editHref} title={group.title} />
                        {canDelete && <DeleteGettingStartedGroup id={group.id} label={group.title} isPage={isPage} />}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className={adminStyles.emptyResults}>There are no groups. The Getting started page says nothing is listed yet.</p>
        )}
      </div>
      {/* A polite live region rather than role="status", which the page keeps for save messages. */}
      <p aria-live="polite" className="sr-only">{announcement}</p>
    </>
  );
}
