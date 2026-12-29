import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GroupForm from "@/app/admin/getting-started/group-form";
import GroupList, { type GroupRow } from "@/app/admin/getting-started/group-list";
import type { GettingStartedActionState, MoveGettingStartedResult } from "@/lib/admin/getting-started-actions";
import type { RelatedGuideOption } from "@/lib/admin/articles";
import { axeViolations } from "./axe";

type Action = (previous: GettingStartedActionState, form: FormData) => Promise<GettingStartedActionState>;
const actions = vi.hoisted(() => ({
  createGettingStartedGroup: vi.fn<Action>(),
  updateGettingStartedGroup: vi.fn<Action>(),
  deleteGettingStartedGroup: vi.fn<Action>(),
  moveGettingStartedGroup: vi.fn<(id: unknown, direction: unknown) => Promise<MoveGettingStartedResult>>(),
}));
vi.mock("@/lib/admin/getting-started-actions", () => actions);
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
}));

const students: GroupRow = {
  id: "1",
  slug: "students",
  title: "Students",
  externalUrl: "https://studentsupport.newhaven.edu/newstudent/",
  published: true,
  guideSlugs: [],
  publishedGuideCount: 0,
};
const faculty: GroupRow = {
  id: "2",
  slug: "faculty-and-staff",
  title: "Faculty and staff",
  externalUrl: null,
  published: true,
  guideSlugs: ["set-up-duo", "draft-guide"],
  publishedGuideCount: 1,
};
const hiddenPage: GroupRow = { ...faculty, id: "3", slug: "guests", title: "Guests", guideSlugs: ["draft-guide"], publishedGuideCount: 0 };

const options: RelatedGuideOption[] = [
  { slug: "connect-to-wifi", title: "Connect to Wi-Fi", published: true, trashed: false },
  { slug: "draft-guide", title: "Draft guide", published: false, trashed: false },
  { slug: "set-up-duo", title: "Set up Duo", published: true, trashed: false },
];

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset();
});

const row = (title: string) => screen.getByRole("rowheader", { name: new RegExp(`^${title}`) }).closest("tr")!;

