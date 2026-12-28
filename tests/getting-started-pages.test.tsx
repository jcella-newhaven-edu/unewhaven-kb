import { Suspense, isValidElement, type ReactElement, type ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GettingStartedGroupPage, { generateMetadata } from "@/app/getting-started/[slug]/page";
import GettingStartedIndex, { generateMetadata as indexMetadata } from "@/app/getting-started/page";
import { getGettingStartedGroups, getGettingStartedPage, type GettingStartedPage } from "@/lib/data/getting-started";
import { axeViolations } from "./axe";
import { parentMetadata, shareImage, siteOpenGraph } from "./link-preview-parent";

vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("@/lib/data/getting-started", () => ({ getGettingStartedGroups: vi.fn(), getGettingStartedPage: vi.fn() }));
const NOT_FOUND = vi.hoisted(() => new Error("NEXT_NOT_FOUND (test)"));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  notFound: () => {
    throw NOT_FOUND;
  },
}));

const students = {
  slug: "students",
  title: "Students",
  intro: "",
  externalUrl: "https://studentsupport.newhaven.edu/newstudent/",
  guideCount: 0,
};
const faculty = {
  slug: "faculty-and-staff",
  title: "Faculty and staff",
  intro: "Placeholder intro for the first paragraph.\n\nA second paragraph that only the page shows.",
  externalUrl: null,
  guideCount: 2,
};
const facultyPage: GettingStartedPage = {
  slug: "faculty-and-staff",
  title: "Faculty and staff",
  intro: faculty.intro,
  guides: [
    { slug: "set-up-duo", title: "Set up Duo", summary: "Placeholder summary one.", audience: "everyone" },
    { slug: "connect-to-wifi", title: "Connect to Wi-Fi", summary: "", audience: "everyone" },
  ],
};

beforeEach(() => {
  vi.mocked(getGettingStartedGroups).mockReset().mockResolvedValue([students, faculty]);
  vi.mocked(getGettingStartedPage).mockReset().mockImplementation(async (slug) => (slug === facultyPage.slug ? facultyPage : null));
});

/** The page's request-time child inside its Suspense boundary, awaited and rendered with the rest of the page. */
async function renderPage(page: ReactElement<{ children: ReactNode }>) {
  const resolve = async (node: ReactNode): Promise<ReactNode> => {
    if (Array.isArray(node)) return Promise.all(node.map(resolve));
    if (!isValidElement<{ children?: ReactNode }>(node)) return node;
    if (node.type === Suspense) {
      const child = node.props.children as ReactElement<object, (props: object) => Promise<ReactNode>>;
      return child.type(child.props);
    }
    return node;
  };
  const children = await resolve(page.props.children);
  return render(<main>{children}</main>);
}

const renderIndex = () => renderPage(GettingStartedIndex() as ReactElement<{ children: ReactNode }>);
const renderGroup = (slug: string) => renderPage(
  GettingStartedGroupPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) }) as ReactElement<{ children: ReactNode }>,
);

// The cards' list, not the breadcrumb's.
const groupList = () => screen.queryAllByRole("list").find((list) => !list.closest("nav")) ?? null;

const breadcrumb = () => within(screen.getByRole("navigation", { name: "Breadcrumbs" })).getAllByRole("listitem")
  .map((item) => item.textContent);

