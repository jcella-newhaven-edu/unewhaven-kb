import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import SynonymForm from "@/app/admin/search-synonyms/synonym-form";
import DeleteSynonymGroup from "@/app/admin/search-synonyms/delete-group";
import type { SynonymActionState } from "@/lib/admin/synonym-actions";
import { axeViolations } from "./axe";

type Action = (previous: SynonymActionState, form: FormData) => Promise<SynonymActionState>;
const actions = vi.hoisted(() => ({
  createSynonymGroup: vi.fn<Action>(),
  updateSynonymGroup: vi.fn<Action>(),
  deleteSynonymGroup: vi.fn<Action>(),
}));
vi.mock("@/lib/admin/synonym-actions", () => actions);
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
}));

describe("SynonymForm", () => {
  it("starts a new group with a term from Search insights and shows the server's message on the field", async () => {
    actions.createSynonymGroup.mockResolvedValue({ fieldErrors: { terms: "Enter at least 2 different terms, separated by commas." } });
    const user = userEvent.setup();
    const { container } = render(<SynonymForm initialText="duo, " />);

    const field = screen.getByRole("textbox", { name: "Terms" });
    expect((field as HTMLTextAreaElement).value).toBe("duo, ");
    expect(field.getAttribute("aria-required")).toBe("true");
    expect(screen.getByText(/1 term\./)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Add group" }));
    expect(await screen.findByText("Enter at least 2 different terms, separated by commas.")).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    const submitted = actions.createSynonymGroup.mock.calls[0][1];
    expect(submitted.get("terms")).toBe("duo, ");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("warns before leaving with typed terms or a term added to a group, but not with only the starting term", async () => {
    const leaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const user = userEvent.setup();
    const { unmount } = render(<SynonymForm initialText="duo, " />);
    expect(leaving()).toBe(false);
    await user.type(screen.getByRole("textbox", { name: "Terms" }), "authenticator");
    expect(leaving()).toBe(true);
    unmount();

    render(<SynonymForm group={{ id: "4", updatedToken: "812", terms: ["wifi", "wireless"] }} initialText="wifi, wireless, wlan" />);
    expect(leaving()).toBe(true);
  });

  it("edits a group with its version token and counts the normalized terms", async () => {
    actions.updateSynonymGroup.mockResolvedValue({ error: "This synonym group changed or was removed. Reload the page before trying again." });
    const user = userEvent.setup();
    render(<SynonymForm group={{ id: "4", updatedToken: "812", terms: ["wifi", "wireless"] }} initialText="wifi, wireless" />);

    const field = screen.getByRole("textbox", { name: "Terms" });
    await user.type(field, ", WLAN, wlan");
    expect(screen.getByText(/3 terms\./)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("This synonym group changed or was removed.");
    const submitted = actions.updateSynonymGroup.mock.calls[0][1];
    expect([submitted.get("id"), submitted.get("updatedToken"), submitted.get("terms")]).toEqual(["4", "812", "wifi, wireless, WLAN, wlan"]);
  });
});

describe("DeleteSynonymGroup", () => {
  it("confirms before deleting, naming the group, with focus on Cancel", async () => {
    actions.deleteSynonymGroup.mockResolvedValue({ error: "This synonym group was already deleted. Reload the page." });
    const user = userEvent.setup();
    render(<DeleteSynonymGroup id="4" label="wifi, wireless" />);

    await user.click(screen.getByRole("button", { name: "Delete: wifi, wireless" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete this synonym group?" });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(dialog.textContent).toContain("wifi, wireless");
    expect(await axeViolations(dialog)).toEqual([]);

    await user.click(within(dialog).getByRole("button", { name: "Delete group" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("already deleted");
    expect(actions.deleteSynonymGroup.mock.calls[0][1].get("id")).toBe("4");
  });
});