describe("the getting started group list", () => {
  it("lists each group with what it shows and whether readers see it", async () => {
    const { container } = render(<GroupList groups={[students, faculty, { ...hiddenPage, published: false }]} canDelete />);
    expect(screen.getByRole("table", { name: "Getting started groups" })).toBeTruthy();

    const link = row("Students");
    expect(link.textContent).toContain("Link to studentsupport.newhaven.edu");
    expect(within(link).getByText("Published")).toBeTruthy();

    const page = row("Faculty and staff");
    expect(page.textContent).toContain("Page: /getting-started/faculty-and-staff");
    expect(page.textContent).toContain("2 guides");
    expect(page.textContent).toContain("1 not published, so not listed");
    expect(within(row("Guests")).getByText("Not published")).toBeTruthy();

    expect(within(page).getByRole("link", { name: "Edit Faculty and staff" }).getAttribute("href")).toBe("/admin/getting-started/2");
    expect(screen.getAllByRole("button", { name: /^Delete: / })).toHaveLength(3);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says why a published page with no published guides is hidden", () => {
    render(<GroupList groups={[hiddenPage]} canDelete={false} />);
    expect(row("Guests").textContent).toContain("Published, but hidden");
    expect(row("Guests").textContent).toContain("None of its guides are published");
  });

  it("offers Delete to administrators only", () => {
    render(<GroupList groups={[students, faculty]} canDelete={false} />);
    expect(screen.queryByRole("button", { name: /^Delete: / })).toBeNull();
  });

  it("can't move the first group up or the last one down", () => {
    render(<GroupList groups={[students, faculty]} canDelete />);
    expect(screen.getByRole("button", { name: "Move “Students” up" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Move “Students” down" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Move “Faculty and staff” down" }).hasAttribute("disabled")).toBe(true);
  });

  it("moves a group, keeps focus on it in its new place and says where it is now", async () => {
    actions.moveGettingStartedGroup.mockResolvedValue({ position: 1, count: 2 });
    const user = userEvent.setup();
    const { rerender } = render(<GroupList groups={[students, faculty]} canDelete />);
    await user.click(screen.getByRole("button", { name: "Move “Faculty and staff” up" }));
    expect(actions.moveGettingStartedGroup).toHaveBeenCalledWith("2", "up");
    // The server sends the list back in its new order.
    rerender(<GroupList groups={[faculty, students]} canDelete />);
    // At the top, Move up is disabled, so focus goes to its Move down.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move “Faculty and staff” down" })));
    expect(await screen.findByText("Moved “Faculty and staff” to position 1 of 2.")).toBeTruthy();
  });

  it("shows why a move failed, with Sign in again when the session ended", async () => {
    actions.moveGettingStartedGroup.mockResolvedValue({ error: "Sign in with an editor or administrator account.", signInRequired: true });
    const user = userEvent.setup();
    render(<GroupList groups={[students, faculty]} canDelete />);
    await user.click(screen.getByRole("button", { name: "Move “Students” down" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Sign in with an editor or administrator account.");
    expect(screen.getByRole("link", { name: "Sign in again" })).toBeTruthy();
  });
});

describe("the getting started group form", () => {
  it("starts a new page from the suggestion, with its slug, and sends its guides in order", async () => {
    actions.createGettingStartedGroup.mockResolvedValue({ error: "Stopped here for the test." });
    const user = userEvent.setup();
    const { container } = render(<GroupForm options={options} initialTitle="Faculty and staff" />);

    expect((screen.getByRole("textbox", { name: "Title" }) as HTMLInputElement).value).toBe("Faculty and staff");
    expect((screen.getByRole("textbox", { name: "URL slug" }) as HTMLInputElement).value).toBe("faculty-and-staff");
    expect((screen.getByRole("radio", { name: "A page on this site" }) as HTMLInputElement).checked).toBe(true);
    // HeroUI's radios and checkbox, each with its hint read as its description.
    const described = (element: Element) =>
      (element.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
    expect(screen.getByRole("radiogroup", { name: "Type" })).toBeTruthy();
    expect(described(screen.getByRole("radio", { name: "A page on this site" }))).toMatch(/Its own page with a short intro/);
    expect(described(screen.getByRole("checkbox", { name: "Published" }))).toMatch(/Shown on the public Getting started page/);
    expect(screen.getByRole("group", { name: "Guides" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Address" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    const search = screen.getByRole("combobox", { name: "Add a guide" });
    await user.type(search, "Duo");
    await user.click(await screen.findByRole("option", { name: "Set up Duo" }));
    await user.type(screen.getByRole("combobox", { name: "Add a guide" }), "Wi-Fi");
    await user.click(await screen.findByRole("option", { name: "Connect to Wi-Fi" }));
    expect(within(screen.getByRole("list", { name: "Chosen guides" })).getAllByRole("listitem").map((item) => item.textContent))
      .toEqual([expect.stringContaining("Set up Duo"), expect.stringContaining("Connect to Wi-Fi")]);
    await user.click(screen.getByRole("checkbox", { name: "Published" }));

    await user.click(screen.getByRole("button", { name: "Add group" }));
    expect(await screen.findByText("Stopped here for the test.")).toBeTruthy();
    const sent = actions.createGettingStartedGroup.mock.calls[0][1];
    expect(sent.get("kind")).toBe("page");
    expect(sent.get("slug")).toBe("faculty-and-staff");
    expect(JSON.parse(String(sent.get("guideSlugs")))).toEqual(["set-up-duo", "connect-to-wifi"]);
    expect(sent.get("published")).toBe("on");
    expect(sent.has("externalUrl")).toBe(false);
  });

  it("switches to a link: an address instead of guides, and says the page's guides go", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <GroupForm
        group={{ id: "2", updatedToken: "99", slug: "faculty-and-staff", title: "Faculty and staff", intro: "", externalUrl: null, published: false, guideSlugs: ["set-up-duo", "draft-guide"] }}
        options={options}
      />,
    );
    // The slug can't change once the group exists.
    expect(screen.queryByRole("textbox", { name: "URL slug" })).toBeNull();
    expect(screen.getByText("/getting-started/faculty-and-staff")).toBeTruthy();
    expect(screen.getByText("Draft: listed once it’s published")).toBeTruthy();

    await user.click(screen.getByRole("radio", { name: "A link to another site" }));
    expect(screen.queryByRole("group", { name: "Guides" })).toBeNull();
    const address = screen.getByRole("textbox", { name: "Address" });
    expect(address.getAttribute("aria-required")).toBe("true");
    expect(screen.getByText(/Saving it as a link removes the 2 guides it lists\./)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the server's field messages", async () => {
    actions.createGettingStartedGroup.mockResolvedValue({ fieldErrors: { guideSlugs: "Choose at least one guide before publishing this page, or leave it unpublished." } });
    const user = userEvent.setup();
    const { container } = render(<GroupForm options={options} />);
    await user.type(screen.getByRole("textbox", { name: "Title" }), "Guests");
    await user.click(screen.getByRole("button", { name: "Add group" }));
    expect(await screen.findByText("Choose at least one guide before publishing this page, or leave it unpublished.")).toBeTruthy();
    expect(screen.getByText("Review the fields marked below.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});
