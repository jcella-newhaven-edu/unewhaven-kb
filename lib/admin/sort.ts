// Sorting for the admin tables: reading a sort from the address, the next sort a column header
// links to, and comparing values. Kept apart from the header components (app/admin/table-sort.tsx),
// so list logic such as lib/admin/article-list.ts can use it on its own.

export type SortDirection = "asc" | "desc";

export type SortState<Key extends string = string> = { key: Key; direction: SortDirection };
export type SortColumn<Key extends string = string> = {
  key: Key;
  label: string;
  /**
   * A short qualifier shown on a second line under the label in the table's header, so a narrow
   * column's heading stays one word wide: "30 days" under "Views". The column's name everywhere
   * else (screen readers, the sort menu) is columnName's "Views (30 days)".
   */
  detail?: string;
  initialDirection?: SortDirection;
};

/** A column's full name: its label, with its detail in brackets. */
export function columnName(column: Pick<SortColumn, "label" | "detail">) {
  return column.detail ? `${column.label} (${column.detail})` : column.label;
}

const columnCollator = new Intl.Collator("en-US", { numeric: true, sensitivity: "base" });

export function parseSort<Key extends string>(
  query: { sort?: string | string[]; dir?: string | string[] },
  columns: readonly SortColumn<Key>[],
  fallback: SortState<Key>,
): SortState<Key> {
  const column = columns.find(({ key }) => key === query.sort);
  if (!column) return fallback;
  return {
    key: column.key,
    direction: query.dir === "asc" || query.dir === "desc"
      ? query.dir
      : column.initialDirection ?? "asc",
  };
}

export function nextSort<Key extends string>(column: SortColumn<Key>, active: SortState<Key>): SortState<Key> {
  const direction = column.key === active.key
    ? active.direction === "asc" ? "desc" : "asc"
    : column.initialDirection ?? "asc";
  return { key: column.key, direction };
}

export function compareSortValues(a: string | number | null, b: string | number | null, direction: SortDirection) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const comparison = typeof a === "number" && typeof b === "number"
    ? a - b
    : columnCollator.compare(String(a), String(b));
  return direction === "asc" ? comparison : -comparison;
}

export function directionLabel(direction: SortDirection) {
  return direction === "asc" ? "ascending" : "descending";
}
