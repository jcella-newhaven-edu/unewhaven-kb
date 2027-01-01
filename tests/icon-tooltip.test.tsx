import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Button } from "@heroui/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IconTooltip } from "@/app/admin/icon-tooltip";
import { ArticleRowActions } from "@/app/admin/article-row-actions";
import DraftPreview from "@/app/admin/articles/draft-preview";
import RelatedGuidesPicker from "@/app/admin/articles/related-guides";
import GroupList, { type GroupRow } from "@/app/admin/getting-started/group-list";
import { AdminEditLink } from "@/app/admin/row-actions";
import { DeleteTopic } from "@/app/admin/topics/delete";
import { VersionControl } from "@/app/admin/version-dialog";
import { expectTooltipThroughScroll, fakeTooltipClock, keyboardFocus, wait } from "./tooltip-through-scroll";

vi.mock("@/lib/admin/article-actions", () => ({ trashArticle: vi.fn(), duplicateArticle: vi.fn() }));
vi.mock("@/lib/admin/review-actions", () => ({ markArticleReviewed: vi.fn() }));
vi.mock("@/lib/admin/topic-actions", () => ({ deleteTopic: vi.fn() }));
vi.mock("@/lib/admin/getting-started-actions", () => ({
  createGettingStartedGroup: vi.fn(),
  updateGettingStartedGroup: vi.fn(),
  deleteGettingStartedGroup: vi.fn(),
  moveGettingStartedGroup: vi.fn(),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
}));

// Every test here waits out tooltip delays, on the faked clock.
beforeEach(fakeTooltipClock);

const tooltip = () => screen.queryByRole("tooltip")?.textContent ?? null;

function Trash({ isDisabled = false, onPress }: { isDisabled?: boolean; onPress?: () => void }) {
  return (
    <IconTooltip label="Move to trash" isDisabled={isDisabled}>
      <Button isIconOnly aria-label="Move Connect to the VPN to trash" onPress={onPress}>T</Button>
    </IconTooltip>
  );
}

const trash = () => screen.getByRole("button", { name: "Move Connect to the VPN to trash" });

describe("an admin icon control's tooltip", () => {
  beforeEach(() => {
    // Leave each test with React Aria seeing the keyboard, as a test that hovers changes it.
    fireEvent.keyDown(document.body, { key: "Tab" });
  });

  it("opens again after the page scrolls a control reached with Tab into view, and Escape closes it for good", async () => {
    render(<Trash />);
    await expectTooltipThroughScroll(trash(), "Move to trash");
    // The trigger keeps its own name, which says more.
    expect(trash().getAttribute("aria-label")).toBe("Move Connect to the VPN to trash");
  });

  it("opens again after a box around the control scrolls", async () => {
    render(<div data-testid="box" style={{ overflow: "auto" }}><Trash /></div>);
    await expectTooltipThroughScroll(trash(), "Move to trash", screen.getByTestId("box"));
  });

  it("waits until the page is still before opening it again", async () => {
    render(<Trash />);
    await keyboardFocus(trash());
    for (let step = 0; step < 4; step++) {
      fireEvent.scroll(window);
      await wait(60);
      expect(tooltip()).toBeNull();
    }
    await wait(300);
    expect(tooltip()).toBe("Move to trash");
  });

  it("doesn't open it again once focus has moved on", async () => {
    render(<Trash />);
    await keyboardFocus(trash());
    fireEvent.scroll(window);
    act(() => trash().blur());
    await wait(300);
    expect(tooltip()).toBeNull();
  });

  it("doesn't open it again when Escape closes it during the scroll", async () => {
    render(<Trash />);
    await keyboardFocus(trash());
    fireEvent.scroll(window);
    fireEvent.keyDown(trash(), { key: "Escape" });
    await wait(300);
    expect(tooltip()).toBeNull();
  });

  it("doesn't open it again after the control is pressed, even when the press scrolls the page", async () => {
    const onPress = vi.fn(() => fireEvent.scroll(window));
    render(<Trash onPress={onPress} />);
    await keyboardFocus(trash());
    fireEvent.keyDown(trash(), { key: "Enter" });
    fireEvent.keyUp(trash(), { key: "Enter" });
    expect(onPress).toHaveBeenCalled();
    await wait(300);
    expect(tooltip()).toBeNull();
  });

  it("doesn't open a hovered control's tooltip again after a scroll", async () => {
    render(<><button type="button">Elsewhere</button><Trash /></>);
    act(() => screen.getByRole("button", { name: "Elsewhere" }).focus());
    fireEvent.pointerMove(document.body, { pointerType: "mouse" });
    fireEvent.pointerEnter(trash(), { pointerType: "mouse" });
    fireEvent.mouseEnter(trash());
    await wait(400);
    expect(tooltip()).toBe("Move to trash");
    fireEvent.scroll(window);
    await wait(300);
    expect(tooltip()).toBeNull();
  });

  it("doesn't open a disabled tooltip, before or after a scroll", async () => {
    render(<Trash isDisabled />);
    await keyboardFocus(trash());
    expect(tooltip()).toBeNull();
    fireEvent.scroll(window);
    await wait(300);
    expect(tooltip()).toBeNull();
  });

  it("doesn't open it again when it's turned off while the page scrolls, as the rail's are when the menu expands", async () => {
    const { rerender } = render(<Trash />);
    await keyboardFocus(trash());
    expect(tooltip()).toBe("Move to trash");
    fireEvent.scroll(window);
    rerender(<Trash isDisabled />);
    await wait(300);
    expect(tooltip()).toBeNull();
  });
});

