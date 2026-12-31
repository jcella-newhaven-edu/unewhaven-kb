import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import RelatedGuidesPicker, { relatedGuideTitles } from "@/app/admin/articles/related-guides";
import { guideStatus } from "@/app/admin/guide-picker";
import type { RelatedGuideOption } from "@/lib/admin/articles";
import { axeViolations } from "./axe";

const guide = (slug: string, title: string, fields: Partial<RelatedGuideOption> = {}): RelatedGuideOption => ({
  slug, title, published: true, trashed: false, ...fields,
});

const options = [
  guide("vpn", "Connect to the VPN"),
  guide("duo", "Set up Duo"),
  guide("wifi", "Connect to campus Wi-Fi"),
  guide("printing", "Print from a laptop", { published: false }),
  guide("email", "Set up email on a phone"),
  guide("teams", "Join a Teams meeting"),
  guide("old-guide", "An old guide", { trashed: true, published: false }),
];

function Picker({ initial = [], selfSlug = "vpn" }: { initial?: string[]; selfSlug?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <form aria-label="Article">
      <RelatedGuidesPicker options={options} selfSlug={selfSlug} value={value} onChange={setValue} />
    </form>
  );
}

function submitted() {
  const input = document.querySelector<HTMLInputElement>('input[name="relatedSlugs"]')!;
  return JSON.parse(input.value) as string[];
}

function chosen() {
  const list = screen.queryByRole("list", { name: "Chosen related guides" });
  return list ? within(list).getAllByRole("listitem").map((item) => item.querySelector(".font-semibold")!.textContent) : [];
}

async function add(user: ReturnType<typeof userEvent.setup>, query: string, name: string | RegExp) {
  const search = screen.getByRole("combobox", { name: "Add a related guide" });
  await user.clear(search);
  await user.type(search, query);
  await user.click(await screen.findByRole("option", { name }));
}

