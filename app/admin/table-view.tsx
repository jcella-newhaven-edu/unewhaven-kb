"use client";

import {
  createContext,
  use,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Button, Popover } from "@heroui/react";
import { CheckIcon } from "@heroicons/react/16/solid";
import { MinusIcon, PlusIcon, ViewColumnsIcon } from "@heroicons/react/24/outline";
import {
  applyPreset,
  BUTTON_RESIZE_STEP,
  columnWidth,
  isDefaultView,
  isResizable,
  matchingPreset,
  parseTableView,
  resetView,
  resetWidths,
  resizeByKey,
  serializeTableView,
  setColumnWidth,
  tableViewCss,
  toggleColumn,
  VIEW_COOKIE_MAX_AGE,
  type TableViewConfig,
  type TableViewState,
} from "./table-view-state";
import { useScrollEdges } from "./use-scroll-edges";

// Buttons that have nothing to do (a reset with nothing to reset, Wider at the widest) are
// aria-disabled rather than disabled, so pressing one doesn't drop keyboard focus out of the panel.
//
// Custom column views for admin tables, shared by every table that has one (see table-views.ts):
// a provider that applies the view, resize handles for the column headers, the sideways-scrolling
// area around the table, and the Columns menu. The view lives in a cookie (table-view-state.ts),
// which the server reads for the first render, so there's no flash and nothing to reconcile.

type TableViewContextValue = {
  config: TableViewConfig;
  /** The columns this person sees, in order. */
  available: readonly string[];
  state: TableViewState;
  update: (next: TableViewState) => void;
};

const TableViewContext = createContext<TableViewContextValue | null>(null);

function useTableView() {
  const context = use(TableViewContext);
  if (!context) throw new Error("Table view controls must be inside a TableView.");
  return context;
}

// The browser's copy of each view. A change is kept here as well as in the cookie, so it still
// applies on this page if the browser refuses the cookie.
const chosen = new Map<string, string>();
const listeners = new Map<string, Set<() => void>>();

/** The cookie's value, or null when the browser has none (or won't show it to scripts). */
function readCookie(name: string) {
  for (const part of document.cookie.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(value.join("="));
      } catch {
        return "";
      }
    }
  }
  return null;
}

/** Forgets this page's choices, as a new page load would. For tests. */
export function forgetTableViewChoices() {
  chosen.clear();
}

function writeView(name: string, value: string) {
  chosen.set(name, value);
  // Only the admin pages need it. Lax, like the session cookie; Secure whenever the site is.
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = value
    ? `${name}=${value}; Path=/admin; Max-Age=${VIEW_COOKIE_MAX_AGE}; SameSite=Lax${secure}`
    : `${name}=; Path=/admin; Max-Age=0; SameSite=Lax${secure}`;
  for (const listener of listeners.get(name) ?? []) listener();
}

/**
 * Applies a table's column view to the table inside it, with a style element scoped to it: hidden
 * columns aren't displayed and columns get their widths, from 52rem (the table layout) up.
 * `initial` is the cookie value the server rendered with.
 */
export function TableView({
  config,
  available,
  initial,
  className,
  children,
}: {
  config: TableViewConfig;
  available: readonly string[];
  initial: string;
  className?: string;
  children: ReactNode;
}) {
  const name = config.cookie;
  const subscribe = useCallback((listener: () => void) => {
    const set = listeners.get(name) ?? new Set();
    set.add(listener);
    listeners.set(name, set);
    return () => {
      set.delete(listener);
    };
  }, [name]);
  // While hydrating this is the server's value; afterwards the browser's, which differs only if the
  // view changed since the page was rendered (for example a page restored from history).
  const raw = useSyncExternalStore(subscribe, () => chosen.get(name) ?? readCookie(name) ?? initial, () => initial);
  const state = useMemo(() => parseTableView(config, raw), [config, raw]);
  const update = useCallback((next: TableViewState) => writeView(name, serializeTableView(config, next)), [config, name]);
  const value = useMemo(() => ({ config, available, state, update }), [config, available, state, update]);

  return (
    <TableViewContext value={value}>
      <div data-table-view={config.id} className={className}>
        <style>{tableViewCss(config, state, available)}</style>
        {children}
      </div>
    </TableViewContext>
  );
}