describe("the admin tables' icon controls", () => {
  const title = "Connect to the VPN";

  it("keep the Articles table's More actions and Edit names showing through a focus scroll", async () => {
    render(
      <table aria-label="Articles">
        <tbody>
          <tr>
            <td>
              <ArticleRowActions
                slug="vpn"
                title={title}
                sourceTitle={title}
                published
                updatedToken="1"
                reviewToken="2"
                draftToken=""
                returnQuery=""
                canReview
                canTrash
              />
              <AdminEditLink href="/admin/topics/1" title="Networking" />
            </td>
          </tr>
        </tbody>
      </table>,
    );
    await expectTooltipThroughScroll(screen.getByRole("button", { name: `More actions for ${title}` }), "More actions");
    await expectTooltipThroughScroll(screen.getByRole("link", { name: "Edit Networking" }), "Edit");
  });

  it("keep Topics' delete names showing through a focus scroll, blocked or not", async () => {
    render(
      <>
        <DeleteTopic compact slug="printing" title="Printing" updatedToken="1" blockedReason="Move or remove its articles first." />
        <DeleteTopic compact slug="email" title="Email" updatedToken="1" />
      </>,
    );
    await expectTooltipThroughScroll(screen.getByRole("button", { name: /^Delete Printing\./ }), "Can’t delete yet");
    await expectTooltipThroughScroll(screen.getByRole("button", { name: "Delete Email" }), "Delete topic");
  });

  it("keep Getting started's Move up, Move down and Edit names showing through a focus scroll", async () => {
    const group = (id: string, title: string): GroupRow => ({ id, slug: id, title, externalUrl: null, published: true, guideSlugs: ["vpn"], publishedGuideCount: 1 });
    render(<GroupList groups={[group("1", "Students"), group("2", "Faculty and staff")]} canDelete={false} />);
    const row = screen.getByRole("rowheader", { name: /^Students/ }).closest("tr")!;
    const faculty = screen.getByRole("rowheader", { name: /^Faculty and staff/ }).closest("tr")!;
    await expectTooltipThroughScroll(within(row).getByRole("button", { name: "Move “Students” down" }), "Move down");
    await expectTooltipThroughScroll(within(faculty).getByRole("button", { name: "Move “Faculty and staff” up" }), "Move up");
    await expectTooltipThroughScroll(within(row).getByRole("link", { name: "Edit Students" }), "Edit");
  });

  it("keep a guide picker's Move up, Move down and Remove names showing through a focus scroll", async () => {
    const guide = (slug: string, title: string) => ({ slug, title, published: true, trashed: false });
    render(<RelatedGuidesPicker options={[guide("duo", "Set up Duo"), guide("wifi", "Connect to Wi-Fi")]} selfSlug="vpn" value={["duo", "wifi"]} onChange={() => {}} />);
    await expectTooltipThroughScroll(screen.getByRole("button", { name: "Move “Set up Duo” down" }), "Move down");
    await expectTooltipThroughScroll(screen.getByRole("button", { name: "Move “Connect to Wi-Fi” up" }), "Move up");
    await expectTooltipThroughScroll(screen.getByRole("button", { name: "Remove “Set up Duo”" }), "Remove");
  });
});

describe("the admin's dialog close buttons and field buttons", () => {
  // A modal hides the page outside it from screen readers, the tooltip's layer included, so the
  // tooltip is found by its role without that filter.
  const shown = () => screen.queryByRole("tooltip", { hidden: true })?.textContent ?? null;

  function hover(control: HTMLElement) {
    fireEvent.pointerMove(document.body, { pointerType: "mouse" });
    fireEvent.pointerEnter(control, { pointerType: "mouse" });
    fireEvent.mouseEnter(control);
  }

  it("names a dialog's close button in a tooltip on keyboard focus, not as the dialog opens", async () => {
    render(<VersionControl details={{ version: "0.2.0", number: 64, time: null, commit: null }} release={null} unreleased={null} />);
    await keyboardFocus(screen.getByRole("button", { name: /^v0\.2\.0/ }));
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    fireEvent.keyUp(document.activeElement!, { key: "Enter" });
    const dialog = await screen.findByRole("dialog", { name: "What's new in 0.2.0" });
    await wait(400);
    expect(shown()).toBeNull();
    const close = within(dialog).getByRole("button", { name: "Close what's new" });
    await keyboardFocus(close);
    expect(shown()).toBe("Close");
    expect(close.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip", { hidden: true }).id);
  });

  it("names the draft preview's close button in a tooltip on hover", async () => {
    render(<DraftPreview title="Connect to the VPN" summary="" body={{ type: "doc", content: [] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const close = within(await screen.findByRole("dialog")).getByRole("button", { name: "Close draft preview" });
    hover(close);
    await wait(400);
    expect(shown()).toBe("Close");
  });

  it("names a guide picker's list button in a tooltip on hover, and it still opens the list", async () => {
    const guide = (slug: string, title: string) => ({ slug, title, published: true, trashed: false });
    render(<RelatedGuidesPicker options={[guide("duo", "Set up Duo"), guide("wifi", "Connect to Wi-Fi")]} selfSlug="vpn" value={[]} onChange={() => {}} />);
    // Its accessible name goes on to name the field, as React Aria labels it.
    const show = screen.getByRole("button", { name: /^Show guides/ });
    hover(show);
    await wait(400);
    expect(shown()).toBe("Show guides");
    fireEvent.pointerDown(show, { pointerType: "mouse", button: 0 });
    fireEvent.pointerUp(show, { pointerType: "mouse", button: 0 });
    fireEvent.click(show);
    expect(await screen.findByRole("option", { name: "Set up Duo" })).toBeTruthy();
    await wait(300);
    expect(shown()).toBeNull();
  });
});
