import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowDownIcon, ArrowUpIcon, ArrowsUpDownIcon } from "@heroicons/react/24/outline";
import { Button, Dropdown } from "@heroui/react";
import { adminTable } from "./admin-styles";

type SortDirection = "asc" | "desc";

export type SortState<Key extends string = string> = { key: Key; direction: SortDirection };
export type SortColumn<Key extends string = string> = {
  key: Key;
  label: string;
  initialDirection?: SortDirection;
};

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

/**
 * A sortable column header, named by the column's label. `col` names the column for a custom
 * column view (data-col), and children go after the sort link: a ColumnResizeHandle, which the
 * header holds in place.
 */
export function SortHeader({
  column,
  active,
  href,
  className = "",
  col,
  children,
}: {
  column: SortColumn;
  active: SortState;
  href: string;
  className?: string;
  col?: string;
  children?: ReactNode;
}) {
  const isActive = column.key === active.key;
  const Icon = isActive
    ? active.direction === "asc" ? ArrowUpIcon : ArrowDownIcon
    : ArrowsUpDownIcon;

  return (
    // Named by its label alone: the sort link's name says what pressing it does, and a resize
    // handle's value would otherwise be read with every cell in the column.
    <th scope="col" data-col={col} aria-label={column.label} aria-sort={isActive ? directionLabel(active.direction) : undefined} className={`${adminTable.column} relative ${className}`}>
      <span className="min-[52rem]:hidden">{column.label}</span>
      <Link
        href={href}
        prefetch={false}
        aria-label={`Sort by ${column.label} ${directionLabel(nextSort(column, active).direction)}`}
        className={`hidden max-w-full items-center gap-1.5 rounded-sm text-start hover:text-link hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus min-[52rem]:inline-flex ${isActive ? "text-kb-heading" : ""}`}
      >
        <span className="min-w-0">{column.label}</span>
        <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${isActive ? "text-link" : "text-kb-muted"}`} />
      </Link>
      {children}
    </th>
  );
}

export function MobileSort<Key extends string>({
  columns,
  active,
  hrefFor,
}: {
  columns: readonly SortColumn<Key>[];
  active: SortState<Key>;
  hrefFor: (sort: SortState<Key>) => string;
}) {
  const column = columns.find(({ key }) => key === active.key);
  if (!column) return null;
  const Icon = active.direction === "asc" ? ArrowUpIcon : ArrowDownIcon;

  return (
    <div className="flex justify-end border-b border-kb-line px-4 py-2 min-[52rem]:hidden">
      <Dropdown>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label={`Sort by ${column.label}, ${directionLabel(active.direction)}`}
          className="max-w-full"
        >
          <span>Sort by {column.label}</span>
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu aria-label="Sort columns">
            {columns.map((option) => {
              const next = nextSort(option, active);
              return (
                <Dropdown.Item key={option.key} id={option.key} href={hrefFor(next)} textValue={option.label}>
                  <span>{option.label}</span>
                  <span className="ms-auto text-xs text-kb-muted capitalize">{directionLabel(next.direction)}</span>
                </Dropdown.Item>
              );
            })}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </div>
  );
}