describe("the related guides picker", () => {
  it("adds guides found by title, in the order chosen, and sends them as one JSON field", async () => {
    const user = userEvent.setup();
    render(<Picker />);
    expect(submitted()).toEqual([]);
    expect(screen.queryByRole("list", { name: "Chosen related guides" })).toBeNull();

    await add(user, "duo", "Set up Duo");
    await add(user, "wi-fi", "Connect to campus Wi-Fi");
    expect(chosen()).toEqual(["Set up Duo", "Connect to campus Wi-Fi"]);
    expect(submitted()).toEqual(["duo", "wifi"]);
    // The search box is cleared for the next one, and the count is in the hint.
    expect((screen.getByRole("combobox", { name: "Add a related guide" }) as HTMLInputElement).value).toBe("");
    expect(screen.getByText(/up to 5 \(2 of 5\)/)).toBeTruthy();
    // Focus stays in the search box, with its list closed, for the next guide.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Add a related guide" })));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByText("Added “Connect to campus Wi-Fi”. 2 of 5 related guides.")).toBeTruthy();
  });

  it("offers drafts, marked as such, but never the article itself, a chosen guide or one in the trash", async () => {
    const user = userEvent.setup();
    render(<Picker initial={["duo"]} />);
    await user.click(screen.getByRole("button", { name: /^Show guides/ }));
    const listbox = await screen.findByRole("listbox");
    const names = within(listbox).getAllByRole("option").map((option) => option.textContent);
    expect(names).toEqual([
      "Connect to campus Wi-Fi",
      "Print from a laptopDraft",
      "Set up email on a phone",
      "Join a Teams meeting",
    ]);
  });

  it("says when nothing matches", async () => {
    const user = userEvent.setup();
    render(<Picker />);
    await user.type(screen.getByRole("combobox", { name: "Add a related guide" }), "zzz");
    expect(await screen.findByText("No other guides match.")).toBeTruthy();
  });

  it("stops at five: the search box is replaced with a note and focus goes to the guide just added", async () => {
    const user = userEvent.setup();
    render(<Picker initial={["duo", "wifi", "printing", "email"]} />);
    await add(user, "teams", "Join a Teams meeting");
    expect(submitted()).toEqual(["duo", "wifi", "printing", "email", "teams"]);
    expect(screen.queryByRole("combobox", { name: "Add a related guide" })).toBeNull();
    expect(screen.getByText("Remove a guide to choose another.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove “Join a Teams meeting”" })));

    await user.click(screen.getByRole("button", { name: "Remove “Set up Duo”" }));
    expect(screen.getByRole("combobox", { name: "Add a related guide" })).toBeTruthy();
  });

  it("moves guides up and down, keeping focus on the moved guide's button, and removes them", async () => {
    const user = userEvent.setup();
    render(<Picker initial={["duo", "wifi", "email"]} />);
    expect(screen.getByRole("button", { name: "Move “Set up Duo” up" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Move “Set up email on a phone” down" }).hasAttribute("disabled")).toBe(true);

    await user.click(screen.getByRole("button", { name: "Move “Set up email on a phone” up" }));
    expect(submitted()).toEqual(["duo", "email", "wifi"]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move “Set up email on a phone” up" })));
    expect(screen.getByText("Moved “Set up email on a phone” to position 2 of 3.")).toBeTruthy();

    // At the top, Move up is disabled, so focus goes to the guide's Remove button instead of the page.
    await user.click(screen.getByRole("button", { name: "Move “Set up email on a phone” up" }));
    expect(submitted()).toEqual(["email", "duo", "wifi"]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove “Set up email on a phone”" })));

    await user.click(screen.getByRole("button", { name: "Move “Set up Duo” down" }));
    expect(submitted()).toEqual(["email", "wifi", "duo"]);

    await user.click(screen.getByRole("button", { name: "Remove “Connect to campus Wi-Fi”" }));
    expect(submitted()).toEqual(["email", "duo"]);
    // Focus moves to the guide that took its place.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove “Set up Duo”" })));
    await user.click(screen.getByRole("button", { name: "Remove “Set up Duo”" }));
    await user.click(screen.getByRole("button", { name: "Remove “Set up email on a phone”" }));
    expect(submitted()).toEqual([]);
    // With none left, focus goes back to the search box.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Add a related guide" })));
  });

  it("says which chosen guides readers won't see", () => {
    render(<Picker initial={["printing", "old-guide", "duo"]} />);
    const items = within(screen.getByRole("list", { name: "Chosen related guides" })).getAllByRole("listitem");
    expect(items.map((item) => item.textContent?.replace(/\s+/g, " "))).toEqual([
      "1.Print from a laptopDraft: listed once it’s published",
      "2.An old guideIn the trash: not listed",
      "3.Set up Duo",
    ]);
    expect(guideStatus(undefined)).toBe("Deleted: not listed");
  });

  it("gives the search box and its list button 44px touch targets on phones", () => {
    render(<Picker />);
    const classes = (element: Element) => element.className.split(/\s+/);
    expect(classes(screen.getByRole("combobox", { name: "Add a related guide" })))
      .toEqual(expect.arrayContaining(["max-table:min-h-11", "max-table:pe-11"]));
    expect(classes(screen.getByRole("button", { name: /^Show guides/ })))
      .toEqual(expect.arrayContaining(["max-table:w-11", "max-table:pe-0"]));
  });

  it("doesn't submit the article form when Enter is pressed in the search box", async () => {
    const user = userEvent.setup();
    let submits = 0;
    render(
      <form aria-label="Article" onSubmit={(event) => { event.preventDefault(); submits += 1; }}>
        <RelatedGuidesPicker options={options} value={[]} onChange={() => {}} />
      </form>,
    );
    await user.type(screen.getByRole("combobox", { name: "Add a related guide" }), "nothing like this{Enter}");
    expect(submits).toBe(0);
  });

  it("has no axe violations, with guides chosen and the list open", async () => {
    const user = userEvent.setup();
    render(<Picker initial={["duo", "printing"]} />);
    expect(await axeViolations()).toEqual([]);
    await user.click(screen.getByRole("button", { name: /^Show guides/ }));
    // While the list is open, React Aria hides the rest of the page from screen readers, so check
    // the list itself.
    expect(await axeViolations(await screen.findByRole("listbox"))).toEqual([]);
  });
});

describe("relatedGuideTitles", () => {
  it("names the guides in order, and says what the page shows when none are chosen", () => {
    const titles = new Map([["duo", "Set up Duo"], ["wifi", "Connect to campus Wi-Fi"]]);
    expect(relatedGuideTitles(["wifi", "duo", "gone"], titles)).toBe("Connect to campus Wi-Fi · Set up Duo · gone");
    expect(relatedGuideTitles([], titles)).toBe("None chosen: guides from the same topic");
  });
});
