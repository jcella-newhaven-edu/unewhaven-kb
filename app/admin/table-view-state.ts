// Custom column views for admin tables: which columns show and how wide they are. Kept apart from
// the components so it can run on the server (to read the cookie before the first render) and in
// the browser, and be tested on its own.
//
// Each table keeps its view in one small cookie per browser, such as
// `kb-admin-articles-view=v1.h-author-views.w-status:160-updated:140`: the version, the hidden
// columns and the widths someone chose, in pixels at the default text size (the page sets them in
// rem, so they grow with a larger text size). It holds no personal data. A value that doesn't
// parse, or names a column the table doesn't have, is ignored rather than trusted: hidden columns
// that can't be hidden are dropped and widths are kept within each column's limits.
//
// Widths apply only to the table layout (52rem and wider). Phone cards ignore both choices: they
// already show a short, fixed set of details, and the view is per browser anyway.

import { minWidthQuery } from "@/lib/breakpoints";

/** A table column as the view sees it. Ids are lowercase letters only, so they're safe in the cookie and in CSS. */
export type ViewColumn = {
  id: string;
  label: string;
  /**
   * The column that takes the space the others leave. It has no width of its own and can't be
   * resized or hidden; `width` is its minimum. Each table has exactly one: its name column.
   */
  fill?: boolean;
  /** Width in pixels at the default text size when nobody has resized it; for the fill column, its minimum. */
  width: number;
  /** Limits for resizing. Absent for columns that can't be resized (the fill and Actions columns). */
  min?: number;
  max?: number;
  /** Whether the Columns menu can hide it. */
  hideable?: boolean;
  /**
   * Kept in view at the table's end edge while the rest scrolls sideways: the Actions column, so
   * every row's actions stay in reach in a window too narrow for all the columns. Its header and
   * cells carry data-pinned, which globals.css makes sticky.
   */
  pinEnd?: boolean;
};

export type ViewPreset = { id: string; label: string; description: string; hidden: readonly string[] };

export type TableViewConfig = {
  /** The cookie's name, and the table's data-table-view attribute. */
  id: string;
  cookie: string;
  columns: readonly ViewColumn[];
  /** Sets of hidden columns the Columns menu offers. The first is the default view. */
  presets: readonly ViewPreset[];
};

export type TableViewState = {
  /** Hidden column ids, in the table's column order. */
  hidden: string[];
  /** Widths someone chose, by column id. Columns not listed use their default width. */
  widths: Record<string, number>;
};

export const VIEW_VERSION = "v1";
/** A year: the view is a preference, not a secret. */
export const VIEW_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
/** How far an arrow key moves a column edge, and how far the Narrower and Wider buttons do. */
export const RESIZE_STEP = 16;
export const BUTTON_RESIZE_STEP = 32;
// Anything longer isn't one of ours.
const MAX_COOKIE_LENGTH = 400;
const columnId = /^[a-z]+$/;

export const emptyView: TableViewState = { hidden: [], widths: {} };

export function isResizable(column: ViewColumn) {
  return !column.fill && column.min !== undefined && column.max !== undefined;
}

function clampWidth(column: ViewColumn, width: number) {
  return Math.round(Math.min(column.max ?? width, Math.max(column.min ?? width, width)));
}

/** The default view: the first preset's hidden columns and no chosen widths. */
export function defaultView(config: TableViewConfig): TableViewState {
  return normalizeView(config, { hidden: [...(config.presets[0]?.hidden ?? [])], widths: {} });
}

/** Keeps only what the table allows: hideable columns, resizable widths within their limits, in column order. */
export function normalizeView(config: TableViewConfig, state: TableViewState): TableViewState {
  const hidden = config.columns.filter((column) => column.hideable && state.hidden.includes(column.id)).map(({ id }) => id);
  const widths: Record<string, number> = {};
  for (const column of config.columns) {
    const width = state.widths[column.id];
    if (isResizable(column) && typeof width === "number" && Number.isFinite(width)) widths[column.id] = clampWidth(column, width);
  }
  return { hidden, widths };
}

