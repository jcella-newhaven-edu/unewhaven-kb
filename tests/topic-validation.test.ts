// The topic field rules the Topics form and content imports share, so an import can't store a
// topic a save would refuse.
import { describe, expect, it, vi } from "vitest";
import { parseContentTransfer } from "@/lib/admin/content-transfer-format";
import { readAdminSession } from "@/lib/admin/auth";
import { createTopic } from "@/lib/admin/topic-actions";
import {
  isTopicDescription,
  isTopicSortOrder,
  topicDescriptionMessage,
  topicSlugMax,
  topicTitleCharactersMessage,
  topicTitleError,
  topicTitleMessage,
} from "@/lib/admin/topic-validation";
import { withTransaction } from "@/lib/postgres";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn() }));
vi.mock("@/lib/postgres", () => ({ withTransaction: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

describe("topic field rules", () => {
  it("allow a single-line title of 1 to 160 characters, with the article title's messages", () => {
    expect(topicTitleError("Accounts")).toBeNull();
    expect(topicTitleError("a".repeat(160))).toBeNull();
    for (const title of ["", "a".repeat(161), "Two\nlines", "Return\rhere"]) {
      expect(topicTitleError(title), JSON.stringify(title)).toBe(topicTitleMessage);
    }
    // A short title with a pasted tab isn't told it's the wrong length.
    for (const title of ["Tab\there", "Wi\u0007Fi", "A\u0085B", "Esc\u001bhere", "V\u000btab"]) {
      expect(topicTitleError(title), JSON.stringify(title)).toBe(topicTitleCharactersMessage);
    }
  });

  it("allow a plain-text description of up to 500 characters, on several lines", () => {
    for (const description of ["", "a".repeat(500), "Two\nlines\r\nwith\ta tab"]) expect(isTopicDescription(description)).toBe(true);
    for (const description of ["a".repeat(501), "Bell\u0007", "Next\u0085line", "Del\u007f"]) {
      expect(isTopicDescription(description), JSON.stringify(description)).toBe(false);
    }
  });

  it("allow a sort order that fits a PostgreSQL integer", () => {
    for (const sortOrder of [0, -2147483648, 2147483647]) expect(isTopicSortOrder(sortOrder)).toBe(true);
    for (const sortOrder of [1.5, 2147483648, -2147483649, Number.NaN]) expect(isTopicSortOrder(sortOrder)).toBe(false);
  });
});

describe("the Topics form and imports", () => {
  async function formErrors(fields: { title: string; description: string; sortOrder: string }) {
    vi.mocked(readAdminSession).mockResolvedValue({ id: "e", displayName: "Editor", email: null, role: "editor" });
    const form = new FormData();
    form.set("slug", "accounts");
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    form.set("parentSlug", "");
    // A valid form goes on to save, which the mocked transaction skips, and returns nothing.
    const state: { fieldErrors?: Record<string, string> } | undefined = await createTopic({}, form);
    return state?.fieldErrors ?? {};
  }

  function importIssues(topic: Record<string, unknown>) {
    const parsed = parseContentTransfer(JSON.stringify({ format: "unewhaven-kb", version: 1, topics: [{ slug: "accounts", ...topic }], articles: [] }));
    return "issues" in parsed ? parsed.issues : [];
  }

  it("refuse the same titles and descriptions with the same messages", async () => {
    const valid = { title: "Accounts", description: "", sortOrder: "0" };
    for (const title of ["", "a".repeat(161), "Two\nlines"]) {
      expect((await formErrors({ ...valid, title })).title, JSON.stringify(title)).toBe(topicTitleMessage);
      expect(importIssues({ title }), JSON.stringify(title)).toEqual([`Topic 1. ${topicTitleMessage}`]);
    }
    for (const title of ["Tab\there", "Wi\u0007Fi", "A\u0085B", "Nul\u0000here"]) {
      expect((await formErrors({ ...valid, title })).title, JSON.stringify(title)).toBe(topicTitleCharactersMessage);
      expect(importIssues({ title }), JSON.stringify(title)).toEqual([`Topic 1. ${topicTitleCharactersMessage}`]);
    }
    for (const description of ["a".repeat(501), "Bell\u0007"]) {
      expect((await formErrors({ ...valid, description })).description, JSON.stringify(description)).toBe(topicDescriptionMessage);
      expect(importIssues({ title: "Accounts", description }), JSON.stringify(description)).toEqual([`Topic 1. ${topicDescriptionMessage}`]);
    }
    expect(await formErrors({ ...valid, title: "a".repeat(160), description: "a".repeat(500) })).toEqual({});
    expect(importIssues({ title: "a".repeat(160), description: "a".repeat(500) })).toEqual([]);
    expect(withTransaction).toHaveBeenCalled();
  });

  it("give a new topic's URL slug the form's length limit", async () => {
    const valid = { title: "Accounts", description: "", sortOrder: "0" };
    const fields = async (slug: string) => {
      vi.mocked(readAdminSession).mockResolvedValue({ id: "e", displayName: "Editor", email: null, role: "editor" });
      const form = new FormData();
      for (const [name, value] of Object.entries({ ...valid, slug, parentSlug: "" })) form.set(name, value);
      return ((await createTopic({}, form)) as { fieldErrors?: Record<string, string> } | undefined)?.fieldErrors ?? {};
    };
    expect(await fields("a".repeat(topicSlugMax))).toEqual({});
    expect((await fields("a".repeat(topicSlugMax + 1))).slug).toBe(`Use up to ${topicSlugMax} lowercase letters, numbers, or hyphen-separated words.`);
  });

  it("refuse a sort order outside a PostgreSQL integer", async () => {
    const valid = { title: "Accounts", description: "" };
    expect((await formErrors({ ...valid, sortOrder: "2147483648" })).sortOrder).toBeDefined();
    expect(importIssues({ title: "Accounts", sortOrder: 2147483648 })).toHaveLength(1);
    expect(await formErrors({ ...valid, sortOrder: "-2147483648" })).toEqual({});
    expect(importIssues({ title: "Accounts", sortOrder: -2147483648 })).toEqual([]);
  });
});
