// How Duplicate names a copy: its title, the URL slugs it tries, and which saved version it copies.
// tests-db/article-duplicate.test.ts runs the action itself against PostgreSQL.
import { describe, expect, it } from "vitest";
import {
  duplicateSlugAttempts,
  duplicateSlugCandidates,
  duplicateSource,
  duplicateSourceLabel,
  duplicateTitle,
} from "@/lib/admin/article-duplicate";
import { validateArticle } from "@/lib/admin/validation";

/** Whether a save would accept `slug` and `title` for a new article. */
function accepted(slug: string, title: string) {
  const form = new FormData();
  form.set("slug", slug);
  form.set("title", title);
  form.set("summary", "");
  form.set("topicSlug", "it");
  form.set("body", JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }));
  return "data" in validateArticle(form);
}

describe("duplicateTitle", () => {
  it("adds (copy) to the title", () => {
    expect(duplicateTitle("Connect to the VPN")).toBe("Connect to the VPN (copy)");
    expect(duplicateTitle("Connect to the VPN (copy)")).toBe("Connect to the VPN (copy) (copy)");
  });

  it("shortens a long title so the copy's title still fits the 160-character limit", () => {
    const title = duplicateTitle(`${"a".repeat(150)} b${"c".repeat(20)}`);
    expect(title).toHaveLength(160);
    expect(title.endsWith(" (copy)")).toBe(true);
    expect(accepted("a-copy", title)).toBe(true);
  });

  it("never cuts a character in half or leaves a space before (copy)", () => {
    const title = duplicateTitle(`${"a".repeat(152)}😀😀😀`);
    expect(title.isWellFormed()).toBe(true);
    expect(title.length).toBeLessThanOrEqual(160);
    expect(duplicateTitle(`${"a".repeat(152)} bbbbbbbb`)).toBe(`${"a".repeat(152)} (copy)`);
  });
});

describe("duplicateSlugCandidates", () => {
  it("tries <slug>-copy, then -copy-2, -copy-3 and so on", () => {
    const candidates = duplicateSlugCandidates("connect-to-vpn");
    expect(candidates.slice(0, 3)).toEqual(["connect-to-vpn-copy", "connect-to-vpn-copy-2", "connect-to-vpn-copy-3"]);
    expect(candidates).toHaveLength(duplicateSlugAttempts);
    expect(new Set(candidates).size).toBe(candidates.length);
  });

  it("follows the new-article slug rule, even for a long slug or one that predates it", () => {
    const long = duplicateSlugCandidates(`${"word-".repeat(19)}end`);
    const legacy = duplicateSlugCandidates("Old_Guide.v2");
    for (const slug of [...long, ...legacy]) expect(accepted(slug, "Copy")).toBe(true);
    expect(long.at(-1)!.length).toBeLessThanOrEqual(96);
    expect(legacy[0]).toBe("old-guide-v2-copy");
  });

  it("falls back to copy when nothing of the slug is usable", () => {
    expect(duplicateSlugCandidates("ü").slice(0, 2)).toEqual(["u-copy", "u-copy-2"]);
    expect(duplicateSlugCandidates("日本語").slice(0, 2)).toEqual(["copy", "copy-2"]);
  });
});

describe("duplicateSource", () => {
  it("copies the working draft when there is one, else the article itself", () => {
    expect(duplicateSourceLabel(duplicateSource({ published: true, hasWorkingDraft: true }))).toBe("the working draft");
    expect(duplicateSourceLabel(duplicateSource({ published: false, hasWorkingDraft: true }))).toBe("the working draft");
    expect(duplicateSourceLabel(duplicateSource({ published: true, hasWorkingDraft: false }))).toBe("the published version");
    expect(duplicateSourceLabel(duplicateSource({ published: false, hasWorkingDraft: false }))).toBe("the saved draft");
  });
});