describe("the Getting started page", () => {
  it("is titled and describes itself generically, with its canonical address and link preview", async () => {
    const description = "Guides for your first days at the University, by group.";
    expect(await indexMetadata({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }, parentMetadata())).toEqual({
      title: "Getting started",
      description,
      alternates: { canonical: "/getting-started" },
      openGraph: { ...siteOpenGraph, images: [shareImage], url: "/getting-started", title: "Getting started", description },
    });
  });

  it("shows one card per group in order: a link to another site marked as such, and a page here with its guide count", async () => {
    const { container } = await renderIndex();
    expect(breadcrumb()).toEqual(["Home", "Getting started"]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Getting started");
    const cards = within(groupList()!).getAllByRole("listitem");
    expect(cards.map((card) => within(card).getByRole("heading", { level: 2 }).textContent)).toEqual(["Students", "Faculty and staff"]);

    // Named by its title alone, like the Help Desk link, with the same arrow and the site it goes to.
    const external = within(cards[0]).getByRole("link", { name: "Students" });
    expect(external.getAttribute("href")).toBe("https://studentsupport.newhaven.edu/newstudent/");
    expect(external.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    expect(cards[0].textContent).toContain("studentsupport.newhaven.edu");

    const internal = within(cards[1]).getByRole("link", { name: "Faculty and staff" });
    expect(internal.getAttribute("href")).toBe("/getting-started/faculty-and-staff");
    expect(cards[1].textContent).toContain("2 guides");
    // The card shows the intro's first paragraph only.
    expect(cards[1].textContent).toContain("Placeholder intro for the first paragraph.");
    expect(cards[1].textContent).not.toContain("second paragraph");
    // The cards use the full width of the page.
    expect(groupList()!.className.split(/\s+/).some((name) => name.startsWith("max-w-"))).toBe(false);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says so when nothing is published", async () => {
    vi.mocked(getGettingStartedGroups).mockResolvedValue([]);
    await renderIndex();
    expect(groupList()).toBeNull();
    expect(screen.getByText(/Nothing is listed here yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "topic" }).getAttribute("href")).toBe("/topics");
  });
});

describe("a group's getting started page", () => {
  it("shows the title, intro, guides in order and the Help Desk panel", async () => {
    const { container } = await renderGroup("faculty-and-staff");
    expect(breadcrumb()).toEqual(["Home", "Getting started", "Faculty and staff"]);
    expect(within(screen.getByRole("navigation", { name: "Breadcrumbs" })).getByRole("link", { name: "Getting started" })
      .getAttribute("href")).toBe("/getting-started");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Faculty and staff");
    expect(screen.getByText("A second paragraph that only the page shows.")).toBeTruthy();

    const guides = screen.getByRole("heading", { level: 2, name: "Start with these guides" }).nextElementSibling!;
    expect(guides.tagName).toBe("OL");
    expect(within(guides as HTMLElement).getAllByRole("link").map((link) => [link.getAttribute("href"), within(link).getByRole("heading").textContent]))
      .toEqual([["/articles/set-up-duo", "Set up Duo"], ["/articles/connect-to-wifi", "Connect to Wi-Fi"]]);
    expect(screen.getByText("Placeholder summary one.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Contact the Help Desk" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("uses the full width, with the guides as cards two to a row on wide screens", async () => {
    const { container } = await renderGroup("faculty-and-staff");
    const classes = (el: Element) => el.className.split(/\s+/);
    // No width caps on the guides or the Help Desk panel.
    const section = screen.getByRole("region", { name: "Start with these guides" });
    const panel = screen.getByRole("region", { name: "Contact the Help Desk" });
    for (const el of [section, panel]) expect(classes(el).some((name) => name.startsWith("max-w-"))).toBe(false);
    // The intro keeps its readable measure.
    expect(classes(screen.getByText("A second paragraph that only the page shows."))).toContain("max-w-[40rem]");
    const guides = within(section).getByRole("list");
    expect(classes(guides)).toEqual(expect.arrayContaining(["min-[56rem]:grid", "min-[56rem]:grid-cols-2", "min-[56rem]:border-0"]));
    for (const item of within(guides).getAllByRole("listitem")) {
      expect(classes(item)).toEqual(expect.arrayContaining(["min-[56rem]:rounded-2xl", "min-[56rem]:border"]));
    }
    expect(container.querySelector("[class*='max-w-[50.625rem]']")).toBeNull();
  });

  it("still opens, pointing to Topics, when none of its guides are published", async () => {
    vi.mocked(getGettingStartedPage).mockResolvedValue({ ...facultyPage, guides: [] });
    await renderGroup("faculty-and-staff");
    expect(screen.getByText(/No guides are listed here at the moment/)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Contact the Help Desk" })).toBeTruthy();
  });

  it("is a 404 for a group that isn't a published page here", async () => {
    await expect(renderGroup("students")).rejects.toBe(NOT_FOUND);
  });

  it("is titled after the group, with the intro's first paragraph as its description", async () => {
    const metadataFor = (slug: string) =>
      generateMetadata({ params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) }, parentMetadata());
    expect(await metadataFor("faculty-and-staff")).toEqual({
      title: "Getting started: Faculty and staff",
      description: "Placeholder intro for the first paragraph.",
      alternates: { canonical: "/getting-started/faculty-and-staff" },
      openGraph: {
        ...siteOpenGraph,
        images: [shareImage],
        url: "/getting-started/faculty-and-staff",
        title: "Getting started: Faculty and staff",
        description: "Placeholder intro for the first paragraph.",
      },
    });
    vi.mocked(getGettingStartedPage).mockResolvedValue({ ...facultyPage, intro: `${"word ".repeat(60)}end` });
    const long = await metadataFor("faculty-and-staff");
    expect(long.description!.length).toBeLessThanOrEqual(160);
    expect(String(long.description)).toMatch(/word…$/);
    vi.mocked(getGettingStartedPage).mockResolvedValue({ ...facultyPage, intro: "" });
    const noIntro = await metadataFor("faculty-and-staff");
    expect(noIntro).toMatchObject({ title: "Getting started: Faculty and staff", openGraph: { title: "Getting started: Faculty and staff" } });
    expect(noIntro).not.toHaveProperty("description");
    expect(noIntro.openGraph).not.toHaveProperty("description");
    vi.mocked(getGettingStartedPage).mockResolvedValue(null);
    expect(await metadataFor("missing")).toEqual({});
  });
});