/** Reads a cookie value. Anything missing, from another version or malformed gives the default view. */
export function parseTableView(config: TableViewConfig, raw: string | null | undefined): TableViewState {
  if (!raw || raw.length > MAX_COOKIE_LENGTH) return defaultView(config);
  const [version, ...segments] = raw.split(".");
  if (version !== VIEW_VERSION) return defaultView(config);
  const state: TableViewState = { hidden: [...(config.presets[0]?.hidden ?? [])], widths: {} };
  for (const segment of segments) {
    if (segment === "h") {
      // Every column shown: the default view's hidden columns too.
      state.hidden = [];
    } else if (segment.startsWith("h-")) {
      state.hidden = segment.slice(2).split("-").filter((id) => columnId.test(id));
    } else if (segment.startsWith("w-")) {
      for (const pair of segment.slice(2).split("-")) {
        const match = /^([a-z]+):(\d{1,4})$/.exec(pair);
        if (match) state.widths[match[1]] = Number(match[2]);
      }
    } else {
      return defaultView(config);
    }
  }
  return normalizeView(config, state);
}

/** The cookie value for a view, or "" for the default view (so the cookie can be removed). */
export function serializeTableView(config: TableViewConfig, view: TableViewState): string {
  const state = normalizeView(config, view);
  const defaults = defaultView(config);
  const sameHidden = state.hidden.join("-") === defaults.hidden.join("-");
  const widths = Object.entries(state.widths);
  if (sameHidden && !widths.length) return "";
  const segments = [VIEW_VERSION];
  if (!sameHidden) segments.push(state.hidden.length ? `h-${state.hidden.join("-")}` : "h");
  if (widths.length) segments.push(`w-${widths.map(([id, width]) => `${id}:${width}`).join("-")}`);
  return segments.join(".");
}

/** Shows or hides a column. Columns that can't be hidden are left alone. */
export function toggleColumn(config: TableViewConfig, state: TableViewState, id: string): TableViewState {
  const hidden = state.hidden.includes(id) ? state.hidden.filter((other) => other !== id) : [...state.hidden, id];
  return normalizeView(config, { ...state, hidden });
}

/**
 * Switches to a preset's columns, keeping the widths. `available` is the columns this person sees:
 * the others keep their state, so an editor choosing a view doesn't hide or show Author (which only
 * administrators have) for whoever uses this browser next.
 */
export function applyPreset(config: TableViewConfig, state: TableViewState, presetId: string, available?: readonly string[]): TableViewState {
  const preset = config.presets.find(({ id }) => id === presetId);
  if (!preset) return state;
  const hidden = config.columns
    .filter(({ id }) => (available && !available.includes(id) ? state.hidden : preset.hidden).includes(id))
    .map(({ id }) => id);
  return normalizeView(config, { ...state, hidden });
}

/**
 * The widths chosen for columns this person can't see, which a reset keeps (see applyPreset).
 * Without `available`, none.
 */
function otherWidths(state: TableViewState, available?: readonly string[]): Record<string, number> {
  return available ? Object.fromEntries(Object.entries(state.widths).filter(([id]) => !available.includes(id))) : {};
}

/** Whether this person has chosen a width for any column they can see. */
export function hasChosenWidths(state: TableViewState, available: readonly string[]) {
  return Object.keys(state.widths).some((id) => available.includes(id));
}

/**
 * Back to the default view: the first preset's columns and default widths, for the columns this
 * person sees (see applyPreset).
 */
export function resetView(config: TableViewConfig, state: TableViewState, available?: readonly string[]): TableViewState {
  const first = config.presets[0];
  const columns = first ? applyPreset(config, state, first.id, available) : state;
  return normalizeView(config, { hidden: columns.hidden, widths: otherWidths(state, available) });
}

/** Whether the view looks like the default one to this person: the same columns showing and no widths chosen. */
export function isDefaultView(config: TableViewConfig, state: TableViewState, available: readonly string[]) {
  const shown = (hidden: readonly string[]) => available.filter((id) => !hidden.includes(id)).join("-");
  return !hasChosenWidths(state, available) && shown(state.hidden) === shown(defaultView(config).hidden);
}

