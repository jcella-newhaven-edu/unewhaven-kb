import { beforeEach, describe, expect, it, vi } from "vitest";
import sitemap from "@/app/sitemap";
import { getAllArticles } from "@/lib/data/articles";
import { getGettingStartedGroups } from "@/lib/data/getting-started";
import { getTopics } from "@/lib/data/topics";
import { connection } from "next/server";

vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("@/lib/data/topics", () => ({ getTopics: vi.fn() }));
vi.mock("@/lib/data/articles", () => ({ getAllArticles: vi.fn() }));
vi.mock("@/lib/data/getting-started", () => ({ getGettingStartedGroups: vi.fn() }));

type Tree = Awaited<ReturnType<typeof getTopics>>;
type Articles = Awaited<ReturnType<typeof getAllArticles>>;

const topic = (slug: string, articleCount: number, subtopics: { slug: string; articleCount: number }[] = []) =>
  ({ slug, title: slug, icon: "", description: "", order: 0, parentSlug: null, articleCount, subtopics });

const tree = [
  // Counts include subtopics': accounts has one guide of its own and one in resets.
  topic("accounts", 2, [{ slug: "resets", articleCount: 1 }, { slug: "empty-subtopic", articleCount: 0 }]),
  topic("empty-topic", 0),
  topic("wi-fi & network", 1),
] as unknown as Tree;

const articles = [
  { slug: "connect-to-chargerwifi", title: "Connect to ChargerWiFi", updated: new Date("2026-12-20T15:30:00Z") },
  { slug: "reset-your-password", title: "Reset your password", updated: new Date("2026-11-02T09:00:00Z") },
] as unknown as Articles;

// getGettingStartedGroups already leaves out unpublished groups and pages with no published guides.
const groups = [
  { slug: "students", title: "Students", intro: "", externalUrl: "https://studentsupport.newhaven.edu/newstudent/", guideCount: 0 },
  { slug: "faculty-and-staff", title: "Faculty and staff", intro: "", externalUrl: null, guideCount: 3 },
];

beforeEach(() => {
  vi.mocked(connection).mockReset().mockResolvedValue(undefined);
  vi.mocked(getTopics).mockReset().mockResolvedValue(tree);
  vi.mocked(getAllArticles).mockReset().mockResolvedValue(articles);
  vi.mocked(getGettingStartedGroups).mockReset().mockResolvedValue(groups);
});

describe("the sitemap", () => {
  it("lists the public pages, topics with published guides, every published guide with its update date, and getting started pages on this site", async () => {
    expect(await sitemap()).toEqual([
      { url: "https://kb.newhaven.edu/" },
      { url: "https://kb.newhaven.edu/topics" },
      { url: "https://kb.newhaven.edu/topics/accounts" },
      { url: "https://kb.newhaven.edu/topics/resets" },
      { url: "https://kb.newhaven.edu/topics/wi-fi%20%26%20network" },
      { url: "https://kb.newhaven.edu/articles" },
      { url: "https://kb.newhaven.edu/articles/connect-to-chargerwifi", lastModified: new Date("2026-12-20T15:30:00Z") },
      { url: "https://kb.newhaven.edu/articles/reset-your-password", lastModified: new Date("2026-11-02T09:00:00Z") },
      { url: "https://kb.newhaven.edu/getting-started" },
      { url: "https://kb.newhaven.edu/getting-started/faculty-and-staff" },
      { url: "https://kb.newhaven.edu/accessibility" },
    ]);
  });

  it("still lists the fixed pages when nothing is published", async () => {
    vi.mocked(getTopics).mockResolvedValue([topic("empty-topic", 0)] as unknown as Tree);
    vi.mocked(getAllArticles).mockResolvedValue([]);
    vi.mocked(getGettingStartedGroups).mockResolvedValue([]);
    expect((await sitemap()).map(({ url }) => url)).toEqual([
      "https://kb.newhaven.edu/",
      "https://kb.newhaven.edu/topics",
      "https://kb.newhaven.edu/articles",
      "https://kb.newhaven.edu/getting-started",
      "https://kb.newhaven.edu/accessibility",
    ]);
  });

  it("waits for a request before reading the database, so the build never queries it", async () => {
    // While prerendering at build time, connection() never settles; a rejection stands in for that here.
    const prerendering = new Error("prerendering stops here");
    vi.mocked(connection).mockRejectedValue(prerendering);
    await expect(sitemap()).rejects.toBe(prerendering);
    expect(getTopics).not.toHaveBeenCalled();
    expect(getAllArticles).not.toHaveBeenCalled();
    expect(getGettingStartedGroups).not.toHaveBeenCalled();
  });
});
