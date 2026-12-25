import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import NeedMoreHelp, { HelpDeskBand } from "@/components/NeedMoreHelp";
import { axeViolations } from "./axe";
import { setClipboard } from "./clipboard";
import { IT_SUPPORT_URL, KACE_PORTAL_URL, SUPPORT_HOURS, SUPPORT_PHONE, telHref } from "@/lib/site-links";

function panel() {
  return screen.getByRole("region", { name: "Contact the Help Desk" });
}

function stubClipboard(writeText: (text: string) => Promise<void>) {
  const spy = vi.fn(writeText);
  setClipboard({ writeText: spy });
  return spy;
}

describe("NeedMoreHelp", () => {
  it("links to the KACE portal and the Help Desk contact page in the same tab", () => {
    render(<NeedMoreHelp />);
    const ticket = within(panel()).getByRole("link", { name: "Submit a ticket" });
    const contact = within(panel()).getByRole("link", { name: "Help Desk contact information" });

    expect(ticket).toHaveProperty("href", KACE_PORTAL_URL);
    expect(contact).toHaveProperty("href", IT_SUPPORT_URL);
    for (const link of [ticket, contact]) expect(link.hasAttribute("target")).toBe(false);
    expect(within(panel()).getByRole("heading", { level: 2 }).id).toBe(panel().getAttribute("aria-labelledby"));
  });

  it("shows no phone or hours while they are empty", () => {
    render(<NeedMoreHelp phone="" hours="  " />);
    expect(panel().textContent).not.toMatch(/Phone|Hours/);
    expect(panel().querySelector("dl")).toBeNull();
  });

  it("ships with empty phone and hours until someone fills them in", () => {
    // Don't guess these: copy them from the IT support page into lib/site-links.ts.
    expect({ SUPPORT_PHONE, SUPPORT_HOURS }).toEqual({ SUPPORT_PHONE: "", SUPPORT_HOURS: "" });
  });

  it("shows the phone as a tel: link and the hours once they are set", () => {
    render(<NeedMoreHelp phone="(000) 000-0000" hours="Weekdays" />);
    expect(within(panel()).getByRole("link", { name: "(000) 000-0000" })).toHaveProperty("href", "tel:0000000000");
    expect(panel().textContent).toContain("Weekdays");
  });

  it("says what to do in one line, then asks for the page's link when there's a copy button", () => {
    const { unmount } = render(<NeedMoreHelp />);
    expect(panel().querySelector("p")!.textContent).toBe(
      "Can’t find an answer in the guides? Submit a ticket. Copy the link to this page first and paste it into the ticket, so they know which page you were on.",
    );
    unmount();
    render(<NeedMoreHelp showCopyLink={false} />);
    expect(panel().querySelector("p")!.textContent).toBe("Can’t find an answer in the guides? Submit a ticket.");
  });

  it("can use a level 3 heading and leave out the copy button", () => {
    render(<NeedMoreHelp headingId="dialog-help" headingLevel={3} showCopyLink={false} />);
    expect(within(panel()).getByRole("heading", { level: 3 }).id).toBe("dialog-help");
    expect(screen.queryByRole("button", { name: "Copy link to this page" })).toBeNull();
  });

  it("copies the page address and announces it", async () => {
    // After setup, which attaches its own clipboard stub.
    const user = userEvent.setup();
    const writeText = stubClipboard(() => Promise.resolve());
    render(<NeedMoreHelp />);
    const status = within(panel()).getByRole("status");
    expect(status.textContent).toBe("");

    await user.click(screen.getByRole("button", { name: "Copy link to this page" }));
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(status.textContent).toBe("Link copied. Paste it into your ticket.");
    expect(status.className).toContain("sr-only");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows the address to copy by hand when the clipboard refuses", async () => {
    const user = userEvent.setup();
    stubClipboard(() => Promise.reject(new DOMException("Denied", "NotAllowedError")));
    render(<NeedMoreHelp />);

    await user.click(screen.getByRole("button", { name: "Copy link to this page" }));
    const status = within(panel()).getByRole("status");
    expect(status.textContent).toMatch(/Couldn’t copy the link/);
    expect(status.className).not.toContain("sr-only");
    expect(screen.getByRole("textbox", { name: "Link to this page" })).toHaveProperty("value", window.location.href);
  });

  it("shows the address to copy by hand when there is no clipboard", async () => {
    const user = userEvent.setup();
    setClipboard(undefined);
    render(<NeedMoreHelp />);

    await user.click(screen.getByRole("button", { name: "Copy link to this page" }));
    expect(within(panel()).getByRole("status").textContent).toMatch(/Couldn’t copy the link/);
    expect(screen.getByRole("textbox", { name: "Link to this page" })).toHaveProperty("value", window.location.href);
  });
});

describe("HelpDeskBand", () => {
  it("has the panel's heading and first line, and one Submit a ticket button", () => {
    render(<main><HelpDeskBand /></main>);
    const band = panel();
    expect(within(band).getByRole("heading", { level: 2 }).id).toBe(band.getAttribute("aria-labelledby"));
    expect(band.querySelector("p")!.textContent).toBe("Can’t find an answer in the guides? Submit a ticket.");
    expect(within(band).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Submit a ticket ", KACE_PORTAL_URL],
    ]);
    expect(within(band).queryByRole("button")).toBeNull();
  });

  it("has no axe violations", async () => {
    const { container } = render(<main><HelpDeskBand /></main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("telHref", () => {
  it("keeps the digits and a leading plus", () => {
    expect(telHref("+1 (000) 000-0000")).toBe("tel:+10000000000");
    expect(telHref("Call us")).toBeUndefined();
  });
});