/**
 * The table's sideways-scrolling area. From 52rem the table is at least as wide as its columns,
 * so when the card is narrower the table scrolls inside it rather than the page scrolling; the end
 * edges are shaded while columns are out of view, and a control that gets keyboard focus scrolls
 * into view.
 */
export function TableViewScroll({ className = "", children }: { className?: string; children: ReactNode }) {
  const region = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(region);
  const shade = "pointer-events-none absolute inset-y-0 w-5 from-[color-mix(in_srgb,var(--kb-heading)_18%,transparent)] to-transparent motion-safe:transition-opacity max-[52rem]:hidden";
  return (
    <div className="relative">
      {/* A pinned Actions column (--kb-pinned-end, from the view's CSS) covers the end of the
          scrolling area, so the end shade and the scroll padding start where it does. */}
      <div
        ref={region}
        data-table-scroll=""
        className={`overflow-x-auto overscroll-x-contain scroll-px-8 [scroll-padding-inline-end:calc(var(--kb-pinned-end,0px)+2rem)] scrollbar-thin ${className}`}
      >
        {children}
      </div>
      <span aria-hidden="true" className={`${shade} start-0 bg-linear-to-r rtl:bg-linear-to-l ${edges.before ? "opacity-100" : "opacity-0"}`} />
      <span aria-hidden="true" className={`${shade} end-[var(--kb-pinned-end,0px)] bg-linear-to-l rtl:bg-linear-to-r ${edges.more ? "opacity-100" : "opacity-0"}`} />
    </div>
  );
}

function isRtl(element: Element) {
  return getComputedStyle(element).direction === "rtl";
}

/**
 * The handle on a column header's start edge, between it and the column before. The table's fill
 * column (the first, Article) takes up whatever the others don't, so that's the edge that moves when
 * the column's width changes: dragging it left widens the column, and the edge stays under the
 * pointer. When the table is too wide for its card, the fill column is at its narrowest and the
 * table grows or shrinks instead, so the area scrolls by the same amount to keep the edge under the
 * pointer. Focus it and use Left and Right (16px, moving the edge), Home and End (the narrowest
 * and widest), and Enter to go back to the default width; double-clicking it does that too. It's a
 * focusable separator, as ARIA describes a window splitter, and only exists in the table layout.
 * Put it last in a `relative` header cell, and give that cell an aria-label: the separator's value
 * would otherwise be read as part of the column's name.
 */
