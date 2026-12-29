import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowDownIcon, ArrowUpIcon, ArrowsUpDownIcon } from "@heroicons/react/16/solid";
import { Button, Dropdown } from "@heroui/react";
import { columnName, directionLabel, nextSort, type SortColumn, type SortState } from "@/lib/admin/sort";
import { adminStyles, adminTable } from "./admin-styles";

export { columnName, compareSortValues, directionLabel, nextSort, parseSort, type SortColumn, type SortDirection, type SortState } from "@/lib/admin/sort";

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

  const name = columnName(column);

  return (
    // Named by its label alone: the sort link's name says what pressing it does, and a resize
    // handle's value would otherwise be read with every cell in the column.
    <th scope="col" data-col={col} aria-label={name} aria-sort={isActive ? directionLabel(active.direction) : undefined} className={`${adminTable.column} relative ${className}`}>
      <span className="table:hidden">{name}</span>
      <Link
        href={href}
        prefetch={false}
        aria-label={`Sort by ${name} ${directionLabel(nextSort(column, active).direction)}`}
        className={`hidden max-w-full items-center gap-1.5 rounded-sm text-start hover:text-link hover:underline underline-offset-4 touch:min-h-11 kb-focus table:inline-flex ${isActive ? "text-kb-heading" : ""}`}
      >
        <span className="min-w-0">{column.label}</span>
        <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${isActive ? "text-link" : "text-kb-muted"}`} />
      </Link>
      {column.detail && <span aria-hidden="true" className="hidden text-xs font-normal table:block">{column.detail}</span>}
      {children}
    </th>
  );
}

/**
 * The sort as a menu, for phone cards, which have no column headers: a button naming the current
 * sort, and a menu of every column with the order choosing it would apply. Each choice is a link.
 */
export function SortMenu<Key extends string>({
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
    <Dropdown>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={`Sort by ${columnName(column)}, ${directionLabel(active.direction)}`}
        className={adminStyles.filterTrigger}
      >
        <span className="truncate">Sort by {columnName(column)}</span>
        <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu aria-label="Sort columns">
          {columns.map((option) => {
            const next = nextSort(option, active);
            return (
              <Dropdown.Item key={option.key} id={option.key} href={hrefFor(next)} textValue={columnName(option)} className={adminStyles.filterItem}>
                <span>{columnName(option)}</span>
                <span className="ms-auto text-xs text-kb-muted capitalize">{directionLabel(next.direction)}</span>
              </Dropdown.Item>
            );
          })}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** SortMenu in a row of its own above a list's phone cards, hidden once the table has headers. */
export function MobileSort<Key extends string>(props: {
  columns: readonly SortColumn<Key>[];
  active: SortState<Key>;
  hrefFor: (sort: SortState<Key>) => string;
}) {
  if (!props.columns.some(({ key }) => key === props.active.key)) return null;
  return (
    <div className="flex justify-end border-b border-kb-line px-4 py-2 table:hidden">
      <SortMenu {...props} />
    </div>
  );
}
