"use client";

import type { ReactNode, Ref } from "react";
import { Chip } from "@heroui/react";
import Link from "next/link";
import SiteTime from "../site-time";
import AdminFeedback from "../admin-feedback";
import { adminStyles as styles } from "../admin-styles";
import { fieldHint, sideCard } from "./article-settings";

/**
 * The buttons in the Publication card, full-width HeroUI buttons in a column up to 24rem wide: the
 * main action (Save) on its own row, then Review and publish and Preview, side by side where the
 * column is wide enough for both and one to a row in the narrow side column and on phones, then
 * Cancel as a link. Each is 44px tall on phones and touch screens.
 */
export const publicationActions = "@container grid max-w-sm gap-2 touch:*:min-h-11 [&>button]:w-full";
export const publicationPair = "grid gap-2 @sm:grid-cols-2 touch:*:min-h-11 *:w-full";
/**
 * Duplicate, Unpublish and Discard working draft: as many to a row as fit, each growing to fill
 * its row, so the rows end evenly.
 */
export const articleActions = "flex max-w-sm flex-wrap gap-2 border-t border-kb-line pt-3 *:grow *:basis-32 touch:*:min-h-11";

/**
 * The editor's Publication card: whether the article is live, what is being edited, the result of
 * the last save, and the buttons that save, review and publish, preview and cancel, with the
 * article's other actions under a line.
 */
export default function PublicationCard({
  headingId,
  live,
  workingDraftSaved,
  publisher,
  error,
  saved,
  actionsRef,
  save,
  review,
  preview,
  cancel,
  more,
}: {
  headingId: string;
  live?: { title: string; slug: string };
  /** When the working draft was last saved, if the article has one. */
  workingDraftSaved?: Date;
  publisher: boolean;
  /** Why the last save failed, with any sign-in link. */
  error?: ReactNode;
  /** The last save's result, once there's nothing unsaved. */
  saved?: string;
  actionsRef?: Ref<HTMLDivElement>;
  save: ReactNode;
  /** Review and publish, or Submit for review. */
  review: ReactNode;
  preview: ReactNode;
  cancel: ReactNode;
  /** Duplicate, Unpublish and Discard working draft, for an article that exists. */
  more?: ReactNode;
}) {
  return (
    <section className={`${sideCard} gap-3`} aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className={styles.sectionHeading}>Publication</h2>
        <Chip size="sm" variant="soft" color={live ? "success" : "default"}>
          <Chip.Label>{live ? "Live" : "Private draft"}</Chip.Label>
        </Chip>
      </div>
      {live && (
        <div className="grid min-w-0 gap-0.5 text-sm wrap-anywhere">
          <span className="font-semibold text-kb-heading">Live version</span>
          <span className="text-kb-muted">{live.title}</span>
          <Link href={`/articles/${encodeURIComponent(live.slug)}`} className={styles.backLink}>/articles/{live.slug}</Link>
        </div>
      )}
      {workingDraftSaved ? (
        <div className="grid min-w-0 gap-0.5 text-sm">
          <span className="font-semibold text-kb-heading">Editing the working draft</span>
          <span className={fieldHint}>Saved <SiteTime date={workingDraftSaved} /></span>
        </div>
      ) : live && <p className={fieldHint}>Save a working draft to keep your edits private.</p>}
      {!publisher && (
        <p className={fieldHint}>
          Student workers can’t publish. Submit your changes for review, and an editor or administrator publishes them.
        </p>
      )}
      {error && <AdminFeedback status="danger">{error}</AdminFeedback>}
      {saved && <AdminFeedback status="success">{saved}</AdminFeedback>}
      <div ref={actionsRef} className={publicationActions}>
        {save}
        <div className={publicationPair}>
          {review}
          {preview}
        </div>
        {cancel}
      </div>
      {more && <div className={articleActions}>{more}</div>}
    </section>
  );
}