export function ColumnResizeHandle({ column: id }: { column: string }) {
  const { config, state, update } = useTableView();
  const column = config.columns.find((candidate) => candidate.id === id);
  const handle = useRef<HTMLSpanElement>(null);
  const drag = useRef<{ x: number; width: number; rtl: boolean; state: TableViewState; edge: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const width = column ? columnWidth(column, state) : 0;

  // While dragging, scroll the table by however far the edge has strayed from where the width says
  // it should be, which is only ever the case while the table is wider than its card.
  useLayoutEffect(() => {
    const start = drag.current;
    const element = handle.current;
    if (!start || !element) return;
    const target = start.edge + (start.rtl ? 1 : -1) * (width - start.width);
    const rect = element.getBoundingClientRect();
    const strayed = rect.left + rect.width / 2 - target;
    const region = element.closest("[data-table-scroll]");
    // A larger scrollLeft is further right in either direction of text.
    if (region && Math.abs(strayed) >= 1) region.scrollLeft += strayed;
  }, [width]);

  if (!column || !isResizable(column)) return null;

  function onPointerDown(event: PointerEvent<HTMLSpanElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus({ preventScroll: true });
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = { x: event.clientX, width, rtl: isRtl(event.currentTarget), state, edge: rect.left + rect.width / 2 };
    setDragging(true);
  }

  function onPointerMove(event: PointerEvent<HTMLSpanElement>) {
    const start = drag.current;
    if (!start) return;
    // Towards the column's start widens it.
    const moved = (event.clientX - start.x) * (start.rtl ? -1 : 1);
    update(setColumnWidth(config, start.state, id, start.width - moved));
  }

  function endDrag(event: PointerEvent<HTMLSpanElement>) {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function onKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    const next = resizeByKey(column!, width, event.key, isRtl(event.currentTarget));
    if (next === undefined) return;
    event.preventDefault();
    update(setColumnWidth(config, state, id, next));
  }

  return (
    <span
      ref={handle}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={`Resize ${column.label} column`}
      aria-valuenow={width}
      aria-valuemin={column.min}
      aria-valuemax={column.max}
      aria-valuetext={`${width} pixels`}
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onDoubleClick={() => update(setColumnWidth(config, state, id, null))}
      onKeyDown={onKeyDown}
      className="group/resize absolute inset-y-0 -start-1.5 z-[1] flex w-3 cursor-col-resize touch-none justify-center select-none rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-focus max-[52rem]:hidden"
    >
      {/* A short divider at rest; the full height in the link colour while hovered, focused or dragged. */}
      <span
        aria-hidden="true"
        className="my-auto h-5 w-px bg-kb-control-line group-hover/resize:h-full group-hover/resize:w-0.5 group-hover/resize:bg-link group-focus-visible/resize:h-full group-focus-visible/resize:w-0.5 group-focus-visible/resize:bg-link group-data-[dragging]/resize:h-full group-data-[dragging]/resize:w-0.5 group-data-[dragging]/resize:bg-link"
      />
    </span>
  );
}

/**
 * Says so when the list is sorted by a column that's hidden, since nothing in the table shows the
 * sort then, with a button to show the column again. The sort itself stays: it's in the address.
 */
export function HiddenSortNote({ column, label, direction }: { column: string; label: string; direction: string }) {
  const { config, state, update } = useTableView();
  const note = useRef<HTMLParagraphElement>(null);
  const hidden = state.hidden.includes(column);

  // The button goes once the column shows, so focus moves to the column's sort link rather than
  // falling to the page.
  function show() {
    const view = note.current?.closest("[data-table-view]");
    update(toggleColumn(config, state, column));
    requestAnimationFrame(() => view?.querySelector<HTMLElement>(`th[data-col="${column}"] a`)?.focus());
  }

  return (
    // Always rendered, so the note is announced when it appears; it takes no room while empty.
    <p ref={note} aria-live="polite" className="text-[0.8125rem] text-kb-muted not-empty:border-b not-empty:border-kb-line not-empty:px-4 not-empty:py-2.5 max-[52rem]:hidden">
      {hidden && (
        <>
          Sorted by {label}, {direction}. That column is hidden.{" "}
          <button
            type="button"
            onClick={show}
            className="cursor-pointer font-semibold text-link underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Show {label}
          </button>
        </>
      )}
    </p>
  );
}

const menuButton = "inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-kb-line bg-kb-panel px-2.5 text-[0.8125rem] font-semibold text-kb-heading hover:bg-kb-hover aria-disabled:cursor-default aria-disabled:text-kb-muted aria-disabled:hover:bg-kb-panel pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const sizeButton = "grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-kb-control-line text-kb-heading hover:bg-kb-hover aria-disabled:cursor-default aria-disabled:text-kb-muted aria-disabled:hover:bg-transparent pointer-coarse:size-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&_svg]:size-4";
const groupLabel = "text-xs font-semibold tracking-[0.06em] text-kb-muted uppercase";

/**
 * The Columns button and its panel: the table's preset views, a checkbox for each column that can
 * be hidden, Narrower and Wider buttons for each resizable column (so widths don't need dragging),
 * and resets. Tables with no columns to hide get only the widths, under a Column widths button.
 */
