import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { adminStyles, adminTable } from "@/app/admin/admin-styles";
import { DeleteAlert, EndAlert } from "@/app/admin/alerts/alert-controls";
import { PurgeArticle, RestoreArticle } from "@/app/admin/trash/trash-controls";
import { TrashView } from "@/app/admin/trash/trash-view";
import { axeViolations } from "./axe";

vi.mock("@/lib/admin/alert-actions", () => ({ endSiteAlert: vi.fn(), deleteSiteAlert: vi.fn() }));
vi.mock("@/lib/admin/trash-actions", () => ({ restoreArticle: vi.fn(), purgeArticle: vi.fn() }));

const message = "Email is down";
const target = { slug: "vpn", title: "Connect to the VPN", deletedToken: "1" };

function expectRowButton(button: HTMLElement, { danger }: { danger: boolean }) {
  expect(button.className).toContain(adminStyles.rowAction);
  expect(button.className).toContain(adminStyles.rowActionText);
  expect(button.className).toContain("button--outline");
  // No soft fills: they were too faint against the row.
  expect(button.className).not.toMatch(/button--(secondary|danger-soft)/);
  if (danger) expect(button.className).toContain(adminStyles.rowActionDanger);
  else expect(button.className).not.toContain(adminStyles.rowActionDanger);
}

describe("Service alert and Trash row buttons", () => {
  it("use the shared outlined row style, with red only on the delete buttons' hover and focus", async () => {
    const { container } = render(
      <table aria-label="Alerts">
        <tbody>
          <tr>
            <td className={adminTable.actions}>
              <div className={adminTable.actionList}>
                <EndAlert id="1" message={message} />
                <DeleteAlert id="1" message={message} />
                <RestoreArticle {...target} />
                <PurgeArticle {...target} />
              </div>
            </td>
          </tr>
        </tbody>
      </table>,
    );

    expectRowButton(screen.getByRole("button", { name: `End now: ${message}` }), { danger: false });
    expectRowButton(screen.getByRole("button", { name: `Delete: ${message}` }), { danger: true });
    expectRowButton(screen.getByRole("button", { name: `Restore ${target.title}` }), { danger: false });
    expectRowButton(screen.getByRole("button", { name: `Delete permanently: ${target.title}` }), { danger: true });
    // The visible labels say what each does, so colour is never the only cue.
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["End now", "Delete", "Restore", "Delete permanently"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("still asks before deleting", async () => {
    const user = userEvent.setup();
    render(<DeleteAlert id="1" message={message} />);
    await user.click(screen.getByRole("button", { name: `Delete: ${message}` }));
    expect(within(await screen.findByRole("alertdialog")).getByRole("heading", { name: "Delete this alert?" })).toBeTruthy();
  });

  it("still asks before deleting an article permanently", async () => {
    const user = userEvent.setup();
    render(<PurgeArticle {...target} />);
    await user.click(screen.getByRole("button", { name: `Delete permanently: ${target.title}` }));
    expect(within(await screen.findByRole("alertdialog")).getByRole("heading", { name: "Delete this article permanently?" })).toBeTruthy();
  });

  it("sit in the shared actions row on the Trash page", () => {
    render(
      <TrashView
        articles={[{ ...target, deletedToken: "2026-12-20T14:30:00.000000Z", topicTitle: "Network", wasPublished: true, deletedAt: new Date("2026-12-20T14:30:00Z"), deletedByName: "Pat Admin" }]}
        now={new Date("2026-12-24T15:00:00Z")}
        notice={null}
      />,
    );
    const restore = screen.getByRole("button", { name: `Restore ${target.title}` });
    const purge = screen.getByRole("button", { name: `Delete permanently: ${target.title}` });
    const list = restore.closest("td")!.firstElementChild!;
    expect(list.className).toBe(adminTable.actionList);
    expect(list.contains(purge)).toBe(true);
  });
});
