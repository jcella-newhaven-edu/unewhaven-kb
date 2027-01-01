import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import Footer from "@/components/Footer";
import { AdminMenuRail } from "@/app/admin/admin-menu";
import { AdminVersion } from "@/app/admin/version";
import { VersionControl, type VersionDetails } from "@/app/admin/version-dialog";
import { VersionHistory } from "@/app/admin/versions/version-history";
import { parseChangelog } from "@/lib/changelog";
import { fakeTooltipClock, keyboardFocus, wait } from "./tooltip-through-scroll";

const sha = "0123456789abcdef0123456789abcdef01234567";

const releases = parseChangelog(`# Changelog

## [Unreleased]

### Added

- Version dialog with **build details**

## [0.2.0] - 2026-12-24

### Added

- Search insights
  - Lists searches with no results
- See [the guide](https://example.com/guide) and \`npm test\`

### Fixed

- Footer spacing [unsafe](javascript:alert(1))

## [0.1.0] - 2026-12-01

### Added

- First release
`);
const [unreleased, current] = releases;

const built: VersionDetails = { version: "0.2.0", number: 64, time: "2026-12-23T15:42:00.000Z", commit: sha };

function renderControl(details: VersionDetails = built, withUnreleased = true) {
  return render(<VersionControl details={details} release={current} unreleased={withUnreleased ? unreleased : null} />);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Footer", () => {
  it("shows no version, build number or commit", () => {
    vi.stubEnv("KB_VERSION", "0.2.0");
    vi.stubEnv("KB_BUILD_NUMBER", "64");
    vi.stubEnv("KB_BUILD_COMMIT", sha);
    const { container } = render(<Footer />);
    expect(container.textContent).not.toMatch(/v?\d+\.\d+\.\d+|build|0123456|development/i);
  });
});

