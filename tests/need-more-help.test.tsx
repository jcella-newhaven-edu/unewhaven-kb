import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import NeedMoreHelp, { HelpDeskBand } from "@/components/NeedMoreHelp";
import { axeViolations } from "./axe";
import { setClipboard } from "./clipboard";
import SupportContacts from "@/components/SupportContacts";
import { IT_SUPPORT_URL, KACE_PORTAL_URL, SUPPORT_CONTACTS, phoneText, telHref } from "@/lib/site-links";

function panel() {
  return screen.getByRole("region", { name: "Contact the Help Desk" });
}

function stubClipboard(writeText: (text: string) => Promise<void>) {
  const spy = vi.fn(writeText);
  setClipboard({ writeText: spy });
  return spy;
}

describe("NeedMoreHelp", () => {
  it("links to the KACE portal and the IT support page in the same tab", () => {
    render(<NeedMoreHelp />);
    const ticket = within(panel()).getByRole("link", { name: "Submit a ticket" });
    const contact = within(panel()).getByRole("link", { name: "All IT support contacts" });

    expect(ticket).toHaveProperty("href", KACE_PORTAL_URL);
    expect(contact).toHaveProperty("href", IT_SUPPORT_URL);
    for (const link of within(panel()).getAllByRole("link")) expect(link.hasAttribute("target")).toBe(false);
    expect(within(panel()).getByRole("heading", { level: 2 }).id).toBe(panel().getAttribute("aria-labelledby"));
    expect(within(panel()).queryByRole("heading", { name: /contact information/ })).toBeNull();
  });

  it("lists the Help Desk and Student Technical Support, each under a heading naming who it helps", () => {
    render(<NeedMoreHelp />);
    expect(within(panel()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Faculty and staff: Help Desk",
      "Students: Student Technical Support",
    ]);
    // Links in order: the ticket, each team's phone and email, then the IT support page.
    expect(within(panel()).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Submit a ticket ", KACE_PORTAL_URL],
      ["(203) 932-8324, option\u00a04", "tel:+12039328324"],
      ["help@newhaven.edu", "mailto:help@newhaven.edu"],
      ["(203) 932-8324, option\u00a03", "tel:+12039328324"],
      ["studenttechsupport@newhaven.edu", "mailto:studenttechsupport@newhaven.edu"],
      ["All IT support contacts ", IT_SUPPORT_URL],
    ]);
  });

  it("names each phone and email link by its visible text and its team", () => {
    render(<NeedMoreHelp />);
    const names = within(panel()).getAllByRole("link").map((link) => link.getAttribute("aria-label")).filter(Boolean);
    expect(names).toEqual([
      "(203) 932-8324, option\u00a04, Help Desk",
      "help@newhaven.edu, Help Desk",
      "(203) 932-8324, option\u00a03, Student Technical Support",
      "studenttechsupport@newhaven.edu, Student Technical Support",
    ]);
    // The address, without the space Chrome adds at the <wbr>, so voice control can say it.
    expect(within(panel()).getByRole("link", { name: "help@newhaven.edu, Help Desk" }).querySelector("wbr")).not.toBeNull();
  });

  it("shows each team's hours, and a location only for Student Technical Support", () => {
    render(<NeedMoreHelp />);
    const [helpDesk, students] = within(panel()).getAllByRole("heading", { level: 3 }).map((h) => h.parentElement!);
    const rows = (group: HTMLElement) =>
      [...group.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]);

    expect(rows(helpDesk)).toEqual([
      ["Phone", "(203) 932-8324, option\u00a04"],
      ["Email", "help@newhaven.edu"],
      ["Hours", "Monday to Friday, 8:30 a.m. to 4:30 p.m."],
    ]);
    expect(rows(students)).toEqual([
      ["Phone", "(203) 932-8324, option\u00a03"],
      ["Email", "studenttechsupport@newhaven.edu"],
      ["Hours", "Monday to Friday, 8:30 a.m. to 4:30 p.m."],
      ["Location", "Maxcy Hall, Room 109"],
    ]);
  });

  it("ships with the contact details the IT department gave", () => {
    // Don't guess these: copy changes from the IT department into lib/site-links.ts.
    expect(SUPPORT_CONTACTS).toEqual([
      {
        audience: "Faculty and staff",
        serves: "faculty_staff",
        team: "Help Desk",
        phone: "(203) 932-8324",
        phoneOption: "4",
        email: "help@newhaven.edu",
        hours: "Monday to Friday, 8:30 a.m. to 4:30 p.m.",
      },
      {
        audience: "Students",
        serves: "students",
        team: "Student Technical Support",
        phone: "(203) 932-8324",
        phoneOption: "3",
        email: "studenttechsupport@newhaven.edu",
        hours: "Monday to Friday, 8:30 a.m. to 4:30 p.m.",
        location: "Maxcy Hall, Room 109",
      },
    ]);
  });

  it("uses level 4 team headings under the search dialog's level 3 heading", () => {
    render(<NeedMoreHelp headingId="dialog-help" headingLevel={3} showCopyLink={false} />);
    expect(within(panel()).getAllByRole("heading", { level: 3 }).map((h) => h.id)).toEqual(["dialog-help"]);
    expect(within(panel()).getAllByRole("heading", { level: 4 })).toHaveLength(2);
    expect(within(panel()).getAllByRole("link", { name: /^\(203\) 932-8324/ })).toHaveLength(2);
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

  it("lists no phone or email", () => {
    render(<main><HelpDeskBand /></main>);
    expect(panel().querySelector("dl")).toBeNull();
  });
});

describe("SupportContacts", () => {
  it("leaves out the hours and location lines and the tel: link when they're empty", () => {
    render(<SupportContacts headingLevel={3} contacts={[
      { audience: "Everyone", serves: "students", team: "Example team", phone: "Ask at the desk", phoneOption: "", email: "team@example.edu", hours: " ", location: " " },
    ]} />);
    expect([...document.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual(["Phone", "Email"]);
    expect(screen.getByText("Ask at the desk").closest("a")).toBeNull();
    expect(screen.getByRole("link", { name: "team@example.edu, Example team" })).toHaveProperty("href", "mailto:team@example.edu");
  });

  it("has no axe violations at either heading level", async () => {
    for (const level of [3, 4] as const) {
      const { container, unmount } = render(<main><h2>Help</h2>{level === 4 && <h3>More</h3>}<SupportContacts headingLevel={level} /></main>);
      expect(await axeViolations(container)).toEqual([]);
      unmount();
    }
  });
});

describe("telHref", () => {
  it("keeps the digits and a leading plus", () => {
    expect(telHref("+1 (000) 000-0000")).toBe("tel:+10000000000");
    expect(telHref("Call us")).toBeUndefined();
  });

  it("adds +1 to a 10-digit number and leaves other lengths alone", () => {
    expect(telHref("(203) 932-8324")).toBe("tel:+12039328324");
    expect(telHref("932-8324")).toBe("tel:9328324");
  });
});

describe("phoneText", () => {
  it("adds the option after a comma, keeping \"option\" and its number together", () => {
    expect(phoneText({ phone: " (203) 932-8324 ", phoneOption: " 4 " })).toBe("(203) 932-8324, option\u00a04");
    expect(phoneText({ phone: "(203) 932-8324", phoneOption: "" })).toBe("(203) 932-8324");
  });
});
