import { render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import ArticleEditCells from "@/app/admin/article-edit-cells";
import { adminTable } from "@/app/admin/admin-styles";
import { axeViolations } from "./axe";

const base: ComponentProps<typeof ArticleEditCells> = {
  authorName: "Jordan Rivera",
  authorId: "account-1",
  publishedAt: new Date("2026-12-19T15:00:00Z"),
  // 10 PM in New York on Dec 21, already Dec 22 in UTC: the site's date is the 21st, on any server.
  edited: new Date("2026-12-22T03:00:00Z"),
  editorName: "Jordan Rivera",
  editorId: "account-1",
  showAttribution: true,
  sortedByPublished: false,
};

function renderCells(props: Partial<ComponentProps<typeof ArticleEditCells>> = {}) {
  const { container } = render(
    <table>
      <thead>
        <tr><th>Author</th><th>First published</th><th>Last edited</th></tr>
      </thead>
      <tbody>
        <tr><ArticleEditCells {...base} {...props} /></tr>
      </tbody>
    </table>,
  );
  const cell = (label: string) => container.querySelector<HTMLElement>(`td[data-label="${label}"]`);
  return { container, cell };
}

const classes = (element: HTMLElement | null) => element!.className.split(/\s+/);

describe("dashboard Author, First published and Last edited cells", () => {
  it("leaves the Author cell off phone cards when the author made the last edit, and says so in Last edited", async () => {
    const { container, cell } = renderCells();
    expect(classes(cell("Author"))).toContain(adminTable.phoneHidden);
    expect(cell("Last edited")).toBeNull();
    const edited = cell("Last edited by author")!;
    expect(classes(edited)).not.toContain(adminTable.phoneHidden);
    expect(edited.querySelector("time")?.textContent).toBe("Dec 21, 2026");
    expect(edited.textContent).toBe("Dec 21, 2026Jordan Rivera");
    // First published stays off phone cards unless the list is sorted by it.
    expect(classes(cell("First published"))).toContain(adminTable.phoneHidden);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows Author on phone cards when someone else made the last edit", () => {
    const { cell } = renderCells({ editorName: "Sam Patel", editorId: "account-2" });
    expect(cell("Author")?.textContent).toBe("Jordan Rivera");
    expect(classes(cell("Author"))).not.toContain(adminTable.phoneHidden);
    expect(cell("Last edited")?.textContent).toBe("Dec 21, 2026Sam Patel");
  });

  it("doesn't treat an unrecorded author and editor as the same person", () => {
    const { cell } = renderCells({ authorName: null, authorId: null, editorName: null, editorId: null });
    expect(cell("Author")?.textContent).toBe("Not recorded");
    expect(classes(cell("Author"))).not.toContain(adminTable.phoneHidden);
    expect(cell("Last edited")?.textContent).toBe("Dec 21, 2026Editor not recorded");
  });

  it("tells apart two accounts with the same display name", () => {
    const { cell } = renderCells({ editorId: "account-2" });
    expect(classes(cell("Author"))).not.toContain(adminTable.phoneHidden);
    expect(cell("Last edited by author")).toBeNull();
    expect(cell("Last edited")?.textContent).toBe("Dec 21, 2026Jordan Rivera");
  });

  it("shows First published on phone cards when the list is sorted by it", () => {
    const { cell } = renderCells({ sortedByPublished: true });
    expect(classes(cell("First published"))).not.toContain(adminTable.phoneHidden);
    expect(cell("First published")?.textContent).toBe("Dec 19, 2026");
  });

  it("shows editors only the dates", () => {
    const { cell } = renderCells({ showAttribution: false });
    expect(cell("Author")).toBeNull();
    expect(cell("Last edited")?.textContent).toBe("Dec 21, 2026");
  });
});
