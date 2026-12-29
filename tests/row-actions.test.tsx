import { readFileSync } from "node:fs";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArticleStatusChips from "@/app/admin/article-status";
import { adminStyles, adminTable } from "@/app/admin/admin-styles";
import { ArticleRowActions } from "@/app/admin/article-row-actions";
import { DeleteTopic } from "@/app/admin/topics/delete";
import { axeViolations } from "./axe";

type Action = (previous: object, form: FormData) => Promise<object>;
const actions = vi.hoisted(() => ({
  trashArticle: vi.fn<Action>(),
  duplicateArticle: vi.fn<Action>(),
  markArticleReviewed: vi.fn<Action>(),
  deleteTopic: vi.fn<Action>(),
}));

vi.mock("@/lib/admin/article-actions", () => ({ trashArticle: actions.trashArticle, duplicateArticle: actions.duplicateArticle }));
vi.mock("@/lib/admin/review-actions", () => ({ markArticleReviewed: actions.markArticleReviewed }));
vi.mock("@/lib/admin/topic-actions", () => ({ deleteTopic: actions.deleteTopic }));

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset();
});

const title = "Connect to the VPN";

const admin = { canReview: true, canTrash: true };
const editor = { canReview: true, canTrash: false };
const studentWorker = { canReview: false, canTrash: false };

function ArticleRow({ published = true, reviewToken = "2", ...permissions }: { published?: boolean; reviewToken?: string; canReview: boolean; canTrash: boolean }) {
  return (
    <table aria-label="Articles">
      <tbody>
        <tr className={adminTable.row}>
          <th scope="row" className={adminTable.name}>{title}</th>
          <td className={adminTable.actions}>
            <ArticleRowActions
              slug="vpn"
              title={title}
              sourceTitle={title}
              published={published}
              updatedToken="1"
              reviewToken={reviewToken}
              draftToken=""
              returnQuery="status=published"
              {...permissions}
            />
          </td>
        </tr>
      </tbody>
    </table>
  );
}

const moreActions = () => screen.getByRole("button", { name: `More actions for ${title}` });

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(moreActions());
  return screen.findByRole("menu", { name: `More actions for ${title}` });
}

const itemNames = (menu: HTMLElement) => within(menu).getAllByRole("menuitem").map((item) => item.textContent);

