import { describe, expect, it } from "vitest";
import { adminArticleHref, adminTopicHref } from "@/lib/admin-links";

describe("admin links", () => {
  it("encodes the slug into the article editor's and topic edit page's addresses", () => {
    expect(adminArticleHref("vpn-setup")).toBe("/admin/articles/vpn-setup");
    expect(adminArticleHref("a/b c")).toBe("/admin/articles/a%2Fb%20c");
    expect(adminTopicHref("wi-fi & network")).toBe("/admin/topics/wi-fi%20%26%20network");
  });
});
