import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActionError } from "@/app/admin/admin-feedback";

describe("ActionError", () => {
  it("shows nothing without an error", () => {
    const { container } = render(<ActionError state={{}} />);
    expect(container.innerHTML).toBe("");
  });

  it("interrupts with the error on the admin's message panel", () => {
    const { getByRole } = render(<ActionError state={{ error: "The alert could not be saved. Try again." }} />);
    const alert = getByRole("alert");
    expect(alert.textContent).toContain("The alert could not be saved. Try again.");
    expect(alert.className).toContain("bg-kb-panel");
    expect(alert.querySelector("a")).toBeNull();
  });

  it("links to sign in again in a new tab when the session expired", () => {
    const { getByRole } = render(
      <ActionError state={{ error: "Sign in with an administrator account to manage the trash.", signInRequired: true }} retry="delete again" keepsChanges={false} />,
    );
    const alert = getByRole("alert");
    expect(getByRole("link", { name: "Sign in again" }).getAttribute("target")).toBe("_blank");
    expect(alert.textContent).toContain("in a new tab, then delete again.");
    expect(alert.textContent).not.toContain("Your changes are still here.");
  });
});
