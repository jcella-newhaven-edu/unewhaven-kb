import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MoveToTrash } from "@/app/admin/articles/move-to-trash";
import { TrashView } from "@/app/admin/trash/trash-view";
import type { TrashedArticle } from "@/lib/admin/trash";
import { axeViolations } from "./axe";

type Action = (previous: object, form: FormData) => Promise<object>;
const actions = vi.hoisted(() => ({
  trashArticle: vi.fn<Action>(),
  restoreArticle: vi.fn<Action>(),
  purgeArticle: vi.fn<Action>(),
}));

vi.mock("@/lib/admin/actions", () => ({ trashArticle: actions.trashArticle }));
vi.mock("@/lib/admin/trash-actions", () => ({ restoreArticle: actions.restoreArticle, purgeArticle: actions.purgeArticle }));

const now = new Date("2026-12-24T15:00:00Z");

const articles: TrashedArticle[] = [
  {
    slug: "vpn",
    title: "Connect to the VPN",
    topicTitle: "Network",
    wasPublished: true,
    deletedAt: new Date("2026-12-20T14:30:00Z"),
    deletedToken: "2026-12-20T14:30:00.000000Z",
    deletedByName: "Pat Admin",
  },
  {
    slug: "old-printing",
    title: "Old printing steps",
    topicTitle: "Printing",
    wasPublished: false,
    deletedAt: new Date("2026-11-24T16:00:00Z"),
    deletedToken: "2026-11-24T16:00:00.000000Z",
    deletedByName: null,
  },
];

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset();
});

function hidden(form: HTMLFormElement) {
  return Object.fromEntries(new FormData(form).entries());
}

describe("TrashView", () => {
  it("lists trashed articles with who, when in Eastern Time, whether they were published and days left", async () => {
    const { container } = render(<TrashView articles={articles} now={now} notice={null} />);

    const table = screen.getByRole("table", { name: "Articles in the trash" });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      "Article", "Deleted by", "Moved to trash", "Was published", "Deleted permanently in", "Actions",
    ]);
    const [vpn, printing] = within(table).getAllByRole("row").slice(1);
    expect(within(vpn).getByRole("rowheader").textContent).toBe("Connect to the VPN/articles/vpnNetwork");
    expect(vpn.querySelector('[data-label="Deleted by"]')?.textContent).toBe("Pat Admin");
    expect(within(vpn).getByText("Dec 20, 2026, 9:30 AM EST").getAttribute("datetime")).toBe("2026-12-20T14:30:00.000Z");
    expect(vpn.querySelector('[data-label="Was published"]')?.textContent).toBe("Yes");
    expect(vpn.querySelector('[data-label="Deleted permanently in"]')?.textContent).toBe("26 daysJan 19, 2027, 9:30 AM EST");

    expect(printing.querySelector('[data-label="Deleted by"]')?.textContent).toBe("Not recorded");
    expect(printing.querySelector('[data-label="Was published"]')?.textContent).toBe("No");
    expect(printing.querySelector('[data-label="Deleted permanently in"]')?.textContent).toMatch(/^1 day/);

    expect(within(vpn).getByRole("button", { name: "Restore Connect to the VPN" })).toBeTruthy();
    expect(within(vpn).getByRole("button", { name: "Delete permanently: Connect to the VPN" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when the trash is empty, and shows the restored and deleted notices", async () => {
    const { rerender, container } = render(<TrashView articles={[]} now={now} notice={null} />);
    expect(screen.getByText("The trash is empty.")).toBeTruthy();

    rerender(<TrashView articles={[]} now={now} notice={{ kind: "restored", slug: "vpn" }} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Article restored as a draft.");
    expect(within(status).getByRole("link", { name: "Open the article" }).getAttribute("href")).toBe("/admin/articles/vpn");
    expect(await axeViolations(container)).toEqual([]);

    rerender(<TrashView articles={[]} now={now} notice={{ kind: "purged" }} />);
    expect(screen.getByRole("status").textContent).toContain("Article deleted permanently.");
  });

  it("restores with the article's slug and trash token", async () => {
    actions.restoreArticle.mockResolvedValue({ error: "This article was restored, deleted or changed. Reload the page before trying again." });
    render(<TrashView articles={articles.slice(0, 1)} now={now} notice={null} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Restore Connect to the VPN" }));

    const [, form] = actions.restoreArticle.mock.calls[0];
    expect(Object.fromEntries(form.entries())).toEqual({ slug: "vpn", deletedToken: "2026-12-20T14:30:00.000000Z" });
    expect((await screen.findByRole("alert")).textContent).toContain("Reload the page");
  });

  it("asks before deleting permanently, in an accessible dialog", async () => {
    actions.purgeArticle.mockResolvedValue({ error: "The article could not be deleted. Try again." });
    render(<TrashView articles={articles.slice(0, 1)} now={now} notice={null} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Delete permanently: Connect to the VPN" }));
    const dialog = await waitFor(() => screen.getByRole("alertdialog"));
    expect(within(dialog).getByRole("heading").textContent).toBe("Delete this article permanently?");
    expect(dialog.textContent).toContain("This can’t be undone.");
    expect(await axeViolations(dialog)).toEqual([]);
    expect(actions.purgeArticle).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));
    const [, form] = actions.purgeArticle.mock.calls[0];
    expect(Object.fromEntries(form.entries())).toEqual({ slug: "vpn", deletedToken: "2026-12-20T14:30:00.000000Z" });
    expect(await within(dialog).findByText("The article could not be deleted. Try again.")).toBeTruthy();
  });
});

describe("MoveToTrash", () => {
  it("explains that an administrator can restore the article for 30 days", async () => {
    actions.trashArticle.mockResolvedValue({ error: "This article changed or was removed. Reload the page before trying again." });
    render(<MoveToTrash slug="vpn" title="Connect to the VPN" updatedToken="2026-12-01T15:30:00.000000Z" draftToken="" />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Move to trash" }));
    const dialog = await waitFor(() => screen.getByRole("alertdialog"));
    expect(within(dialog).getByRole("heading").textContent).toBe("Move this article to the trash?");
    expect(dialog.textContent).toContain("An administrator can restore it from Trash for 30 days");
    expect(await axeViolations(dialog)).toEqual([]);

    await user.click(within(dialog).getByRole("button", { name: "Move to trash" }));
    const [, form] = actions.trashArticle.mock.calls[0];
    expect(hidden(dialog.querySelector("form")!)).toEqual(Object.fromEntries(form.entries()));
    expect(Object.fromEntries(form.entries())).toEqual({ slug: "vpn", updatedToken: "2026-12-01T15:30:00.000000Z", draftToken: "" });
    expect(await within(dialog).findByText(/Reload the page/)).toBeTruthy();
  });

  it("names the article on the compact list button", async () => {
    const { container } = render(<MoveToTrash compact slug="vpn" title="Connect to the VPN" updatedToken="2026-12-01T15:30:00.000000Z" />);
    expect(screen.getByRole("button", { name: "Move Connect to the VPN to the trash" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});