describe("an Articles row's actions", () => {
  it("shows Edit and a More actions button in the shared outlined style, named for the article", async () => {
    const { container } = render(<ArticleRow {...admin} />);
    const edit = screen.getByRole("link", { name: `Edit ${title}` });
    const more = moreActions();

    expect(edit.getAttribute("href")).toBe("/admin/articles/vpn");
    // The visible label starts the accessible name.
    expect(edit.textContent).toBe("Edit");
    expect(edit.className).toContain(adminStyles.rowAction);
    expect(edit.className).toContain(adminStyles.rowActionText);
    expect(more.className).toContain(adminStyles.rowAction);
    expect(more.className).toContain(adminStyles.rowActionIcon);
    expect(more.className).toContain("button--outline");
    expect(more.getAttribute("aria-haspopup")).toBe("true");
    // Only two buttons in the row now, whatever the role.
    expect(within(container.querySelector("td")!).getAllByRole("button")).toHaveLength(1);
    expect(within(container.querySelector("td")!).getAllByRole("link")).toHaveLength(1);
    // The actions cell spans a phone card without a label.
    expect(edit.closest("td")?.hasAttribute("data-label")).toBe(false);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("names More actions in a tooltip on keyboard focus", async () => {
    const user = userEvent.setup();
    render(<ArticleRow {...admin} />);

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: `Edit ${title}` }));
    await user.tab();
    expect(document.activeElement).toBe(moreActions());
    expect((await screen.findByRole("tooltip")).textContent).toBe("More actions");
  });

  it("lists an administrator's actions in order, with Move to trash last, set apart and in red", async () => {
    const user = userEvent.setup();
    render(<ArticleRow {...admin} />);
    const menu = await openMenu(user);

    expect(itemNames(menu)).toEqual(["Mark reviewed", "Duplicate", "View live page", "Move to trash"]);
    expect(within(menu).getByRole("separator")).toBeTruthy();
    const trash = within(menu).getByRole("menuitem", { name: "Move to trash" });
    expect(trash.className).toContain("menu-item--danger");
    expect(trash.className).toContain("text-danger-soft-foreground");
    expect(within(menu).getByRole("menuitem", { name: "View live page" }).getAttribute("href")).toBe("/articles/vpn");
    expect(await axeViolations(menu)).toEqual([]);
  });

  it("leaves out Move to trash for editors, and Mark reviewed too for student workers", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ArticleRow {...editor} />);
    expect(itemNames(await openMenu(user))).toEqual(["Mark reviewed", "Duplicate", "View live page"]);
    await user.keyboard("{Escape}");
    unmount();

    render(<ArticleRow {...studentWorker} />);
    const menu = await openMenu(user);
    expect(itemNames(menu)).toEqual(["Duplicate", "View live page"]);
    expect(within(menu).queryByRole("separator")).toBeNull();
  });

  it("offers View live page only for published articles", async () => {
    const user = userEvent.setup();
    render(<ArticleRow {...studentWorker} published={false} />);
    expect(itemNames(await openMenu(user))).toEqual(["Duplicate"]);
  });

  it("opens each action's own dialog from the menu, and puts focus back on More actions when it closes", async () => {
    const user = userEvent.setup();
    render(<ArticleRow {...admin} />);

    await user.click(within(await openMenu(user)).getByRole("menuitem", { name: "Mark reviewed" }));
    const review = await screen.findByRole("dialog");
    expect(within(review).getByRole("heading", { name: "Mark article reviewed" })).toBeTruthy();
    expect(within(review).getByText(title)).toBeTruthy();
    await user.click(within(review).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(moreActions()));

    await user.click(within(await openMenu(user)).getByRole("menuitem", { name: "Duplicate" }));
    expect(within(await screen.findByRole("alertdialog")).getByRole("heading", { name: "Duplicate this article?" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    await user.click(within(await openMenu(user)).getByRole("menuitem", { name: "Move to trash" }));
    const trash = await screen.findByRole("alertdialog");
    expect(within(trash).getByRole("heading", { name: "Move this article to the trash?" })).toBeTruthy();
    expect(actions.trashArticle).not.toHaveBeenCalled();
  });

  it("works from the keyboard: Enter opens the menu, arrows move, Enter picks", async () => {
    const user = userEvent.setup();
    render(<ArticleRow {...editor} />);
    moreActions().focus();
    await user.keyboard("{Enter}");
    const menu = await screen.findByRole("menu");
    expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "Mark reviewed" }));
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "Duplicate" }));
    await user.keyboard("{Enter}");
    expect(within(await screen.findByRole("alertdialog")).getByRole("heading", { name: "Duplicate this article?" })).toBeTruthy();
  });

  it("still submits Mark reviewed with the row's tokens and the list's filters", async () => {
    actions.markArticleReviewed.mockResolvedValue({ error: "Someone else changed this article. Reload it and try again." });
    const user = userEvent.setup();
    render(<ArticleRow {...editor} />);
    await user.click(within(await openMenu(user)).getByRole("menuitem", { name: "Mark reviewed" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Mark reviewed" }));
    const [, form] = actions.markArticleReviewed.mock.calls[0];
    expect(Object.fromEntries(form.entries())).toEqual({ slug: "vpn", updatedToken: "1", reviewToken: "2", returnQuery: "status=published", reviewDueOn: "" });
    expect(await within(dialog).findByText(/Reload it and try again/)).toBeTruthy();
  });

  it("closes Mark reviewed once the review is recorded, and puts focus back on More actions", async () => {
    // A recorded review redirects back to the same list: the same row, with a new review token.
    actions.markArticleReviewed.mockResolvedValue({});
    const user = userEvent.setup();
    const { rerender } = render(<ArticleRow {...editor} />);
    await user.click(within(await openMenu(user)).getByRole("menuitem", { name: "Mark reviewed" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Mark reviewed" }));
    expect(actions.markArticleReviewed).toHaveBeenCalledTimes(1);

    rerender(<ArticleRow {...editor} reviewToken="3" />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(moreActions()));
    // A later review opens a fresh dialog with the new token.
    await user.click(within(await openMenu(user)).getByRole("menuitem", { name: "Mark reviewed" }));
    const again = await screen.findByRole("dialog");
    expect((again.querySelector('input[name="reviewToken"]') as HTMLInputElement).value).toBe("3");
  });

  it("keeps another dialog open when the review token changes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ArticleRow {...admin} />);
    await user.click(within(await openMenu(user)).getByRole("menuitem", { name: "Duplicate" }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    rerender(<ArticleRow {...admin} reviewToken="3" />);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });
});

describe("admin row actions", () => {
  it("explains a blocked topic delete to keyboard and touch users too: focusable, with a tooltip and a note on press", async () => {
    const user = userEvent.setup();
    const reason = "Move or remove its articles first.";
    const { container } = render(<DeleteTopic compact slug="printing" title="Printing" updatedToken="1" blockedReason={reason} />);
    const button = screen.getByRole("button", { name: `Delete Printing. ${reason}` });
    // Marked unavailable, but not disabled, so it can take focus.
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.className).toContain(adminStyles.rowAction);
    expect(button.className).not.toContain(adminStyles.rowActionDanger);
    expect(button.parentElement?.hasAttribute("title")).toBe(false);
    expect(await axeViolations(container)).toEqual([]);

    await user.tab();
    expect(document.activeElement).toBe(button);
    expect((await screen.findByRole("tooltip")).textContent).toBe("Can’t delete yet");

    await user.click(button);
    const note = await screen.findByRole("dialog", { name: "Why Printing can’t be deleted" });
    expect(note.textContent).toBe(`Printing can’t be deleted yet.${reason}`);
    // Nothing that would delete it.
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await axeViolations(note)).toEqual([]);
  });

  it("offers a topic delete with a tooltip when nothing blocks it", async () => {
    const user = userEvent.setup();
    render(<DeleteTopic compact slug="printing" title="Printing" updatedToken="1" />);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete Printing" }));
    expect((await screen.findByRole("tooltip")).textContent).toBe("Delete topic");
  });
});

describe("the row action style", () => {
  const classes = (value: string) => value.split(" ");

  it("has a visible edge in the control-line colour, heading-coloured content and a hover tint", () => {
    expect(classes(adminStyles.rowAction)).toEqual(expect.arrayContaining(["border", "border-kb-control-line", "text-kb-heading", "hover:bg-kb-hover"]));
    // No fill at rest, so the edge and content carry the contrast (tests/control-contrast.test.ts).
    expect(classes(adminStyles.rowAction).filter((name) => name.startsWith("bg-"))).toEqual([]);
  });

  it("is 32 pixels tall, and 44 on phone cards, for icon and text buttons alike", () => {
    expect(classes(adminStyles.rowAction)).toEqual(expect.arrayContaining(["h-8", "max-table:h-11"]));
    expect(classes(adminStyles.rowActionIcon)).toEqual(expect.arrayContaining(["w-8", "max-table:w-11"]));
    // Text buttons take their height from rowAction too.
    expect(classes(adminStyles.rowActionText).some((name) => /^(max-\[52rem\]:)?h-/.test(name))).toBe(false);
  });

  it("is a pill, or a circle for an icon alone, like the site's other buttons", () => {
    expect(classes(adminStyles.rowAction)).toContain("rounded-full");
    expect(classes(adminStyles.rowAction).some((name) => /^rounded-(sm|md|lg|xl)$/.test(name))).toBe(false);
  });

  it("turns danger actions red only on hover and keyboard focus, through HeroUI's button variables without !important", () => {
    expect(adminStyles.rowActionDanger).toBe("row-action-danger");
    const css = readFileSync("app/globals.css", "utf8");
    const rule = /\.button\.row-action-danger([^{]*)\{([^}]*)\}/.exec(css);
    expect(rule?.[1]).toContain(":hover");
    expect(rule?.[1]).toContain("[data-focus-visible=\"true\"]");
    // A blocked action (a topic still in use) doesn't look like it would delete.
    expect(rule?.[1]).toContain(':not([aria-disabled="true"])');
    expect(rule?.[2]).toContain("--button-bg: var(--danger-soft);");
    expect(rule?.[2]).toContain("--button-fg: var(--danger-soft-foreground);");
    expect(rule?.[2]).not.toContain("!important");
    // No other class in the admin styles needs !important to beat HeroUI.
    expect(Object.values(adminStyles).some((value) => /(^|\s)\S+!(\s|$)/.test(value))).toBe(false);
  });
});

describe("ArticleStatusChips", () => {
  it("shows only Published or Draft when no review is due", () => {
    const { container, rerender } = render(<ArticleStatusChips published reviewState="upcoming" />);
    expect(container.textContent).toBe("Published");
    rerender(<ArticleStatusChips published={false} reviewState={null} />);
    expect(container.textContent).toBe("Draft");
  });

  it("adds a warning chip that names the review state", async () => {
    const { container, rerender } = render(<ArticleStatusChips published reviewState="overdue" />);
    expect(container.textContent).toBe("PublishedReview overdue");
    expect(screen.getByText("Review overdue").closest(".chip")?.className).toContain("chip--warning");
    expect(await axeViolations(container)).toEqual([]);
    rerender(<ArticleStatusChips published={false} reviewState="today" />);
    expect(container.textContent).toBe("DraftReview due today");
  });
});
