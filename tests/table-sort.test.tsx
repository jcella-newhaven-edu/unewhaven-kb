import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { compareSortValues, MobileSort, nextSort, parseSort, SortHeader, type SortColumn, type SortState } from "@/app/admin/table-sort";

type Key = "title" | "updated" | "views";
const columns: SortColumn<Key>[] = [
  { key: "title", label: "Title" },
  { key: "updated", label: "Updated", initialDirection: "desc" },
  { key: "views", label: "Views", initialDirection: "desc" },
];
const fallback: SortState<Key> = { key: "updated", direction: "desc" };

function hrefFor({ key, direction }: SortState) {
  return `/admin?${new URLSearchParams({ sort: key, dir: direction })}`;
}

describe("parseSort", () => {
  it("reads a known column and direction from the query", () => {
    expect(parseSort({ sort: "title", dir: "desc" }, columns, fallback)).toEqual({ key: "title", direction: "desc" });
  });

  it("uses the column's first direction when the query has none or an invalid one", () => {
    expect(parseSort({ sort: "views" }, columns, fallback)).toEqual({ key: "views", direction: "desc" });
    expect(parseSort({ sort: "title", dir: "sideways" }, columns, fallback)).toEqual({ key: "title", direction: "asc" });
    expect(parseSort({ sort: "title", dir: ["asc", "desc"] }, columns, fallback)).toEqual({ key: "title", direction: "asc" });
  });

  it("falls back for unknown or repeated columns", () => {
    expect(parseSort({}, columns, fallback)).toBe(fallback);
    expect(parseSort({ sort: "password", dir: "asc" }, columns, fallback)).toBe(fallback);
    expect(parseSort({ sort: ["title", "views"] }, columns, fallback)).toBe(fallback);
  });
});

describe("nextSort", () => {
  it("flips the direction of the active column", () => {
    expect(nextSort(columns[0], { key: "title", direction: "asc" })).toEqual({ key: "title", direction: "desc" });
    expect(nextSort(columns[1], { key: "updated", direction: "desc" })).toEqual({ key: "updated", direction: "asc" });
  });

  it("starts another column in its first direction", () => {
    expect(nextSort(columns[0], fallback)).toEqual({ key: "title", direction: "asc" });
    expect(nextSort(columns[2], { key: "title", direction: "asc" })).toEqual({ key: "views", direction: "desc" });
  });
});

describe("compareSortValues", () => {
  it("orders text naturally, ignoring case and accents", () => {
    const titles = ["item 10", "Item 9", "élan", "Apple", "item 1"];
    expect(titles.toSorted((a, b) => compareSortValues(a, b, "asc"))).toEqual(["Apple", "élan", "item 1", "Item 9", "item 10"]);
    expect(compareSortValues("Résumé", "resume", "asc")).toBe(0);
  });

  it("orders numbers and reverses for descending", () => {
    expect([3, 20, 100].toSorted((a, b) => compareSortValues(a, b, "asc"))).toEqual([3, 20, 100]);
    expect([3, 20, 100].toSorted((a, b) => compareSortValues(a, b, "desc"))).toEqual([100, 20, 3]);
  });

  it("puts missing values last in either direction", () => {
    expect([null, 2, null, 1].toSorted((a, b) => compareSortValues(a, b, "asc"))).toEqual([1, 2, null, null]);
    expect([null, 2, null, 1].toSorted((a, b) => compareSortValues(a, b, "desc"))).toEqual([2, 1, null, null]);
  });
});

describe("SortHeader", () => {
  function renderHeader(column: SortColumn, active: SortState) {
    render(
      <table>
        <thead><tr><SortHeader column={column} active={active} href={hrefFor(nextSort(column, active))} /></tr></thead>
      </table>,
    );
    return screen.getByRole("columnheader");
  }

  it("marks the active column and links to the reverse order", () => {
    const header = renderHeader(columns[0], { key: "title", direction: "asc" });
    expect(header.getAttribute("aria-sort")).toBe("ascending");
    const link = screen.getByRole("link", { name: "Sort by Title descending" });
    expect(link.getAttribute("href")).toBe("/admin?sort=title&dir=desc");
  });

  it("leaves other columns unsorted and links to their first direction", () => {
    const header = renderHeader(columns[2], { key: "title", direction: "asc" });
    expect(header.hasAttribute("aria-sort")).toBe(false);
    expect(screen.getByRole("link", { name: "Sort by Views descending" }).getAttribute("href")).toBe("/admin?sort=views&dir=desc");
  });
});

describe("MobileSort", () => {
  it("offers every column with the order a choice would apply", async () => {
    const user = userEvent.setup();
    render(<MobileSort columns={columns} active={{ key: "updated", direction: "desc" }} hrefFor={hrefFor} />);

    await user.click(screen.getByRole("button", { name: "Sort by Updated, descending" }));
    const items = screen.getAllByRole("menuitem");
    expect(items.map((item) => [item.textContent, item.getAttribute("href")])).toEqual([
      ["Titleascending", "/admin?sort=title&dir=asc"],
      ["Updatedascending", "/admin?sort=updated&dir=asc"],
      ["Viewsdescending", "/admin?sort=views&dir=desc"],
    ]);
  });

  it("renders nothing for an unknown active column", () => {
    const { container } = render(<MobileSort columns={columns} active={{ key: "missing" as Key, direction: "asc" }} hrefFor={hrefFor} />);
    expect(container.innerHTML).toBe("");
  });
});
