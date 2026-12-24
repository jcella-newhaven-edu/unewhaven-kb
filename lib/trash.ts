// The article trash: how long a deleted article is kept, and the messages the admin area shows
// about it. Shared by server code and the admin pages, so it must stay free of server-only imports.

/** A trashed article is removed for good this many days after it was moved to the trash. */
export const TRASH_RETENTION_DAYS = 30;

/** Trashed articles removed by one automatic purge, so a page load never waits on a large delete. */
export const TRASH_PURGE_BATCH = 100;

const dayMs = 86_400_000;

/** When a trashed article will be removed for good. */
export function trashPurgeDate(deletedAt: Date) {
  return new Date(deletedAt.getTime() + TRASH_RETENTION_DAYS * dayMs);
}

/**
 * Whole days left before a trashed article is removed for good, rounded up, so an article with
 * part of a day left shows 1, and 0 once it is due.
 */
export function trashDaysLeft(deletedAt: Date, now: Date) {
  return Math.max(0, Math.ceil((trashPurgeDate(deletedAt).getTime() - now.getTime()) / dayMs));
}

export function trashDaysLeftLabel(days: number) {
  if (days <= 0) return "Today";
  return days === 1 ? "1 day" : `${days} days`;
}

/** What every save, publish, restore and review action says about a trashed article. */
export const articleInTrash = "This article is in the trash.";

/** Why a slug can't be used: a trashed article, or one of its old URLs, still has it. */
export const slugInTrash = "An article in the trash uses this slug or redirects from it. Restore it or delete it permanently first.";

/** Why a topic can't be deleted while trashed articles still use it. */
export function topicUsedByTrash(count: number) {
  return count === 1
    ? "1 article in the trash still uses this topic. Restore it or delete it permanently first."
    : `${count.toLocaleString("en-US")} articles in the trash still use this topic. Restore them or delete them permanently first.`;
}
