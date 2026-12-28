import { describe, expect, it } from "vitest";
import { sameSnapshot, type ArticleSnapshot } from "@/lib/admin/article-editorial";

const stored: ArticleSnapshot = {
  slug: "vpn-setup",
  title: "VPN setup",
  summary: "Connect from off campus.",
  topicSlug: "network",
  topicSlugs: ["network", "accounts", "remote"],
  // jsonb returns object keys sorted by length, then bytes.
  body: { type: "doc", content: [{ type: "paragraph", content: [{ text: "Install", type: "text" }] }] },
  bodyText: "Install",
  keywords: ["GlobalProtect"],
};

describe("sameSnapshot", () => {
  it("ignores object key order and the order of additional topics", () => {
    const submitted: ArticleSnapshot = {
      ...stored,
      topicSlugs: ["network", "remote", "accounts"],
      body: { content: [{ content: [{ type: "text", text: "Install" }], type: "paragraph" }], type: "doc" },
    };
    expect(sameSnapshot(submitted, stored)).toBe(true);
  });

  it.each<[string, Partial<ArticleSnapshot>]>([
    ["slug", { slug: "vpn-setup-windows" }],
    ["title", { title: "VPN" }],
    ["summary", { summary: "" }],
    ["primary topic", { topicSlug: "accounts", topicSlugs: ["accounts", "network", "remote"] }],
    ["additional topics", { topicSlugs: ["network", "accounts"] }],
    ["body", { body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Install", marks: [{ type: "bold" }] }] }] } }],
    ["trailing paragraph", { body: { type: "doc", content: [...stored.body!.content!, { type: "paragraph" }] } }],
    ["body text", { bodyText: "Install now" }],
  ])("sees a changed %s", (_field, change) => {
    expect(sameSnapshot({ ...stored, ...change }, stored)).toBe(false);
  });
});
