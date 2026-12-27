import type { ReactElement } from "react";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TopicPage from "@/app/topics/[topic]/page";
import { getAllArticles } from "@/lib/data/articles";
import { getTopics } from "@/lib/data/topics";

vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("@/lib/data/topics", () => ({ getTopics: vi.fn() }));
vi.mock("@/lib/data/articles", () => ({ getAllArticles: vi.fn() }));
const NOT_FOUND = vi.hoisted(() => new Error("NEXT_NOT_FOUND (test)"));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  notFound: () => {
    throw NOT_FOUND;
  },
}));

type Tree = Awaited<ReturnType<typeof getTopics>>;
type Articles = Awaited<ReturnType<typeof getAllArticles>>;
const tree = [
  {
    slug: "accounts",
    title: "Accounts & Passwords",
    icon: "key",
    description: "Sign in and reset your password.",
    subtopics: [{ slug: "resets", title: "Password resets", icon: "key", description: "Forgot your password? Start here." }],
  },
  { slug: "printing", title: "Printing", icon: "printer", description: "", subtopics: [] },
] as unknown as Tree;
const articles = [
  { slug: "choose-password", title: "Choose a strong password", topicSlugs: ["accounts"] },
  { slug: "reset", title: "Reset a forgotten password", topicSlugs: ["resets"] },
  { slug: "add-printer", title: "Add a campus printer", topicSlugs: ["printing"] },
] as unknown as Articles;

beforeEach(() => {
  vi.mocked(getTopics).mockReset().mockResolvedValue(tree);
  vi.mocked(getAllArticles).mockReset().mockResolvedValue(articles);
});

/**
 * Renders app/topics/[topic]/page.tsx for a slug: the page's request-time child, inside its
 * Suspense boundary, is an async server component, so it is awaited here and its result rendered.
 */
async function renderTopicPage(topic: string) {
  const page = TopicPage({ params: Promise.resolve({ topic }), searchParams: Promise.resolve({}) }) as ReactElement<{ children: ReactElement }>;
  const boundary = page.props.children as ReactElement<{ children: ReactElement }>;
  const child = boundary.props.children as ReactElement<object, (props: object) => Promise<ReactElement>>;
  const content = await child.type(child.props);
  return render(<main>{content}</main>);
}

const breadcrumb = () => within(screen.getByRole("navigation", { name: "Breadcrumbs" })).getAllByRole("listitem")
  .map((item) => item.textContent);

describe("a topic's page, as the route renders it", () => {
  it("shows the topic named in the address, with its breadcrumb and H1", async () => {
    await renderTopicPage("printing");
    expect(breadcrumb()).toEqual(["Home", "Topics", "Printing"]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Printing");
    expect(screen.getByRole("link", { name: "Add a campus printer" }).getAttribute("href")).toBe("/articles/add-printer");
    expect(screen.queryByRole("link", { name: "Choose a strong password" })).toBeNull();
  });

  it("shows a subtopic under its topic in the breadcrumb", async () => {
    await renderTopicPage("resets");
    expect(breadcrumb()).toEqual(["Home", "Topics", "Accounts & Passwords", "Password resets"]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Password resets");
    expect(screen.getAllByRole("link", { current: "page" }).map((link) => link.getAttribute("href"))).toContain("/topics/resets");
  });

  it("is a 404 for a topic that doesn't exist", async () => {
    await expect(renderTopicPage("deleted-topic")).rejects.toBe(NOT_FOUND);
  });
});