/** The preset whose columns are showing, among the columns this person can see, if any. */
export function matchingPreset(config: TableViewConfig, state: TableViewState, available: readonly string[]) {
  const shown = (hidden: readonly string[]) => available.filter((id) => !hidden.includes(id)).join("-");
  return config.presets.find((preset) => shown(normalizeView(config, { hidden: [...preset.hidden], widths: {} }).hidden) === shown(state.hidden));
}

/** Default widths for the columns this person sees; the others keep theirs (see applyPreset). */
export function resetWidths(config: TableViewConfig, state: TableViewState, available?: readonly string[]): TableViewState {
  return normalizeView(config, { ...state, widths: otherWidths(state, available) });
}

/** Sets one column's width, within its limits; null goes back to its default width. */
export function setColumnWidth(config: TableViewConfig, state: TableViewState, id: string, width: number | null): TableViewState {
  const widths = { ...state.widths };
  if (width === null) delete widths[id];
  else widths[id] = width;
  return normalizeView(config, { ...state, widths });
}

export function columnWidth(column: ViewColumn, state: TableViewState) {
  return state.widths[column.id] ?? column.width;
}

/**
 * The width a resize handle's key sets, or undefined for keys it doesn't handle. The handle is on
 * the column's start edge (its left edge, or its right edge in right-to-left text), the edge that
 * moves when the column's width changes, since the fill column before it takes up the difference.
 * So the arrow keys move that edge: Left widens and Right narrows by RESIZE_STEP (the other way
 * round in right-to-left text). Home and End go to the limits, and Enter goes back to the default
 * (null).
 */
export function resizeByKey(column: ViewColumn, current: number, key: string, rtl = false): number | null | undefined {
  if (!isResizable(column)) return undefined;
  const narrower = rtl ? "ArrowLeft" : "ArrowRight";
  const wider = rtl ? "ArrowRight" : "ArrowLeft";
  if (key === narrower) return clampWidth(column, current - RESIZE_STEP);
  if (key === wider) return clampWidth(column, current + RESIZE_STEP);
  if (key === "Home") return column.min!;
  if (key === "End") return column.max!;
  if (key === "Enter") return null;
  return undefined;
}

/** A width in pixels at the default text size, as rem, so columns grow with a larger text size. */
export function remWidth(pixels: number) {
  return `${pixels / 16}rem`;
}

/**
 * The CSS that applies a view to a table marked data-table-view, at the table layout's widths.
 * Hidden columns' cells are not displayed. Every other column but the fill column gets its width,
 * and the table is at least as wide as those widths plus the fill column's minimum, so a narrow
 * window scrolls the table sideways inside its card instead of squeezing the columns. Widths are in
 * rem (px / 16), so they grow with the browser's text size along with the headings in them.
 * `available` is the columns this person sees (Author is for administrators only).
 *
 * The rules that don't change with the view are in globals.css: the pinned column's cells
 * (data-pinned) stick to the end edge while the others scroll under it. Its width is
 * tableViewVars' --kb-pinned-end.
 */
export function tableViewCss(config: TableViewConfig, state: TableViewState, available: readonly string[]): string {
  const scope = `[data-table-view="${config.id}"]`;
  const rules: string[] = [];
  let minWidth = 0;
  for (const column of config.columns) {
    if (!available.includes(column.id)) continue;
    if (state.hidden.includes(column.id)) {
      rules.push(`${scope} [data-col="${column.id}"]{display:none}`);
      continue;
    }
    if (column.fill) {
      rules.push(`${scope} th[data-col="${column.id}"]{width:auto}`);
      minWidth += column.width;
    } else {
      const width = columnWidth(column, state);
      rules.push(`${scope} th[data-col="${column.id}"]{width:${remWidth(width)}}`);
      minWidth += width;
    }
  }
  rules.push(`${scope} table{min-width:${remWidth(minWidth)}}`);
  return `@media ${minWidthQuery("table")}{${rules.join("")}}`;
}

/**
 * The pinned column's width as --kb-pinned-end, for the wrapper's style: the scrolling area starts
 * its end shade and its scroll padding where the column does.
 */
export function tableViewVars(config: TableViewConfig, state: TableViewState): Record<string, string> {
  const pinned = config.columns.find((column) => column.pinEnd);
  return pinned ? { "--kb-pinned-end": remWidth(columnWidth(pinned, state)) } : {};
}