describe("VersionControl", () => {
  it("shows one button with the version and build number", () => {
    renderControl();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "v0.2.0 (build 64)" }).getAttribute("aria-haspopup")).toBe("dialog");
  });

  it("shows the build details in a tooltip on keyboard focus", async () => {
    const user = userEvent.setup();
    renderControl();
    await user.tab();
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip.textContent).toMatch(/Build\s*64/);
    expect(tooltip.textContent).toMatch(/Built\s*Dec 23, 2026, 10:42\sAM EST/);
    expect(tooltip.textContent).toMatch(/Commit\s*0123456/);
    expect(tooltip.textContent).not.toContain(sha);
    expect(tooltip.textContent).toContain("Click for what's new");
    expect(screen.getByRole("button").getAttribute("aria-describedby")).toBe(tooltip.id);
  });

  it("shows the tooltip on hover", async () => {
    const user = userEvent.setup();
    renderControl();
    // React Aria opens tooltips on hover only once it has seen the pointer in use.
    await user.click(document.body);
    await user.hover(screen.getByRole("button"));
    expect((await screen.findByRole("tooltip")).textContent).toMatch(/Build\s*64/);
  });

  it("opens a dialog with this version's changes, unreleased changes and build details", async () => {
    const user = userEvent.setup();
    renderControl();
    await user.click(screen.getByRole("button", { name: "v0.2.0 (build 64)" }));
    const dialog = await screen.findByRole("dialog", { name: "What's new in 0.2.0" });
    const view = within(dialog);

    const sections = view.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(sections).toEqual(["Not released yet", "Version 0.2.0", "Build details"]);
    expect(view.getByText("build details", { selector: "strong" })).toBeTruthy();
    expect(view.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent)).toEqual(["Added", "Added", "Fixed"]);
    expect(view.getByText("Lists searches with no results").closest("ul")?.parentElement?.closest("li")?.textContent).toMatch(/^Search insights/);
    expect(view.getByText("npm test", { selector: "code" })).toBeTruthy();
    expect(view.getByRole("link", { name: "the guide" }).getAttribute("href")).toBe("https://example.com/guide");
    expect(view.queryByRole("link", { name: "unsafe" })).toBeNull();
    expect(view.getByText(/Footer spacing unsafe/)).toBeTruthy();
    expect(view.queryByText("First release")).toBeNull();

    const released = view.getByText("Dec 24, 2026");
    expect(released.tagName).toBe("TIME");
    expect(released.getAttribute("datetime")).toBe("2026-12-24");
    const builtAt = view.getByText(/^Dec 23, 2026, 10:42\sAM EST$/);
    expect(builtAt.getAttribute("datetime")).toBe("2026-12-23T15:42:00.000Z");
    expect(view.getByRole("link", { name: sha }).getAttribute("href")).toBe(`https://github.com/jcella-newhaven-edu/unewhaven-kb/commit/${sha}`);
    expect(view.getByRole("link", { name: "v0.2.0 notes on GitHub" }).getAttribute("href")).toBe(
      `https://github.com/jcella-newhaven-edu/unewhaven-kb/blob/${sha}/CHANGELOG.md`,
    );
    expect(view.getByRole("link", { name: "Earlier versions" }).getAttribute("href")).toBe("/admin/versions#v0.2.0");
  });

  it("leaves out the unreleased section when there are no unreleased changes", async () => {
    const user = userEvent.setup();
    renderControl(built, false);
    await user.click(screen.getByRole("button"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText("Not released yet")).toBeNull();
  });

  it("opens from the keyboard, closes with Escape and returns focus to the button", async () => {
    const user = userEvent.setup();
    renderControl();
    const button = screen.getByRole("button");
    await user.tab();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("closes with the close button", async () => {
    const user = userEvent.setup();
    renderControl();
    await user.click(screen.getByRole("button"));
    await user.click(await screen.findByRole("button", { name: "Close what's new" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows the commit instead of a build number when there is none", () => {
    renderControl({ ...built, number: null });
    expect(screen.getByRole("button", { name: "v0.2.0 (0123456)" })).toBeTruthy();
  });

  it("marks a development server", async () => {
    const user = userEvent.setup();
    renderControl({ version: "0.2.0", number: null, time: null, commit: null });
    const button = screen.getByRole("button", { name: "v0.2.0 (development)" });
    await user.click(button);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Development server (next dev)");
    expect(within(dialog).queryByRole("link", { name: /on GitHub/ })).toBeNull();
  });
});

describe("VersionControl in the admin menu's icon rail", () => {
  function renderInRail(rail: boolean) {
    return render(
      <AdminMenuRail value={{ collapsed: true, rail }}>
        <VersionControl details={built} release={current} unreleased={null} />
      </AdminMenuRail>,
    );
  }

  it("is a text line lined up with the signed-in name when the menu is expanded", () => {
    const { container } = renderControl();
    const button = screen.getByRole("button", { name: "v0.2.0 (build 64)" });
    expect(button.querySelector("svg")).toBeNull();
    expect(button.className.split(" ")).toContain("-ms-1.5");
    expect(container.querySelector("[data-menu-version]")!.className).not.toContain("lg:justify-center");
  });

  it("shows only an icon from 64rem, still named by the version, and opens What's new", async () => {
    const user = userEvent.setup();
    const { container } = renderInRail(true);
    const button = screen.getByRole("button", { name: "v0.2.0 (build 64)" });
    expect(button.querySelector("svg")!.getAttribute("class")).toContain("lg:block");
    expect(button.querySelector("span")!.className.split(" ")).toContain("lg:sr-only");
    expect(container.querySelector("[data-menu-version]")!.className.split(" ")).toContain("lg:justify-center");
    await user.click(button);
    expect(await screen.findByRole("dialog", { name: "What's new in 0.2.0" })).toBeTruthy();
  });

  it("names the version first in its tooltip, beside the rail", async () => {
    const user = userEvent.setup();
    renderInRail(true);
    await user.tab();
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip.firstElementChild!.textContent).toBe("v0.2.0 (build 64)");
    expect(tooltip.textContent).toMatch(/Build\s*64/);
    expect(tooltip.getAttribute("data-placement")).toBe("right");
  });

  it("opens its tooltip again after the rail scrolls while it keeps keyboard focus, as the rail's other tooltips do", async () => {
    fakeTooltipClock();
    const { container } = renderInRail(true);
    const button = screen.getByRole("button", { name: "v0.2.0 (build 64)" });
    await keyboardFocus(button);
    expect(screen.getByRole("tooltip").textContent).toMatch(/^v0\.2\.0 \(build 64\)Build\s*64/);
    fireEvent.scroll(container);
    await wait(0);
    expect(screen.queryByRole("tooltip")).toBeNull();
    await wait(300);
    expect(screen.queryByRole("tooltip")?.textContent).toMatch(/^v0\.2\.0 \(build 64\)/);
    fireEvent.keyDown(button, { key: "Escape" });
    await wait(300);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("keeps its label and its tooltip above it in the phone menu, where the rail doesn't apply", async () => {
    const user = userEvent.setup();
    renderInRail(false);
    await user.tab();
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip.firstElementChild!.textContent).not.toBe("v0.2.0 (build 64)");
    expect(tooltip.getAttribute("data-placement")).toBe("top");
  });
});

describe("AdminVersion", () => {
  it("reads the inlined build values and changelog", async () => {
    vi.stubEnv("KB_VERSION", "0.2.0");
    vi.stubEnv("KB_BUILD_NUMBER", "64");
    vi.stubEnv("KB_BUILD_TIME", "2026-12-23T15:42:00.000Z");
    vi.stubEnv("KB_BUILD_COMMIT", sha);
    vi.stubEnv("KB_CHANGELOG", JSON.stringify(releases));
    const user = userEvent.setup();
    render(<AdminVersion />);
    await user.click(screen.getByRole("button", { name: "v0.2.0 (build 64)" }));
    const dialog = await screen.findByRole("dialog", { name: "What's new in 0.2.0" });
    expect(within(dialog).getByText("Not released yet")).toBeTruthy();
    expect(within(dialog).getByText("Search insights")).toBeTruthy();
  });
});

describe("VersionHistory", () => {
  it("lists every version, unreleased changes first, with an anchor for each", () => {
    const { container } = render(<VersionHistory releases={releases} currentVersion="0.2.0" />);
    const sections = [...container.querySelectorAll("section[id]")];
    expect(sections.map((section) => section.id)).toEqual(["unreleased", "v0.2.0", "v0.1.0"]);
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
      "Not released yet",
      "Version 0.2.0",
      "Version 0.1.0",
    ]);
    expect(screen.getByRole("region", { name: "Version 0.1.0" }).textContent).toContain("First release");
    expect(screen.getByRole("region", { name: "Version 0.1.0" }).querySelector("time")?.getAttribute("datetime")).toBe("2026-12-01");
  });

  it("keeps long notes within the page on phones", () => {
    const { container } = render(<VersionHistory releases={releases} currentVersion="0.2.0" />);
    // One column that can't grow past the page, and notes that wrap a long word instead of
    // pushing the page sideways.
    expect(container.firstElementChild!.className.split(" ")).toContain("grid-cols-[minmax(0,1fr)]");
    for (const section of container.querySelectorAll("section[id]")) {
      expect(section.className.split(" ")).toEqual(expect.arrayContaining(["grid-cols-[minmax(0,1fr)]", "wrap-anywhere"]));
    }
  });

  it("marks the current build's version", () => {
    render(<VersionHistory releases={releases} currentVersion="0.2.0" />);
    expect(within(screen.getByRole("region", { name: "Version 0.2.0" })).getByText("This build")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Version 0.1.0" })).queryByText("This build")).toBeNull();
  });

  it("links to the releases on GitHub", () => {
    render(<VersionHistory releases={releases} currentVersion="0.2.0" />);
    expect(screen.getByRole("link", { name: "All releases on GitHub" }).getAttribute("href")).toBe(
      "https://github.com/jcella-newhaven-edu/unewhaven-kb/releases",
    );
  });

  it("leaves out an empty unreleased section", () => {
    const { container } = render(<VersionHistory releases={[{ ...unreleased, groups: [] }, ...releases.slice(1)]} currentVersion="0.2.0" />);
    expect(container.querySelector("#unreleased")).toBeNull();
  });
});
