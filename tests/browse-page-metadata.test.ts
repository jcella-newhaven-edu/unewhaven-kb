import { beforeEach, describe, expect, it, vi } from "vitest";
import { metadata as aToZMetadata } from "@/app/articles/page";
import { generateMetadata } from "@/app/topics/[topic]/page";
import { metadata as topicsMetadata } from "@/app/topics/page";
import { getTopics } from "@/lib/data/topics";

vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("@/lib/data/topics", () => ({ getTopics: vi.fn() }));
vi.mock("@/lib/data/articles", () => ({ getAllArticles: vi.fn() }));

type Tree = Awaited<ReturnType<typeof getTopics>>;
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

const metadataFor = (topic: string) => generateMetadata({ params: Promise.resolve({ topic }), searchParams: Promise.resolve({}) });

beforeEach(() => {
  vi.mocked(getTopics).mockReset().mockResolvedValue(tree);
});

describe("browse page titles", () => {
  it("names the Topics and All guides pages", () => {
    expect(topicsMetadata).toEqual({ title: "Topics" });
    expect(aToZMetadata).toEqual({ title: "All guides" });
  });
});

describe("a topic page's metadata", () => {
  it("names the topic and uses its description", async () => {
    expect(await metadataFor("accounts")).toEqual({
      title: "Accounts & Passwords",
      description: "Sign in and reset your password.",
    });
  });

  it("names a subtopic, not its parent, and uses its own description", async () => {
    expect(await metadataFor("resets")).toEqual({
      title: "Password resets",
      description: "Forgot your password? Start here.",
    });
  });

  it("leaves the description out when the topic has none", async () => {
    const metadata = await metadataFor("printing");
    expect(metadata).toEqual({ title: "Printing" });
    expect(metadata).not.toHaveProperty("description");
  });

  it("is empty for a topic that doesn't exist, whose page is a 404", async () => {
    expect(await metadataFor("deleted-topic")).toEqual({});
  });
});
