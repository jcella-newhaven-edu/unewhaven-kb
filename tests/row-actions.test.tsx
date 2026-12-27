import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArticleStatusChips from "@/app/admin/article-status";
import { adminStyles, adminTable } from "@/app/admin/admin-styles";
import MarkReviewed from "@/app/admin/articles/mark-reviewed";
import { MoveToTrash } from "@/app/admin/articles/move-to-trash";
import { AdminEditLink } from "@/app/admin/row-actions";
import { DeleteTopic } from "@/app/admin/topics/delete";
import { axeViolations } from "./axe";

type Action = (previous: object, form: FormData) => Promise<object>;
const actions = vi.hoisted(() => ({
  trashArticle: vi.fn<Action>(),
  markArticleReviewed: vi.fn<Action>(),
  deleteTopic: vi.fn<Action>(),
}));

vi.mock("@/lib/admin/article-actions", () => ({ trashArticle: actions.trashArticle }));
vi.mock("@/lib/admin/review-actions", () => ({ markArticleReviewed: actions.markArticleReviewed }));
vi.mock("@/lib/admin/topic-actions", () => ({ deleteTopic: actions.deleteTopic }));

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset();
});

const title = "Connect to the VPN";

function ArticleRow() {
  return (
    <table aria-label="Articles">
      <tbody>
        <tr className={adminTable.row}>
          <th scope="row" className={adminTable.name}>{title}</th>
          <td className={adminTable.actions}>
            <div className={adminTable.actionList}>
              <AdminEditLink href="/admin/articles/vpn" title={title} />
              <MarkReviewed slug="vpn" title={title} updatedToken="1" reviewToken="1" returnQuery="" />
              <MoveToTrash compact slug="vpn" title={title} updatedToken="1" />
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

describe("admin row actions", () => {
  it("gives every action the same outlined icon style and a name that says what it acts on", async () => {
    const { container } = render(<ArticleRow />);
    const edit = screen.getByRole("link", { name: `Edit ${title}` });
    const review = screen.getByRole("button", { name: `Mark ${title} reviewed` });
    const trash = screen.getByRole("button", { name: `Move ${title} to the trash` });

    expect(edit.getAttribute("href")).toBe("/admin/articles/vpn");
    for (const action of [edit, review, trash]) {
      expect(action.className).toContain(adminStyles.rowAction);
      expect(action.className).toContain(adminStyles.rowActionIcon);
    }
    expect(review.className).toContain("button--outline");
    expect(trash.className).toContain("button--outline");
    // Red only on hover or focus, never at rest.
    expect(trash.className).toContain(adminStyles.rowActionDanger);
    expect(trash.className).not.toContain("button--danger");
    expect(trash.className.split(" ").filter((name) => name.includes("danger") && !/^(hover|focus-visible):/.test(name))).toEqual([]);
    expect(review.className).not.toContain(adminStyles.rowActionDanger);
    // The actions cell spans a phone card without a label.
    expect(edit.closest("td")?.hasAttribute("data-label")).toBe(false);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows each action's name in a tooltip on keyboard focus", async () => {
    const user = userEvent.setup();
    render(<ArticleRow />);

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: `Edit ${title}` }));
    expect((await screen.findByRole("tooltip")).textContent).toBe("Edit");

    await user.tab();
    expect((await screen.findByRole("tooltip")).textContent).toBe("Mark reviewed");

    await user.tab();
    expect((await screen.findByRole("tooltip")).textContent).toBe("Move to trash");
  });

  it("still opens each action's dialog", async () => {
    const user = userEvent.setup();
    render(<ArticleRow />);

    await user.click(screen.getByRole("button", { name: `Mark ${title} reviewed` }));
    expect(within(await screen.findByRole("dialog")).getByRole("heading", { name: "Mark article reviewed" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: `Move ${title} to the trash` }));
    expect(within(await screen.findByRole("alertdialog")).getByRole("heading", { name: "Move this article to the trash?" })).toBeTruthy();
  });

  it("keeps a blocked topic delete disabled with its reason in the name and a hover title", async () => {
    const reason = "Move or remove its articles first.";
    const { container } = render(<DeleteTopic compact slug="printing" title="Printing" updatedToken="1" blockedReason={reason} />);
    const button = screen.getByRole("button", { name: `Delete Printing. ${reason}` });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.className).toContain(adminStyles.rowAction);
    expect(button.parentElement?.getAttribute("title")).toBe(reason);
    expect(await axeViolations(container)).toEqual([]);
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
    expect(classes(adminStyles.rowAction)).toEqual(expect.arrayContaining(["h-8", "max-[52rem]:h-11"]));
    expect(classes(adminStyles.rowActionIcon)).toEqual(expect.arrayContaining(["w-8", "max-[52rem]:w-11"]));
    // Text buttons take their height from rowAction too.
    expect(classes(adminStyles.rowActionText).some((name) => /^(max-\[52rem\]:)?h-/.test(name))).toBe(false);
  });

  it("turns danger actions red only on hover and keyboard focus", () => {
    expect(classes(adminStyles.rowActionDanger).every((name) => /^(hover|focus-visible):/.test(name))).toBe(true);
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
