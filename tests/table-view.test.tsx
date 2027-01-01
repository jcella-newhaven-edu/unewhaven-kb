import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ColumnResizeHandle, forgetTableViewChoices, HiddenSortNote, TableView, TableViewMenu, TableViewScroll } from "@/app/admin/table-view";
import { articlesView, trashView } from "@/app/admin/table-views";
import { axeViolations } from "./axe";
import { fakeTooltipClock, keyboardFocus, wait } from "./tooltip-through-scroll";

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
                <th key={id} scope="col" data-col={id} aria-label={label} className="relative">
                  <a href={`?sort=${id}`}>Sort by {label}</a>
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
    expect(status.getAttribute("aria-valuenow")).toBe("174");
    expect(status.getAttribute("aria-valuemin")).toBe("112");
    expect(status.getAttribute("aria-valuemax")).toBe("320");
    expect(status.getAttribute("aria-valuetext")).toBe("174 pixels");
    // The Article column takes the space left, and Actions has a fixed width: neither has a handle.
    expect(screen.queryByRole("separator", { name: /Article|Actions/ })).toBeNull();
    expect(screen.getAllByRole("separator")).toHaveLength(6);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("move with the arrow keys, Home and End, and go back to the default with Enter", async () => {
    const user = userEvent.setup();
    const { container } = render(<ArticlesTable />);
    handle("Status").focus();

    // The handle is on the column's start (left) edge: Left moves it out, widening the column.
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("206");
    // Set in rem: 206px at the default text size.
    expect(css(container)).toContain('th[data-col="status"]{width:12.875rem}');
    expect(cookie()).toBe("v1.w-status:206");

    await user.keyboard("{ArrowRight}");
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("190");
    await user.keyboard("{End}");
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("320");
    await user.keyboard("{Home}");
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("112");
    await user.keyboard("{Enter}");
    expect(handle("Status").getAttribute("aria-valuenow")).toBe("174");
    // Back to the default view: the cookie goes.
    expect(cookie()).toBeUndefined();
  });

  it("follow a pointer drag, and a double-click resets the column", () => {
    const { container } = render(<ArticlesTable />);
    const views = handle("Views (30 days)");
    views.setPointerCapture = () => {};
    views.hasPointerCapture = () => true;
    views.releasePointerCapture = () => {};

    // Dragging the start edge left widens the column.
    fireEvent.pointerDown(views, { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(views, { clientX: 440, pointerId: 1 });
    expect(views.getAttribute("aria-valuenow")).toBe("180");
    fireEvent.pointerMove(views, { clientX: 100, pointerId: 1 });
    expect(views.getAttribute("aria-valuenow")).toBe("240");
    fireEvent.pointerUp(views, { pointerId: 1 });
    // Moving after release changes nothing.
    fireEvent.pointerMove(views, { clientX: 900, pointerId: 1 });
    expect(views.getAttribute("aria-valuenow")).toBe("240");
    expect(css(container)).toContain('th[data-col="views"]{width:15rem}');

    fireEvent.doubleClick(views);
    expect(views.getAttribute("aria-valuenow")).toBe("120");
  });

  it("keep the edge under the pointer by scrolling the table when it's wider than its card", () => {
    render(<ArticlesTable />);
    const views = handle("Views (30 days)");
    views.setPointerCapture = () => {};
    views.hasPointerCapture = () => true;
    views.releasePointerCapture = () => {};
    const region = views.closest<HTMLElement>("[data-table-scroll]")!;
    const scrolled: number[] = [];
    let left = 0;
    Object.defineProperty(region, "scrollLeft", {
      get: () => left,
      set: (value: number) => {
        scrolled.push(value - left);
        left = value;
      },
    });
    // The handle starts at x 500 and, like a table at its narrowest, stays there as the column grows.
    views.getBoundingClientRect = () => ({ left: 494, width: 12 }) as DOMRect;

    fireEvent.pointerDown(views, { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(views, { clientX: 460, pointerId: 1 });
    // 40px wider: the edge should be at 460, so the table scrolls 40px on.
    expect(scrolled).toEqual([40]);
    fireEvent.pointerUp(views, { pointerId: 1 });
    // Keyboard resizing doesn't scroll.
    act(() => views.focus());
    fireEvent.keyDown(views, { key: "ArrowLeft" });
    expect(scrolled).toEqual([40]);
  });

  it("aren't read as part of the column's name", () => {
    render(<ArticlesTable />);
    expect(screen.getByRole("columnheader", { name: "Status" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Views (30 days)" })).toBeTruthy();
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
    // HeroUI's toggle buttons, as a group with one choice.
    expect(within(panel).getByRole("radiogroup", { name: "Views" })).toBeTruthy();
    const preset = (name: string) => within(panel).getByRole("radio", { name: new RegExp(`^${name}:`) });
    expect(preset("Default").getAttribute("aria-checked")).toBe("true");
    // The description is part of the name, and only once: not repeated as a tooltip.
    expect(preset("Upkeep").textContent).toBe("Upkeep: Status, reviews and views");
    expect(preset("Upkeep").hasAttribute("title")).toBe(false);
    expect(preset("Upkeep").getAttribute("aria-checked")).toBe("false");

    await user.click(preset("Upkeep"));
    expect(preset("Upkeep").getAttribute("aria-checked")).toBe("true");
    expect(preset("Default").getAttribute("aria-checked")).toBe("false");
    for (const id of ["author", "published", "updated"]) expect(css(container)).toContain(`[data-col="${id}"]{display:none}`);
    expect(cookie()).toBe("v1.h-author-published-updated");

    await user.click(within(panel).getByRole("checkbox", { name: "Author" }));
    expect(within(panel).queryAllByRole("radio", { checked: true })).toHaveLength(0);

    await user.click(within(panel).getByRole("button", { name: "Wider Status column" }));
    await user.click(within(panel).getByRole("button", { name: "Reset to default" }));
    expect(css(container)).not.toContain("display:none");
    expect(css(container)).toContain('th[data-col="status"]{width:10.875rem}');
    expect(cookie()).toBeUndefined();
    // Nothing left to reset: the button stays focusable, marked unavailable.
    expect(within(panel).getByRole("button", { name: "Reset to default" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("sets widths with Narrower and Wider buttons, and resets only the widths", async () => {
    const user = userEvent.setup();
    const { container } = render(<ArticlesTable />);
    const panel = await openMenu(user);
    await user.click(within(panel).getByRole("checkbox", { name: "Views (30 days)" }));
    // HeroUI's number fields show each width, and Narrower and Wider move it 32 pixels.
    const status = within(panel).getByRole("textbox", { name: "Status column width" }) as HTMLInputElement;
    expect(status.value).toBe("174");
    await user.click(within(panel).getByRole("button", { name: "Wider Status column" }));
    await user.click(within(panel).getByRole("button", { name: "Wider Status column" }));
    expect(status.value).toBe("238");
    expect(css(container)).toContain('th[data-col="status"]{width:14.875rem}');
    await user.click(within(panel).getByRole("button", { name: "Narrower Last edited column" }));
    expect(cookie()).toBe("v1.h-views.w-status:238-updated:104");
    expect(within(panel).getByRole("button", { name: "Narrower Last edited column" }).getAttribute("aria-disabled")).toBe("true");

    // A width can be typed, too.
    const views = within(panel).getByRole("textbox", { name: "Last reviewed column width" });
    await user.clear(views);
    await user.type(views, "180{Enter}");
    expect(cookie()).toBe("v1.h-views.w-status:238-updated:104-reviewed:180");

    await user.click(within(panel).getByRole("button", { name: "Reset column widths" }));
    expect(cookie()).toBe("v1.h-views");
    expect(css(container)).toContain('[data-col="views"]{display:none}');
  });

  it("names Narrower and Wider in a tooltip on keyboard focus and hover, through a focus scroll", async () => {
    fakeTooltipClock();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ArticlesTable />);
    const panel = await openMenu(user);
    // The popover hides the page outside it from screen readers, the tooltip's layer included,
    // so the tooltip is found by its role without that filter. Buttons still get it as their description.
    const tooltip = () => screen.queryByRole("tooltip", { hidden: true })?.textContent ?? null;
    const wider = within(panel).getByRole("button", { name: "Wider Status column" });
    const narrower = within(panel).getByRole("button", { name: "Narrower Status column" });

    // The tooltip shows the button's name; the accessible name also says which column.
    await keyboardFocus(narrower);
    expect(tooltip()).toBe("Narrower");
    await keyboardFocus(wider);
    expect(tooltip()).toBe("Wider");
    expect(wider.getAttribute("aria-label")).toBe("Wider Status column");
    expect(wider.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip", { hidden: true }).id);

    // Scrolling the panel to it closes it, and it opens again once the panel is still.
    fireEvent.scroll(panel);
    await wait(0);
    expect(tooltip()).toBeNull();
    await wait(300);
    expect(tooltip()).toBe("Wider");
    fireEvent.keyDown(wider, { key: "Escape" });
    await wait(300);
    expect(tooltip()).toBeNull();

    // Hovering shows it too, and a button at its limit still says what it is.
    const narrowest = within(panel).getByRole("button", { name: "Narrower Last edited column" });
    await user.click(narrowest);
    expect(narrowest.getAttribute("aria-disabled")).toBe("true");
    await wait(300);
    fireEvent.pointerMove(document.body, { pointerType: "mouse" });
    fireEvent.pointerLeave(narrowest, { pointerType: "mouse" });
    const widest = within(panel).getByRole("button", { name: "Wider Author column" });
    fireEvent.pointerEnter(widest, { pointerType: "mouse" });
    fireEvent.mouseEnter(widest);
    await wait(400);
    expect(tooltip()).toBe("Wider");
  });

  it("doesn't offer Author to someone without the column, nor change it for them", async () => {
    const user = userEvent.setup();
    render(<ArticlesTable available={all.filter((id) => id !== "author")} />);
    const panel = await openMenu(user);
    expect(within(panel).queryByRole("checkbox", { name: "Author" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Wider Author column" })).toBeNull();

    // An editor's Upkeep view leaves Author alone for whoever uses this browser next.
    await user.click(within(panel).getByRole("radio", { name: /^Upkeep:/ }));
    expect(cookie()).toBe("v1.h-published-updated");
    await user.click(within(panel).getByRole("checkbox", { name: "First published" }));
    await user.click(within(panel).getByRole("checkbox", { name: "Last edited" }));
    expect(within(panel).getByRole("radio", { name: /^Default:/ }).getAttribute("aria-checked")).toBe("true");
    expect(within(panel).getByRole("button", { name: "Reset to default" }).getAttribute("aria-disabled")).toBe("true");
    expect(cookie()).toBeUndefined();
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

describe("the scrolling area", () => {
  it("is positioned, so absolute content inside the table, like screen-reader-only text, can't widen the page", () => {
    render(<ArticlesTable />);
    const region = screen.getByRole("table", { name: "Articles" }).closest<HTMLElement>("[data-table-scroll]")!;
    // jsdom loads no Tailwind, so the class stands for position: relative. Without it the
    // containing block is the unclipped wrapper around the scrolling area and its shades.
    expect(region.className.split(/\s+/)).toContain("relative");
    expect(region.className.split(/\s+/)).toContain("overflow-x-auto");
  });
});

describe("the hidden sort note", () => {
  it("appears only while the sorted column is hidden, with a button to show it", async () => {
    const user = userEvent.setup();
    render(<ArticlesTable initial="v1.h-views" />);
    expect(screen.getByText(/Sorted by Views \(30 days\), descending\. That column is hidden\./)).toBeTruthy();
    const show = screen.getByRole("button", { name: "Show Views (30 days)" });
    // HeroUI's pill button, 44px tall on phones and touch screens.
    expect(show.className.split(/\s+/)).toEqual(expect.arrayContaining(["button", "button--secondary", "button--sm", "touch:h-11"]));
    await user.click(show);
    await waitFor(() => expect(screen.queryByText(/That column is hidden/)).toBeNull());
    // The button has gone: focus moves to the column's sort link instead of falling to the page.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("link", { name: "Sort by Views (30 days)" })));
  });
});
