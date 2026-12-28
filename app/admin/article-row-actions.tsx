"use client";

import { useRef, useState, type Key } from "react";
import { Button, Dropdown, Separator } from "@heroui/react";
import { CheckBadgeIcon, DocumentDuplicateIcon, EllipsisHorizontalIcon, GlobeAltIcon, PencilSquareIcon, TrashIcon } from "@heroicons/react/24/outline";
import { Link } from "react-aria-components/Link";
import { adminStyles, adminTable } from "./admin-styles";
import DuplicateArticle from "./articles/duplicate-article";
import MarkReviewed from "./articles/mark-reviewed";
import { MoveToTrash } from "./articles/move-to-trash";
import { RowActionTooltip } from "./row-actions";

type Dialog = "review" | "duplicate" | "trash";

export type ArticleRowActionsProps = {
  slug: string;
  title: string;
  /** The working draft's title when there is one: the version Duplicate copies. */
  sourceTitle: string;
  published: boolean;
  updatedToken: string;
  reviewToken: string;
  draftToken: string;
  /** The list's filters, so Mark reviewed comes back to the same list. */
  returnQuery: string;
  /** Editors and administrators (canPublish). */
  canReview: boolean;
  /** Administrators only. */
  canTrash: boolean;
};

/**
 * An Articles dashboard row's actions: a visible Edit link and a More actions menu with the rest,
 * in this order: Mark reviewed (editors and administrators), Duplicate (everyone), View live page
 * (published articles), then Move to trash (administrators), set apart and in red. A menu item
 * opens the same dialog the action always had, with its own confirmation, pending state and
 * errors; when the dialog closes, focus goes back to the More actions button.
 */
export function ArticleRowActions({
  slug,
  title,
  sourceTitle,
  published,
  updatedToken,
  reviewToken,
  draftToken,
  returnQuery,
  canReview,
  canTrash,
}: ArticleRowActionsProps) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const editHref = `/admin/articles/${encodeURIComponent(slug)}`;
  const liveHref = `/articles/${encodeURIComponent(slug)}`;

  const openChange = (name: Dialog) => (open: boolean) => {
    setDialog(open ? name : null);
    // The menu item that opened the dialog has gone, so focus can fall to the page. Only then is it
    // moved, so it never pulls focus from wherever it has gone since.
    if (!open) {
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body) trigger.current?.focus();
      });
    }
  };

  function onAction(key: Key) {
    if (key === "review" || key === "duplicate" || key === "trash") setDialog(key);
  }

  // 44px tall on phones and touch screens. Move to trash is red in danger-soft-foreground, which is
  // at least 4.7:1 on the menu and its hover tint in both themes (HeroUI's --danger isn't); its
  // label and icon say what it does, so colour isn't the only cue.
  const item = "gap-2.5 max-[52rem]:min-h-11 pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0";

  return (
    <div className={adminTable.actionList}>
      {/* The visible label starts the name, which says which article it edits. */}
      <Link
        href={editHref}
        aria-label={`Edit ${title}`}
        className={`${adminStyles.rowAction} ${adminStyles.rowActionText} ${adminStyles.rowActionLinkFocus}`}
      >
        <PencilSquareIcon aria-hidden="true" />
        Edit
      </Link>
      <Dropdown>
        <RowActionTooltip label="More actions">
          <Button
            ref={trigger}
            type="button"
            variant="outline"
            size="sm"
            isIconOnly
            aria-label={`More actions for ${title}`}
            className={`${adminStyles.rowAction} ${adminStyles.rowActionIcon}`}
          >
            <EllipsisHorizontalIcon aria-hidden="true" />
          </Button>
        </RowActionTooltip>
        <Dropdown.Popover placement="bottom end" className="min-w-48">
          {/* Named by its button: "More actions for …". */}
          <Dropdown.Menu onAction={onAction}>
            {canReview ? (
              <Dropdown.Item id="review" textValue="Mark reviewed" className={item}>
                <CheckBadgeIcon aria-hidden="true" />
                Mark reviewed
              </Dropdown.Item>
            ) : null}
            <Dropdown.Item id="duplicate" textValue="Duplicate" className={item}>
              <DocumentDuplicateIcon aria-hidden="true" />
              Duplicate
            </Dropdown.Item>
            {published ? (
              <Dropdown.Item id="live" href={liveHref} textValue="View live page" className={item}>
                <GlobeAltIcon aria-hidden="true" />
                View live page
              </Dropdown.Item>
            ) : null}
            {canTrash ? <Separator className="my-1" /> : null}
            {canTrash ? (
              <Dropdown.Item id="trash" variant="danger" textValue="Move to trash" className={`${item} text-danger-soft-foreground`}>
                <TrashIcon aria-hidden="true" />
                Move to trash
              </Dropdown.Item>
            ) : null}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {canReview && (
        <MarkReviewed
          key={reviewToken}
          slug={slug}
          title={title}
          updatedToken={updatedToken}
          reviewToken={reviewToken}
          returnQuery={returnQuery}
          isOpen={dialog === "review"}
          onOpenChange={openChange("review")}
        />
      )}
      <DuplicateArticle
        slug={slug}
        title={title}
        sourceTitle={sourceTitle}
        published={published}
        updatedToken={updatedToken}
        draftToken={draftToken}
        isOpen={dialog === "duplicate"}
        onOpenChange={openChange("duplicate")}
      />
      {canTrash && (
        <MoveToTrash
          slug={slug}
          title={title}
          updatedToken={updatedToken}
          draftToken={draftToken}
          isOpen={dialog === "trash"}
          onOpenChange={openChange("trash")}
        />
      )}
    </div>
  );
}


