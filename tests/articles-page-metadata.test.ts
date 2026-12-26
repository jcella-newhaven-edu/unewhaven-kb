import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateMetadata } from "@/app/articles/page";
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

const metadataFor = (topic?: string | string[]) =>
  generateMetadata({ params: Promise.resolve({}), searchParams: Promise.resolve(topic === undefined ? {} : { topic }) });

beforeEach(() => {
  vi.mocked(getTopics).mockReset().mockResolvedValue(tree);
});

describe("All guides metadata", () => {
  it("is plain All guides with no topic, without reading the topics", async () => {
    expect(await metadataFor()).toEqual({ title: "All guides" });
    expect(await metadataFor("")).toEqual({ title: "All guides" });
    expect(getTopics).not.toHaveBeenCalled();
  });

  it("names a chosen topic and uses its description", async () => {
    expect(await metadataFor("accounts")).toEqual({
      title: "Accounts & Passwords · All guides",
      description: "Sign in and reset your password.",
    });
  });

  it("names a chosen subtopic, not its parent, and uses its own description", async () => {
    expect(await metadataFor("resets")).toEqual({
      title: "Password resets · All guides",
      description: "Forgot your password? Start here.",
    });
  });

  it("leaves the description out when the topic has none", async () => {
    const metadata = await metadataFor("printing");
    expect(metadata).toEqual({ title: "Printing · All guides" });
    expect(metadata).not.toHaveProperty("description");
  });

  it("is plain All guides for a topic that doesn't exist", async () => {
    expect(await metadataFor("deleted-topic")).toEqual({ title: "All guides" });
  });

  it("uses the first ?topic= when there are several", async () => {
    expect((await metadataFor(["printing", "accounts"])).title).toBe("Printing · All guides");
  });
});
