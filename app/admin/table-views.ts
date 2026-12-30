import type { TableViewConfig } from "./table-view-state";

// The admin tables with a custom column view. Widths are in pixels at the default text size; the
// page sets them in rem, so they grow with the browser's text size. Minimums keep each heading's
// longest word and its sort arrow side by side.
// Defaults fit the Articles table, Author column included, beside the admin menu in a 1440px
// window, with the Article column taking what's left; narrower windows scroll the table sideways,
// with the Actions column kept in view at the end.

/**
 * The Articles dashboard. Every column shows by default. Publishing is for checking what's live and
 * who wrote it; Upkeep is for reviews and readership, with Status kept for its review chips.
 */
export const articlesView = {
  id: "articles",
  cookie: "kb-admin-articles-view",
  columns: [
    // Its minimum leaves room for Views' trend; with the menu beside it in a 1440px window, the
    // columns' default widths add up to exactly the table's room there.
    { id: "title", label: "Article", fill: true, width: 204 },
    // Wide enough for the longest chip, Returned with a note, on one line.
    { id: "status", label: "Status", width: 174, min: 112, max: 320, hideable: true },
    { id: "author", label: "Author", width: 96, min: 96, max: 320, hideable: true },
    { id: "published", label: "First published", width: 124, min: 120, max: 280, hideable: true },
    { id: "updated", label: "Last edited", width: 124, min: 104, max: 320, hideable: true },
    { id: "reviewed", label: "Last reviewed", width: 124, min: 116, max: 320, hideable: true },
    // Its heading is "Views" with "30 days" on a line under it (articleColumns' detail). Wide
    // enough for a four-digit trend, such as "7 days: 1,234", on one line under the count.
    { id: "views", label: "Views (30 days)", width: 120, min: 96, max: 240, hideable: true },
    // Edit and More actions on one line, kept in view when the table scrolls sideways.
    { id: "actions", label: "Actions", width: 144, pinEnd: true },
  ],
  presets: [
    { id: "default", label: "Default", description: "Every column", hidden: [] },
    { id: "publishing", label: "Publishing", description: "Status, author and dates", hidden: ["reviewed", "views"] },
    { id: "upkeep", label: "Upkeep", description: "Status, reviews and views", hidden: ["author", "published", "updated"] },
  ],
} as const satisfies TableViewConfig;

/** The Trash page: resizable columns only. */
export const trashView = {
  id: "trash",
  cookie: "kb-admin-trash-view",
  columns: [
    { id: "title", label: "Article", fill: true, width: 220 },
    { id: "deletedby", label: "Deleted by", width: 140, min: 104, max: 320 },
    { id: "deletedat", label: "Moved to trash", width: 150, min: 120, max: 320 },
    { id: "purge", label: "Deleted permanently in", width: 170, min: 140, max: 320 },
    // Restore and Delete permanently on one line, kept in view when the table scrolls sideways.
    { id: "actions", label: "Actions", width: 288, pinEnd: true },
  ],
  presets: [],
} as const satisfies TableViewConfig;
