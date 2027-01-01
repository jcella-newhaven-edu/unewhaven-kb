import { describe, expect, it } from "vitest";
import {
  externalSite,
  GETTING_STARTED_GUIDES_MAX,
  gettingStartedHref,
  introParagraphs,
  isGettingStartedGroupId,
  parseGettingStartedForm,
  validGettingStartedUrl,
} from "@/lib/getting-started";

function form(fields: Record<string, string | string[]>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) data.append(name, item);
  }
  return data;
}

const page = { title: "Faculty and staff", slug: "faculty-and-staff", kind: "page", intro: "", guideSlugs: "[]" };

describe("getting started addresses", () => {
  it("links the index and each group's page", () => {
    expect(gettingStartedHref()).toBe("/getting-started");
    expect(gettingStartedHref("faculty-and-staff")).toBe("/getting-started/faculty-and-staff");
  });

  it("accepts only full https:// addresses without a user name or password", () => {
    expect(validGettingStartedUrl("https://example.edu/new")).toBe("https://example.edu/new");
    expect(validGettingStartedUrl("HTTPS://Example.edu")).toBe("https://example.edu/");
    for (const value of ["http://example.edu", "javascript:alert(1)", "https://", "example.edu", "https://a b.edu",
      "https://user:pass@example.edu/", `https://example.edu/${"a".repeat(2000)}`]) {
      expect(validGettingStartedUrl(value), value).toBeNull();
    }
  });

  it("names the site a link goes to", () => {
    expect(externalSite("https://www.example.edu/start/")).toBe("example.edu");
    expect(externalSite("https://studentsupport.newhaven.edu/newstudent/")).toBe("studentsupport.newhaven.edu");
  });

  it("splits an intro into paragraphs at blank lines", () => {
    expect(introParagraphs("First line\nstill first.\n\n  Second.\n\n\n")).toEqual(["First line still first.", "Second."]);
    expect(introParagraphs("   ")).toEqual([]);
  });

  it("takes group IDs only as positive whole numbers", () => {
    expect(isGettingStartedGroupId("12")).toBe(true);
    for (const value of ["0", "-1", "1.5", "abc", "", 3]) expect(isGettingStartedGroupId(value), String(value)).toBe(false);
  });
});

describe("parseGettingStartedForm", () => {
  it("reads a page with its guides in order, tidying the title and intro", () => {
    const parsed = parseGettingStartedForm(form({
      ...page,
      title: "  Faculty   and staff ",
      intro: "Welcome.\r\n\r\nStart here.  ",
      guideSlugs: JSON.stringify(["set-up-duo", "connect-to-wifi"]),
      externalUrl: "https://ignored.example.edu/",
      published: "on",
    }), true);
    expect(parsed).toEqual({
      data: {
        title: "Faculty and staff",
        slug: "faculty-and-staff",
        kind: "page",
        intro: "Welcome.\n\nStart here.",
        externalUrl: null,
        guideSlugs: ["set-up-duo", "connect-to-wifi"],
        published: true,
      },
    });
  });

  it("reads a link without guides, and ignores the slug when editing", () => {
    expect(parseGettingStartedForm(form({
      title: "Students", slug: "Not Read", kind: "link", externalUrl: " https://example.edu/new/ ", guideSlugs: "[\"x\"]",
    }), false)).toEqual({
      data: { title: "Students", slug: "", kind: "link", intro: "", externalUrl: "https://example.edu/new/", guideSlugs: [], published: false },
    });
  });

  it("needs a guide to publish a page, but not to save one unpublished", () => {
    expect(parseGettingStartedForm(form({ ...page, published: "on" }), true)).toEqual({
      fieldErrors: { guideSlugs: "Choose at least one guide before publishing this page, or leave it unpublished." },
    });
    expect("data" in parseGettingStartedForm(form(page), true)).toBe(true);
  });

  it.each([
    ["an empty title", { title: " " }, "title"],
    ["a long title", { title: "a".repeat(121) }, "title"],
    ["a bad slug", { slug: "Faculty Staff" }, "slug"],
    ["a long slug", { slug: "a".repeat(97) }, "slug"],
    ["an unknown type", { kind: "folder" }, "kind"],
    ["a long intro", { intro: "a".repeat(1001) }, "intro"],
    ["a control character in the intro", { intro: "a\u0007b" }, "intro"],
    ["repeated guides", { guideSlugs: JSON.stringify(["a", "a"]) }, "guideSlugs"],
    ["too many guides", { guideSlugs: JSON.stringify(Array.from({ length: GETTING_STARTED_GUIDES_MAX + 1 }, (_, n) => `guide-${n}`)) }, "guideSlugs"],
    ["guides that aren't a list", { guideSlugs: "{" }, "guideSlugs"],
    ["an http link", { kind: "link", externalUrl: "http://example.edu" }, "externalUrl"],
  ])("refuses %s", (_name, fields, field) => {
    const parsed = parseGettingStartedForm(form({ ...page, ...fields }), true);
    expect("fieldErrors" in parsed && Object.keys(parsed.fieldErrors)).toEqual([field]);
  });

  // Intro, Published and the guides may be left out, but none of the fields may be sent twice.
  it.each([
    ["a title", { title: ["Students", "Students"] }, "title"],
    ["a slug", { slug: ["students", "students"] }, "slug"],
    ["a type", { kind: ["page", "page"] }, "kind"],
    ["an intro", { intro: ["Welcome.", "Welcome."] }, "intro"],
    ["the guides", { guideSlugs: ["[]", "[]"] }, "guideSlugs"],
    ["the published box", { published: ["on", "on"] }, "published"],
    ["a link address", { kind: "link", externalUrl: ["https://example.edu/", "https://example.edu/"] }, "externalUrl"],
  ])("refuses %s sent twice", (_name, fields, field) => {
    const parsed = parseGettingStartedForm(form({ ...page, ...fields }), true);
    expect("fieldErrors" in parsed && Object.keys(parsed.fieldErrors)).toEqual([field]);
  });

  it("reads a missing intro, guides and published box as empty, none and unpublished", () => {
    expect(parseGettingStartedForm(form({ title: "Students", kind: "page" }), false)).toEqual({
      data: { title: "Students", slug: "", kind: "page", intro: "", externalUrl: null, guideSlugs: [], published: false },
    });
  });
});
