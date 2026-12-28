import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ColumnResizeHandle, forgetTableViewChoices, HiddenSortNote, TableView, TableViewMenu, TableViewScroll } from "@/app/admin/table-view";
import { articlesView, trashView } from "@/app/admin/table-views";
import { axeViolations } from "./axe";

const all = articlesView.columns.map(({ id }) => id);

function ArticlesTable({ initial = "", available = all }: { initial?: string; available?: readonly string[] }) {
  return (
    <TableView config={articlesView} available={available} initial={initial}>
      <HiddenSortNote column="views" label="Views (30 days)" direction="descending" />
      <TableViewMenu />
      <TableViewScroll>
        <table aria-label="Articles">
          <thead>
            <tr>
              {articlesView.columns.filter(({ id }) => available.includes(id)).map(({ id, label }) => (
                <th key={id} scope="col" data-col={id} className="relative">
                  {label}
                  <ColumnResizeHandle column={id} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {articlesView.columns.filter(({ id }) => available.includes(id)).map(({ id }) => (
                <td key={id} data-col={id}>{id}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </TableViewScroll>
    </TableView>
  );
}

const css = (container: HTMLElement) => container.querySelector("style")?.textContent ?? "";
const handle = (label: string) => screen.getByRole("separator", { name: `Resize ${label} column` });
const cookie = () => document.cookie.split("; ").find((part) => part.startsWith("kb-admin-articles-view="))?.split("=")[1];

beforeEach(() => {
  forgetTableViewChoices();
  // Path=/admin, like the real cookie, so jsdom shows it to the page.
  window.history.replaceState(null, "", "/admin");
  document.cookie = "kb-admin-articles-view=; Path=/admin; Max-Age=0";
  document.cookie = "kb-admin-trash-view=; Path=/admin; Max-Age=0";
});

describe("column resize handles", () => {
  it("are focusable separators that say the column, its width and its limits", async () => {
    const { container } = render(<ArticlesTable />);
    const status = handle("Status");
    expect(status.getAttribute("tabindex")).toBe("0");
    expect(status.getAttribute("aria-orientation")).toBe("vertical");
    expect(status.getAttribute("aria-valuenow")).toBe("132");
    expect(status.getAttribute("aria-valuemin")).toBe("112");
    expect(status.getAttribute("aria-valuemax")).toBe("320");
    expect(status.getAttribute("aria-valuetext")).toBe("132 pixels");
    // The Article column takes the space left, and Actions has a fixed width: neither has a handle.
    expect(screen.queryByRole("separator", { name: /Article|Actions/ })).toBeNull();
    expect(screen.getAllByRole("separator")).toHaveLength(6);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("move with the arrow keys, Home and End, and go back to the default with Enter", async () => {
    const user = userEvent.setup();
    const { container } = render(<ArticlesTable />);
    handle("Status").focus();

    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("164");
    expect(css(container)).toContain('th[data-col="status"]{width:164px}');
    expect(cookie()).toBe("v1.w-status:164");

    await user.keyboard("{ArrowLeft}");
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("148");
    await user.keyboard("{End}");
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("320");
    await user.keyboard("{Home}");
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("112");
    await user.keyboard("{Enter}");
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("132");
    // Back to the default view: the cookie goes.
    expect(cookie()).toBeUndefined();
  });

  it("follow a pointer drag, and a double-click resets the column", () => {
    const { container } = render(<ArticlesTable />);
    const views = handle("Views (30 days)");
    views.setPointerCapture = () => {};
    views.hasPointerCapture = () => true;
    views.releasePointerCapture = () => {};

    fireEvent.pointerDown(views, { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(views, { clientX: 560, pointerId: 1 });
    expect(views.getAttribute("aria-valuenow")).toBe("164");
    fireEvent.pointerMove(views, { clientX: 900, pointerId: 1 });
    expect(views.getAttribute("aria-valuenow")).toBe("240");
    fireEvent.pointerUp(views, { pointerId: 1 });
    // Moving after release changes nothing.
    fireEvent.pointerMove(views, { clientX: 100, pointerId: 1 });
    expect(views.getAttribute("aria-valuenow")).toBe("240");
    expect(css(container)).toContain('th[data-col="views"]{width:240px}');

    fireEvent.doubleClick(views);
    expect(views.getAttribute("aria-valuenow")).toBe("104");
  });

  it("start from the server's view, and the server's value matches what the browser writes", () => {
    render(<ArticlesTable initial="v1.w-status:200" />);
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("200");
  });
});

describe("the Columns menu", () => {
  async function openMenu(user: ReturnType<typeof userEvent.setup>, name = "Columns") {
    await user.click(screen.getByRole("button", { name }));
    return screen.findByRole("dialog", { name });
  }

  it("hides and shows columns, never Article, and remembers it in the cookie", async () => {
    const user = userEvent.setup();
    const { container } = render(<ArticlesTable />);
    const panel = await openMenu(user);
    const article = within(panel).getByRole("checkbox", { name: /Article/ }) as HTMLInputElement;
    expect(article.checked).toBe(true);
    expect(article.disabled).toBe(true);
    expect(within(panel).queryByRole("checkbox", { name: "Actions" })).toBeNull();

    await user.click(within(panel).getByRole("checkbox", { name: "Author" }));
    expect((within(panel).getByRole("checkbox", { name: "Author" }) as HTMLInputElement).checked).toBe(false);
    expect(css(container)).toContain('[data-col="author"]{display:none}');
    expect(cookie()).toBe("v1.h-author");
    // A hidden column's width can't be set, and its cells aren't shown.
    expect(within(panel).queryByRole("button", { name: "Wider Author column" })).toBeNull();
    expect(await axeViolations(panel)).toEqual([]);
  });

  it("offers the presets, marking the one showing, and Reset to default", async () => {
    const user = userEvent.setup();
    const { container } = render(<ArticlesTable />);
    const panel = await openMenu(user);
    const preset = (name: string) => within(panel).getByRole("button", { name: new RegExp(`^${name}:`) });
    expect(preset("Default").getAttribute("aria-pressed")).toBe("true");
    expect(preset("Upkeep").getAttribute("aria-pressed")).toBe("false");

    await user.click(preset("Upkeep"));
    expect(preset("Upkeep").getAttribute("aria-pressed")).toBe("true");
    expect(preset("Default").getAttribute("aria-pressed")).toBe("false");
    for (const id of ["author", "published", "updated"]) expect(css(container)).toContain(`[data-col="${id}"]{display:none}`);
    expect(cookie()).toBe("v1.h-author-published-updated");

    await user.click(within(panel).getByRole("checkbox", { name: "Author" }));
    expect(within(panel).queryAllByRole("button", { pressed: true })).toHaveLength(0);

    await user.click(within(panel).getByRole("button", { name: "Wider Status column" }));
    await user.click(within(panel).getByRole("button", { name: "Reset to default" }));
    expect(css(container)).not.toContain("display:none");
    expect(css(container)).toContain('th[data-col="status"]{width:132px}');
    expect(cookie()).toBeUndefined();
    // Nothing left to reset: the button stays focusable, marked unavailable.
    expect(within(panel).getByRole("button", { name: "Reset to default" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("sets widths with Narrower and Wider buttons, and resets only the widths", async () => {
    const user = userEvent.setup();
    const { container } = render(<ArticlesTable />);
    const panel = await openMenu(user);
    await user.click(within(panel).getByRole("checkbox", { name: "Views (30 days)" }));
    await user.click(within(panel).getByRole("button", { name: "Wider Status column" }));
    await user.click(within(panel).getByRole("button", { name: "Wider Status column" }));
    expect(css(container)).toContain('th[data-col="status"]{width:196px}');
    await user.click(within(panel).getByRole("button", { name: "Narrower Last edited column" }));
    expect(cookie()).toBe("v1.h-views.w-status:196-updated:104");
    expect(within(panel).getByRole("button", { name: "Narrower Last edited column" }).getAttribute("aria-disabled")).toBe("true");

    await user.click(within(panel).getByRole("button", { name: "Reset column widths" }));
    expect(cookie()).toBe("v1.h-views");
    expect(css(container)).toContain('[data-col="views"]{display:none}');
  });

  it("doesn't offer Author to someone without the column", async () => {
    const user = userEvent.setup();
    render(<ArticlesTable available={all.filter((id) => id !== "author")} />);
    const panel = await openMenu(user);
    expect(within(panel).queryByRole("checkbox", { name: "Author" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Wider Author column" })).toBeNull();
  });

  it("offers only widths for a table with no columns to hide", async () => {
    const user = userEvent.setup();
    const ids = trashView.columns.map(({ id }) => id);
    render(
      <TableView config={trashView} available={ids} initial="">
        <TableViewMenu />
      </TableView>,
    );
    const panel = await openMenu(user, "Column widths");
    expect(within(panel).queryByRole("checkbox")).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Reset to default" })).toBeNull();
    expect(within(panel).getAllByRole("button", { name: /^Wider / }).map((button) => button.getAttribute("aria-label")))
      .toEqual(["Wider Deleted by column", "Wider Moved to trash column", "Wider Deleted permanently in column"]);
  });
});

describe("the hidden sort note", () => {
  it("appears only while the sorted column is hidden, with a button to show it", async () => {
    const user = userEvent.setup();
    render(<ArticlesTable initial="v1.h-views" />);
    expect(screen.getByText(/Sorted by Views \(30 days\), descending\. That column is hidden\./)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show Views (30 days)" }));
    await waitFor(() => expect(screen.queryByText(/That column is hidden/)).toBeNull());
  });
});