export function TableViewMenu() {
  const { config, available, state, update } = useTableView();
  const ids = useId();
  const columns = config.columns.filter(({ id }) => available.includes(id));
  const hideable = columns.filter((column) => column.hideable);
  const resizable = columns.filter((column) => isResizable(column) && !state.hidden.includes(column.id));
  const preset = matchingPreset(config, state, available);
  const isDefault = isDefaultView(config, state, available);
  const title = hideable.length ? "Columns" : "Column widths";

  return (
    <Popover>
      <Button type="button" variant="secondary" size="sm" className="border border-kb-line bg-kb-panel pointer-coarse:min-h-11">
        <ViewColumnsIcon aria-hidden="true" className="size-4 shrink-0" />
        {title}
      </Button>
      {/* The popover's box gets the height there's room for (react-aria sets its max-height), and
          the panel scrolls inside it, so the resets at the end can always be reached. */}
      <Popover.Content placement="bottom end" className="flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-kb-line bg-background">
        <Popover.Dialog aria-label={title} className="grid min-h-0 flex-1 gap-4 overflow-y-auto overscroll-contain p-4 text-sm text-kb-heading scrollbar-thin">
          {!!config.presets.length && !!hideable.length && (
            <div role="group" aria-labelledby={`${ids}-views`} className="grid gap-2">
              <span id={`${ids}-views`} className={groupLabel}>Views</span>
              <div className="flex flex-wrap gap-1.5">
                {config.presets.map(({ id, label, description }) => {
                  const current = preset?.id === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={current}
                      onClick={() => update(applyPreset(config, state, id, available))}
                      className={`${menuButton} aria-pressed:border-transparent aria-pressed:bg-kb-highlight aria-pressed:font-bold`}
                    >
                      {current && <CheckIcon aria-hidden="true" className="size-4 shrink-0" />}
                      {label}
                      <span className="sr-only">: {description}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {!!hideable.length && (
            <fieldset className="grid gap-1">
              <legend className={`${groupLabel} mb-1.5`}>Show columns</legend>
              {columns.filter((column) => column.hideable || column.fill).map((column) => (
                <label key={column.id} className={`flex min-h-8 items-center gap-2.5 rounded-md px-1 pointer-coarse:min-h-11 ${column.fill ? "text-kb-muted" : "cursor-pointer hover:bg-kb-hover"}`}>
                  <input
                    type="checkbox"
                    checked={!state.hidden.includes(column.id)}
                    disabled={!column.hideable}
                    onChange={() => update(toggleColumn(config, state, column.id))}
                    className="size-4 shrink-0 accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  />
                  <span>
                    {column.label}
                    {column.fill && <span className="text-xs"> (always shown)</span>}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {!!resizable.length && (
            <div role="group" aria-labelledby={`${ids}-widths`} className="grid gap-1.5">
              <span id={`${ids}-widths`} className={groupLabel}>Column widths</span>
              <p className="text-[0.8125rem] text-kb-muted">
                Or drag the left edge of a column heading. {columns.find((column) => column.fill)?.label} takes the space that’s left.
              </p>
              <ul className="grid gap-1">
                {resizable.map((column) => {
                  const width = columnWidth(column, state);
                  return (
                    <li key={column.id} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 wrap-anywhere">{column.label}</span>
                      <span className="w-14 text-end text-[0.8125rem] text-kb-muted tabular-nums">{width} px</span>
                      <button
                        type="button"
                        aria-label={`Narrower ${column.label} column`}
                        aria-disabled={width <= column.min! || undefined}
                        onClick={() => update(setColumnWidth(config, state, column.id, width - BUTTON_RESIZE_STEP))}
                        className={sizeButton}
                      >
                        <MinusIcon aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Wider ${column.label} column`}
                        aria-disabled={width >= column.max! || undefined}
                        onClick={() => update(setColumnWidth(config, state, column.id, width + BUTTON_RESIZE_STEP))}
                        className={sizeButton}
                      >
                        <PlusIcon aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2 border-t border-kb-line pt-3">
            <button type="button" aria-disabled={!Object.keys(state.widths).length || undefined} onClick={() => update(resetWidths(config, state))} className={menuButton}>
              Reset column widths
            </button>
            {!!hideable.length && (
              <button type="button" aria-disabled={isDefault || undefined} onClick={() => update(resetView(config, state, available))} className={menuButton}>
                Reset to default
              </button>
            )}
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
