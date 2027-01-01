import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArticleAccordion, ArticleAccordionItem, ArticleTab, ArticleTabs } from "@/app/admin/articles/editor-extensions";
import {
  articleAccordionSectionsMin,
  articlePanelsMax,
  articleTabsMin,
  isArticleSlug,
  isUuid,
  parseArticleBody,
  splitArticleKeywords,
  validateArticle,
  validateArticleEditVersion,
  validateArticleKeywords,
  validateArticleReviewToken,
  validateArticleRevisionId,
  validateArticleVersion,
  validateReviewDueOn,
  validateReviewNote,
  validateRelatedSlugs,
  validateReviewRequestToken,
  validHref,
  validReviewDate,
  validRevisionId,
} from "@/lib/admin/validation";

type Node = { type: string; [key: string]: unknown };

const text = (value: string, marks?: unknown[]): Node => ({ type: "text", text: value, ...(marks && { marks }) });
const paragraph = (...content: Node[]): Node => content.length ? { type: "paragraph", content } : { type: "paragraph" };
const doc = (...content: unknown[]) => JSON.stringify({ type: "doc", content });
const body = (...content: unknown[]) => parseArticleBody(doc(...content));

function form(fields: Record<string, string | string[]>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) data.append(name, item);
  }
  return data;
}

const newArticle = {
  slug: "reset-password",
  title: "Reset your password",
  summary: "How to reset it.",
  topicSlug: "accounts",
  body: doc(paragraph(text("Go to the portal."))),
};

function without(name: keyof typeof newArticle) {
  const fields: Partial<typeof newArticle> = { ...newArticle };
  delete fields[name];
  return fields as Record<string, string>;
}

const accountId = "0b5f2a7c-1d2e-4f30-9a8b-112233445566";
const version = "2026-12-22T15:04:05.123456Z";

function fieldErrors(result: ReturnType<typeof validateArticle>) {
  return "fieldErrors" in result ? result.fieldErrors : {};
}

describe("validateArticle", () => {
  it("accepts a new article and fills in defaults", () => {
    const result = validateArticle(form({ ...newArticle, title: "  Reset your password  " }));
    expect(result).toEqual({
      data: {
        slug: "reset-password",
        title: "Reset your password",
        summary: "How to reset it.",
        topicSlug: "accounts",
        topicSlugs: ["accounts"],
        published: false,
        content: {
          body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Go to the portal." }] }] },
          bodyText: "Go to the portal.",
        },
        intent: undefined,
        ownerId: undefined,
        reviewDueOn: undefined,
        reviewToken: null,
      },
    });
  });

  it("checks new slugs", () => {
    expect(fieldErrors(validateArticle(form({ ...newArticle, slug: "Reset Password" }))).slug)
      .toBe("Use up to 96 lowercase letters, numbers, or hyphen-separated words.");
    expect(fieldErrors(validateArticle(form({ ...newArticle, slug: "a--b" }))).slug).toBeDefined();
    expect(fieldErrors(validateArticle(form({ ...newArticle, slug: "-a" }))).slug).toBeDefined();
    expect(fieldErrors(validateArticle(form({ ...newArticle, slug: "a".repeat(97) }))).slug).toBeDefined();
    expect(fieldErrors(validateArticle(form({ ...newArticle, slug: "new" }))).slug)
      .toBe("The slug “new” is reserved. Choose another URL.");

    const trimmed = validateArticle(form({ ...newArticle, slug: "  reset-password  " }));
    expect("data" in trimmed && trimmed.data.slug).toBe("reset-password");
  });

  it("keeps an existing slug that predates the naming rule when it is unchanged", () => {
    const fields = { ...newArticle, slug: "Old_Slug " };
    const result = validateArticle(form(fields), "Old_Slug ");
    expect("data" in result && result.data.slug).toBe("Old_Slug ");
    expect(fieldErrors(validateArticle(form(fields), "Other")).slug).toBeDefined();
  });

  it("checks the title and summary", () => {
    for (const title of ["", "   ", "a".repeat(161)]) {
      expect(fieldErrors(validateArticle(form({ ...newArticle, title }))).title, JSON.stringify(title))
        .toBe("Enter a title between 1 and 160 characters.");
    }
    // A short title with a pasted tab isn't told it's the wrong length.
    for (const title of ["Tab\there", "Bell\u0007", "Del\u007f", "Next\u0085line"]) {
      expect(fieldErrors(validateArticle(form({ ...newArticle, title }))).title, JSON.stringify(title))
        .toBe("Remove tabs and other special characters from the title.");
    }
    expect(fieldErrors(validateArticle(form({ ...newArticle, title: "a".repeat(160) }))).title).toBeUndefined();
    // FormData stores lone surrogates as U+FFFD, so form text always arrives well-formed.
    const replaced = validateArticle(form({ ...newArticle, title: "A\uD800" }));
    expect("data" in replaced && replaced.data.title).toBe("A\uFFFD");

    expect(fieldErrors(validateArticle(form(without("summary")))).summary).toBe("Use 500 characters or fewer for the summary.");
    expect(fieldErrors(validateArticle(form({ ...newArticle, summary: "a".repeat(501) }))).summary).toBeDefined();
    // Control characters are refused with their own message: NUL, the rest of C0, DEL and C1.
    for (const summary of ["a\0b", "Bell\u0007", "Line\u000bbreak", "Esc\u001b", "Del\u007f", "Next\u0085line", "CSI\u009b"]) {
      expect(fieldErrors(validateArticle(form({ ...newArticle, summary }))).summary, JSON.stringify(summary))
        .toBe("Remove the special characters from the summary.");
    }
    // Line breaks and tabs are allowed in summaries.
    for (const summary of ["One\nTwo", "One\r\nTwo", "One\tTwo"]) {
      expect(fieldErrors(validateArticle(form({ ...newArticle, summary }))).summary, JSON.stringify(summary)).toBeUndefined();
    }
  });

  it("treats a repeated field as invalid, even with the same value", () => {
    expect(fieldErrors(validateArticle(form({ ...newArticle, title: ["One", "Two"] }))).title).toBeDefined();
    expect(fieldErrors(validateArticle(form({ ...newArticle, summary: ["", ""] }))).summary).toBeDefined();
    expect(fieldErrors(validateArticle(form({ ...newArticle, topicSlug: ["accounts", "accounts"] }))).topicSlug).toBeDefined();
    expect(fieldErrors(validateArticle(form({ ...newArticle, keywords: ["vpn", "vpn"] }))).keywords).toBe("Enter the keywords in one field.");
  });

  it("checks topics", () => {
    expect(fieldErrors(validateArticle(form({ ...newArticle, topicSlug: "" }))).topicSlug).toBe("Choose an existing topic.");
    // No topic's slug has a control character, so one is refused before the database is asked.
    for (const topicSlug of ["accounts\u0007", "accounts\u0085"]) {
      expect(fieldErrors(validateArticle(form({ ...newArticle, topicSlug }))).topicSlug, JSON.stringify(topicSlug)).toBe("Choose an existing topic.");
    }
    expect(fieldErrors(validateArticle(form({ ...newArticle, additionalTopicSlug: "email\u0085" }))).additionalTopicSlug).toBeDefined();

    const result = validateArticle(form({ ...newArticle, additionalTopicSlug: ["email", "wifi"] }));
    expect("data" in result && result.data.topicSlugs).toEqual(["accounts", "email", "wifi"]);

    expect(fieldErrors(validateArticle(form({ ...newArticle, additionalTopicSlug: ["email", "email"] }))).additionalTopicSlug)
      .toBe("Choose each topic only once.");
    expect(fieldErrors(validateArticle(form({ ...newArticle, additionalTopicSlug: "accounts" }))).additionalTopicSlug)
      .toBe("Choose each topic only once.");
    expect(fieldErrors(validateArticle(form({ ...newArticle, additionalTopicSlug: "" }))).additionalTopicSlug)
      .toBe("Choose up to 99 existing additional topics.");
    const many = Array.from({ length: 100 }, (_, index) => `topic-${index}`);
    expect(fieldErrors(validateArticle(form({ ...newArticle, additionalTopicSlug: many }))).additionalTopicSlug)
      .toBe("Choose up to 99 existing additional topics.");
  });

  it("works out whether the article is published", () => {
    const published = (fields: Record<string, string>) => {
      const result = validateArticle(form({ ...newArticle, ...fields }));
      return "data" in result ? result.data.published : fieldErrors(result);
    };
    expect(published({})).toBe(false);
    expect(published({ published: "true" })).toBe(true);
    expect(published({ intent: "apply" })).toBe(true);
    expect(published({ intent: "apply", published: "false" })).toBe(false);
    // A working draft never publishes, whatever the published field says.
    expect(published({ intent: "working-draft", published: "true" })).toBe(false);
    // Nor does submitting for review.
    expect(published({ intent: "submit-review", published: "true" })).toBe(false);
    expect(published({ published: "yes" })).toEqual({ published: "Choose Draft or Published." });
    expect(published({ intent: "publish" })).toEqual({ intent: "Choose how to save the article." });
  });

  it("checks the owner and review date", () => {
    const existing = { ...newArticle, reviewToken: "7" };
    const ok = validateArticle(form({ ...existing, ownerId: accountId, reviewDueOn: "2027-01-31" }), "reset-password");
    expect("data" in ok && [ok.data.ownerId, ok.data.reviewDueOn, ok.data.reviewToken]).toEqual([accountId, "2027-01-31", "7"]);

    const upper = validateArticle(form({ ...existing, ownerId: accountId.toUpperCase() }), "reset-password");
    expect("data" in upper && upper.data.ownerId).toBe(accountId.toLowerCase());

    const cleared = validateArticle(form({ ...existing, ownerId: "", reviewDueOn: "" }), "reset-password");
    expect("data" in cleared && [cleared.data.ownerId, cleared.data.reviewDueOn]).toEqual([null, null]);

    expect(fieldErrors(validateArticle(form({ ...existing, ownerId: "admin" }), "reset-password")).ownerId)
      .toBe("Choose a valid editorial account.");
    expect(fieldErrors(validateArticle(form({ ...existing, reviewDueOn: "2027-02-30" }), "reset-password")).reviewDueOn)
      .toBe("Enter a valid review date.");
  });

  it("requires a review token to change review settings on an existing article", () => {
    const fields = { ...newArticle, ownerId: "" };
    expect(fieldErrors(validateArticle(form(fields), "reset-password")).reviewToken)
      .toBe("Undo your review changes, then save again.");
    expect(fieldErrors(validateArticle(form({ ...fields, reviewToken: "x" }), "reset-password")).reviewToken).toBeDefined();
    // New articles have no review token yet.
    expect(fieldErrors(validateArticle(form(fields))).reviewToken).toBeUndefined();
  });

  it("only reads the body of an existing article when it is sent", () => {
    const result = validateArticle(form(without("body")), "reset-password");
    expect("data" in result && result.data.content).toBeNull();
    expect(fieldErrors(validateArticle(form(without("body")))).body)
      .toBe("Enter an article body smaller than 200,000 characters.");
    expect(fieldErrors(validateArticle(form({ ...newArticle, body: "{" }))).body).toBe("The article body could not be read.");
  });

  it("reads search keywords, leaving them out when the form doesn't send the field", () => {
    expect(validateArticle(form(newArticle))).toMatchObject({ data: { keywords: undefined } });
    expect(validateArticle(form({ ...newArticle, keywords: "" }))).toMatchObject({ data: { keywords: [] } });
    expect(validateArticle(form({ ...newArticle, keywords: " Duo Mobile, 2FA\nduo  mobile,, " })))
      .toMatchObject({ data: { keywords: ["Duo Mobile", "2FA"] } });
    expect(fieldErrors(validateArticle(form({ ...newArticle, keywords: ["a", "b"] }))))
      .toEqual({ keywords: "Enter the keywords in one field." });
    expect(fieldErrors(validateArticle(form({ ...newArticle, keywords: "a".repeat(41) }))))
      .toEqual({ keywords: `Keep each keyword to 40 characters or fewer. Shorten “${"a".repeat(41)}”.` });
  });

  it("reads the audience, leaving it out when the form doesn't send the field", () => {
    expect(validateArticle(form(newArticle))).toMatchObject({ data: { audience: undefined } });
    for (const audience of ["everyone", "students", "faculty_staff"]) {
      expect(validateArticle(form({ ...newArticle, audience })), audience).toMatchObject({ data: { audience } });
    }
    for (const audience of ["", "Students", "faculty-staff", "staff", ["students", "everyone"]]) {
      expect(fieldErrors(validateArticle(form({ ...newArticle, audience }))), String(audience))
        .toEqual({ audience: "Choose Everyone, Students only, or Faculty and staff only." });
    }
  });

  it("reports every invalid field at once", () => {
    expect(Object.keys(fieldErrors(validateArticle(form({ slug: "new", title: "", topicSlug: "" }))))).toEqual(
      ["slug", "title", "summary", "topicSlug", "body"],
    );
  });
});

describe("related guides", () => {
  it("are read from one JSON field, in order, and left out when the form doesn't send it", () => {
    expect(validateArticle(form(newArticle))).toMatchObject({ data: { relatedSlugs: undefined } });
    expect(validateArticle(form({ ...newArticle, relatedSlugs: "[]" }))).toMatchObject({ data: { relatedSlugs: [] } });
    expect(validateArticle(form({ ...newArticle, relatedSlugs: JSON.stringify(["wifi", "duo"]) })))
      .toMatchObject({ data: { relatedSlugs: ["wifi", "duo"] } });
  });

  it("refuse more than five, repeats, the article itself, and anything that isn't a list of slugs", () => {
    const choose = "Choose related guides from the list.";
    for (const raw of ["wifi", "{}", JSON.stringify([5]), JSON.stringify(["a/b"]), JSON.stringify([""])]) {
      expect(fieldErrors(validateArticle(form({ ...newArticle, relatedSlugs: raw }))), raw).toEqual({ relatedSlugs: choose });
    }
    expect(fieldErrors(validateArticle(form({ ...newArticle, relatedSlugs: ["[]", "[]"] })))).toEqual({ relatedSlugs: choose });
    expect(fieldErrors(validateArticle(form({ ...newArticle, relatedSlugs: JSON.stringify(["a", "b", "c", "d", "e", "f"]) }))))
      .toEqual({ relatedSlugs: "Choose up to 5 related guides." });
    expect(fieldErrors(validateArticle(form({ ...newArticle, relatedSlugs: JSON.stringify(["wifi", "wifi"]) }))))
      .toEqual({ relatedSlugs: "Choose each related guide only once." });
    // An existing article can't pick itself, by its saved slug.
    expect(fieldErrors(validateArticle(form({ ...newArticle, relatedSlugs: JSON.stringify(["reset-password"]) }), "reset-password")))
      .toEqual({ relatedSlugs: "An article can’t be its own related guide." });
  });

  it("allow exactly five", () => {
    const five = ["a", "b", "c", "d", "e"];
    expect(validateRelatedSlugs(five)).toEqual({ relatedSlugs: five });
    expect(validateRelatedSlugs([...five, "f"])).toEqual({ error: "Choose up to 5 related guides." });
    expect(validateRelatedSlugs(five, "c")).toEqual({ error: "An article can’t be its own related guide." });
  });
});

describe("article search keywords", () => {
  it("splits on commas and new lines, collapses spaces and keeps the first of repeats, ignoring case", () => {
    expect(splitArticleKeywords("VPN,  remote   access ,\nvpn, ,ＶＰＮ client")).toEqual(["VPN", "remote access", "VPN client"]);
    expect(splitArticleKeywords("")).toEqual([]);
  });

  it("allows up to 20 keywords of up to 40 characters", () => {
    const twenty = Array.from({ length: 20 }, (_, index) => `keyword ${index}`);
    expect(validateArticleKeywords(twenty.join(", "))).toEqual({ keywords: twenty });
    expect(validateArticleKeywords([...twenty, "one more"].join(", "))).toEqual({ error: "Use up to 20 keywords. There are 21." });
    expect(validateArticleKeywords(`vpn, ${"a".repeat(40)}`)).toEqual({ keywords: ["vpn", "a".repeat(40)] });
    expect(validateArticleKeywords(`vpn, ${"b".repeat(41)}`)).toEqual({
      error: `Keep each keyword to 40 characters or fewer. Shorten “${"b".repeat(41)}”.`,
    });
  });

  it("refuses control characters, text that isn't well-formed and very long input", () => {
    const plain = { error: "Use up to 20 keywords of plain text, separated by commas." };
    expect(validateArticleKeywords("vpn\u0000client")).toEqual(plain);
    expect(validateArticleKeywords("vpn\uD800")).toEqual(plain);
    expect(validateArticleKeywords(",".repeat(2001))).toEqual(plain);
    expect(validateArticleKeywords("vpn,\r\n\tclient")).toEqual({ keywords: ["vpn", "client"] });
  });
});

describe("article versions and tokens", () => {
  it("validates the slug and update token", () => {
    expect(validateArticleVersion(form({ slug: "a", updatedToken: version }))).toEqual({ data: { slug: "a", updatedToken: version } });
    expect(validateArticleVersion(form({ originalSlug: "a", updatedToken: version }), "originalSlug"))
      .toEqual({ data: { slug: "a", updatedToken: version } });
    expect(validateArticleVersion(form({ slug: "a/b", updatedToken: version })))
      .toEqual({ fieldErrors: { slug: "This article has an invalid URL." } });
    for (const token of ["", "2026-12-22T15:04:05.123Z", "2026-12-22 15:04:05.123456Z"]) {
      expect(validateArticleVersion(form({ slug: "a", updatedToken: token })))
        .toEqual({ fieldErrors: { updatedToken: "Reload this page before changing the article." } });
    }
  });

  it("validates the working-draft token", () => {
    const base = { originalSlug: "a", updatedToken: version };
    expect(validateArticleEditVersion(form(base))).toEqual({ data: { slug: "a", updatedToken: version, draftToken: null } });
    expect(validateArticleEditVersion(form({ ...base, draftToken: "" }))).toEqual({ data: { slug: "a", updatedToken: version, draftToken: null } });
    expect(validateArticleEditVersion(form({ ...base, draftToken: version })))
      .toEqual({ data: { slug: "a", updatedToken: version, draftToken: version } });
    expect(validateArticleEditVersion(form({ ...base, draftToken: "stale" })))
      .toEqual({ fieldErrors: { draftToken: "Reload this page before changing the working draft." } });
    expect(validateArticleEditVersion(form({ ...base, draftToken: [version, version] })))
      .toEqual({ fieldErrors: { draftToken: "Reload this page before changing the working draft." } });
  });

  it("accepts revision IDs and review tokens in the PostgreSQL bigint range", () => {
    const revision = (value: string) => validateArticleRevisionId(form({ revisionId: value }));
    expect(revision("12")).toBe("12");
    expect(revision("9223372036854775807")).toBe("9223372036854775807");
    expect(revision("0")).toBeNull();
    for (const value of ["9223372036854775808", "99999999999999999999", "01", "-1", "1.5", " 1", ""]) {
      expect(revision(value), value).toBeNull();
    }
    expect(validateArticleRevisionId(new FormData())).toBeNull();
    // The history panel's text lookup gets the ID as an argument, not a form field.
    expect(validRevisionId("9223372036854775807")).toBe("9223372036854775807");
    for (const value of ["0", "9223372036854775808", "01", "", 7, null, undefined]) {
      expect(validRevisionId(value), String(value)).toBeNull();
    }

    expect(validateArticleReviewToken(form({ reviewToken: "0" }))).toBe("0");
    expect(validateArticleReviewToken(form({ reviewToken: "9223372036854775808" }))).toBeNull();
  });
});

describe("validateReviewDueOn", () => {
  it("reads one review date, or an empty one that clears it", () => {
    expect(validateReviewDueOn(form({ reviewDueOn: "2027-01-31" }))).toEqual({ data: "2027-01-31" });
    expect(validateReviewDueOn(form({ reviewDueOn: "" }))).toEqual({ data: null });
    const invalid = { fieldErrors: { reviewDueOn: "Enter a valid review date." } };
    expect(validateReviewDueOn(form({ reviewDueOn: "2027-02-30" }))).toEqual(invalid);
    expect(validateReviewDueOn(form({ reviewDueOn: ["2027-01-31", "2027-01-31"] }))).toEqual(invalid);
    expect(validateReviewDueOn(new FormData())).toEqual(invalid);
  });
});

describe("validReviewDate", () => {
  it("accepts real calendar dates only", () => {
    expect(validReviewDate("2027-01-31")).toBe(true);
    expect(validReviewDate("2028-02-29")).toBe(true);
    for (const value of ["2027-02-29", "2027-13-01", "2027-04-31", "2027-1-01", "0000-01-01", "2027-01-01T00:00", ""]) {
      expect(validReviewDate(value), value).toBe(false);
    }
  });
});

describe("isArticleSlug", () => {
  it("allows older slugs but not path tricks or control characters", () => {
    expect(isArticleSlug("reset-password")).toBe(true);
    expect(isArticleSlug("Old_Slug v2")).toBe(true);
    expect(isArticleSlug("a".repeat(200))).toBe(true);
    for (const value of ["", ".", "..", "a/b", "a\\b", "a\u0000b", "a\u007fb", "\uD800", "a".repeat(201)]) {
      expect(isArticleSlug(value), JSON.stringify(value)).toBe(false);
    }
  });
});

describe("validHref", () => {
  it("allows web, mail, site-relative and fragment links", () => {
    for (const href of [
      "https://example.com",
      "http://example.com/a?b=c#d",
      "HTTPS://EXAMPLE.COM",
      "mailto:help@newhaven.edu",
      "/kb/articles/reset-password",
      "#section",
    ]) {
      expect(validHref(href), href).toBe(true);
    }
  });

  it("rejects other schemes and unsafe forms", () => {
    for (const href of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox",
      "ftp://example.com",
      "tel:+12035551234",
      "//evil.example",
      "example.com",
      "https://",
      "mailto:",
      "https://user:pass@example.com",
      "https://example.com/a b",
      "https://example.com/\t",
      "/\\evil.example",
      "https:\\\\evil.example",
      "\uD800",
      `https://example.com/${"a".repeat(2048)}`,
    ]) {
      expect(validHref(href), JSON.stringify(href)).toBe(false);
    }
    expect(validHref(null)).toBe(false);
    expect(validHref(1)).toBe(false);
  });
});

describe("parseArticleBody", () => {
  it("rejects missing, oversized and unreadable bodies", () => {
    expect(() => parseArticleBody(null)).toThrow("Enter an article body smaller than 200,000 characters.");
    expect(() => parseArticleBody(" ".repeat(200_001))).toThrow("Enter an article body smaller than 200,000 characters.");
    expect(() => parseArticleBody("not json")).toThrow("The article body could not be read.");
  });

  it("accepts an empty document", () => {
    expect(parseArticleBody('{"type":"doc"}')).toEqual({ body: { type: "doc" }, bodyText: "" });
    expect(body(paragraph())).toEqual({ body: { type: "doc", content: [{ type: "paragraph" }] }, bodyText: "" });
  });

  it("only allows known elements in their usual places", () => {
    const unsupported = "The article body contains an unsupported element.";
    expect(() => parseArticleBody(JSON.stringify(paragraph(text("a"))))).toThrow(unsupported);
    expect(() => parseArticleBody("[]")).toThrow(unsupported);
    expect(() => body({ type: "script" })).toThrow(unsupported);
    expect(() => body(text("loose text"))).toThrow(unsupported);
    expect(() => body({ type: "paragraph", content: [paragraph()] })).toThrow(unsupported);
    expect(() => body({ type: "horizontalRule", content: [] })).toThrow("The article body contains invalid nested content.");
    expect(() => body({ type: "paragraph", content: "text" })).toThrow("The article body contains invalid nested content.");
  });

  it("drops unknown attributes and properties", () => {
    const result = body({
      type: "paragraph",
      attrs: { style: "color: red" },
      onclick: "alert(1)",
      content: [text("Hi", [{ type: "bold", attrs: { class: "x" } }])],
    });
    expect(result.body).toEqual({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi", marks: [{ type: "bold" }] }] }] });
  });

  it("limits nesting depth and element count", () => {
    const quoted = (count: number) => {
      let nested: Node = paragraph(text("deep"));
      for (let index = 0; index < count; index += 1) nested = { type: "blockquote", content: [nested] };
      return nested;
    };
    // The document, 22 blockquotes, the paragraph and the text make 25 levels, which is the limit.
    expect(() => body(quoted(22))).not.toThrow();
    expect(() => body(quoted(23))).toThrow("The article body contains too many nested elements.");

    // The document itself counts, so 4,999 paragraphs fit and 5,000 do not.
    expect(() => body(...Array.from({ length: 4999 }, () => paragraph()))).not.toThrow();
    expect(() => body(...Array.from({ length: 5000 }, () => paragraph()))).toThrow("too many nested elements");
  });

  it("checks text", () => {
    expect(() => body(paragraph(text("")))).toThrow("The article body contains invalid text.");
    expect(() => body(paragraph(text("\uD800")))).toThrow("The article body contains invalid text.");
    expect(() => body(paragraph({ type: "text", text: 1 }))).toThrow("The article body contains invalid text.");
  });

  it("refuses control characters in text, as the other fields do, and shows where", () => {
    const special = (excerpt: string) =>
      `Remove the special characters, shown here as \uFFFD, from the article body text “${excerpt}”. They can come from text pasted from another program.`;
    // NUL, other C0 characters, DEL and C1 characters such as NEL.
    for (const [value, excerpt] of [
      ["a\0b", "a\uFFFDb"], ["Bell\u0007", "Bell\uFFFD"], ["Line\u000bbreak", "Line\uFFFDbreak"],
      ["Esc\u001b[0m", "Esc\uFFFD[0m"], ["Del\u007f", "Del\uFFFD"], ["Next\u0085line", "Next\uFFFDline"], ["CSI\u009b", "CSI\uFFFD"],
    ]) {
      expect(() => body(paragraph(text(value))), JSON.stringify(value)).toThrow(special(excerpt));
    }
    // In long text, the part around the character, with tabs and line breaks as spaces.
    const long = `${"a".repeat(40)}\tb\u0007c\n${"d".repeat(40)}`;
    expect(() => body(paragraph(text(long)))).toThrow(special(`…${"a".repeat(23)} b\uFFFDc ${"d".repeat(23)}…`));
    // Code examples keep their tabs and line breaks.
    const code = body({ type: "codeBlock", content: [text("if (x) {\r\n\treturn;\n}")] });
    expect(code.body.content?.[0].content?.[0].text).toBe("if (x) {\r\n\treturn;\n}");
  });

  it("checks marks and links", () => {
    const formatting = "The article contains unsupported text formatting.";
    expect(() => body(paragraph(text("a", [{ type: "superscript" }])))).toThrow(formatting);
    expect(() => body({ type: "paragraph", marks: [{ type: "bold" }] })).toThrow(formatting);
    expect(() => body(paragraph(text("a", Array.from({ length: 7 }, () => ({ type: "bold" })))))).toThrow(formatting);

    const linkError = "Use links starting with https://, http://, mailto:, /, or #.";
    expect(() => body(paragraph(text("a", [{ type: "link", attrs: { href: "javascript:alert(1)" } }])))).toThrow(linkError);
    expect(() => body(paragraph(text("a", [{ type: "link" }])))).toThrow(linkError);

    // The error quotes the link to change, shortened and with control characters shown.
    const linked = (href: string) => () => body(paragraph(text("a"), text("call", [{ type: "link", attrs: { href } }])));
    expect(linked("tel:+12039327000")).toThrow(`${linkError} Change the link to “tel:+12039327000”.`);
    expect(linked(`ftp://files.example.edu/${"a".repeat(100)}`))
      .toThrow(`${linkError} Change the link to “ftp://files.example.edu/${"a".repeat(35)}…”.`);
    expect(linked("https://exa\u0007mple.com")).toThrow(`${linkError} Change the link to “https://exa\uFFFDmple.com”.`);
    expect(() => body(paragraph(text("a", [{ type: "link", attrs: { href: " " } }])))).toThrow(new Error(linkError));

    const link = body(paragraph(text("a", [{ type: "link", attrs: { href: " https://example.com ", target: "_blank", rel: "opener" } }])));
    expect(link.body.content?.[0].content?.[0].marks).toEqual([{ type: "link", attrs: { href: "https://example.com" } }]);

    // A line break's marks are checked but not kept, so a link across one doesn't make it a link.
    const portal = [{ type: "link", attrs: { href: "https://example.com" } }];
    const broken = body(paragraph(text("a", portal), { type: "hardBreak", marks: [...portal, { type: "bold" }] }, text("b", portal)));
    expect(broken.body.content?.[0].content?.[1]).toEqual({ type: "hardBreak" });
    expect(() => body(paragraph(text("a"), { type: "hardBreak", marks: [{ type: "link", attrs: { href: "javascript:x" } }] }))).toThrow(linkError);
  });

  it("checks headings, numbered lists and code blocks", () => {
    expect(() => body({ type: "heading", attrs: { level: 1 }, content: [text("a")] })).toThrow("Use level 2 or 3 for article headings.");
    expect(() => body({ type: "heading", content: [text("a")] })).toThrow("Use level 2 or 3 for article headings.");
    expect(body({ type: "heading", attrs: { level: 3, id: "x" }, content: [text("a")] }).body.content?.[0].attrs).toEqual({ level: 3 });

    const list = (start: unknown) => ({ type: "orderedList", attrs: { start }, content: [{ type: "listItem", content: [paragraph(text("a"))] }] });
    for (const start of [0, 10_001, 1.5, "2"]) {
      expect(() => body(list(start)), String(start)).toThrow("Start numbered lists at a number between 1 and 10,000.");
    }
    expect(body(list(3)).body.content?.[0].attrs).toEqual({ start: 3 });
    expect(body(list(null)).body.content?.[0].attrs).toBeUndefined();

    const code = (language: unknown) => body({ type: "codeBlock", attrs: { language }, content: [text("x")] }).body.content?.[0].attrs;
    expect(code("c++")).toEqual({ language: "c++" });
    expect(code("bad language")).toBeUndefined();
    expect(code("a".repeat(41))).toBeUndefined();
  });

  it("checks lists and quotes", () => {
    expect(() => body({ type: "bulletList", content: [] })).toThrow("The article body contains an empty list or quote.");
    expect(() => body({ type: "blockquote" })).toThrow("The article body contains an empty list or quote.");
    expect(() => body({ type: "bulletList", content: [{ type: "listItem", content: [{ type: "horizontalRule" }] }] }))
      .toThrow("The article body contains an invalid list item.");
    expect(() => body({ type: "bulletList", content: [{ type: "listItem" }] })).toThrow("The article body contains an invalid list item.");
  });

  it("checks images", () => {
    const image = (attrs: Record<string, unknown>) => body({ type: "image", attrs });
    expect(() => image({ src: "http://example.com/a.png" })).toThrow("Use an HTTPS image URL or an uploaded image.");
    expect(() => image({ src: "/admin" })).toThrow("Use an HTTPS image URL or an uploaded image.");
    expect(() => image({})).toThrow("Use an HTTPS image URL or an uploaded image.");
    expect(() => image({ src: "https://example.com/a.png", alt: "a".repeat(251) })).toThrow("Use up to 250 characters for image descriptions.");
    expect(() => image({ src: "https://example.com/a.png", alt: 5 })).toThrow("Use up to 250 characters for image descriptions.");
    expect(() => image({ src: "https://example.com/a.png", alt: "VPN\tsettings" }))
      .toThrow("Remove tabs and other special characters from the alt text of image 1.");
    expect(image({ src: " https://example.com/a.png ", alt: " Router ", title: "x" }).body.content?.[0].attrs)
      .toEqual({ src: "https://example.com/a.png", alt: "Router" });
  });

  it("requires alt text on every image and says which image lacks it", () => {
    const image = (alt: unknown) => ({ type: "image", attrs: { src: "https://example.com/a.png", alt } });
    for (const alt of [undefined, null, "", "   "]) {
      expect(() => body(image(alt)), String(alt)).toThrow("Enter alt text that describes image 1.");
    }
    expect(() => body(image("Router"), paragraph(text("a")), { type: "bulletList", content: [{
      type: "listItem", content: [paragraph(text("b")), image("")],
    }] })).toThrow("Enter alt text that describes image 2.");
  });

  describe("full addresses on this site", () => {
    const id = "0b5f2a7c-1d2e-4f30-9a8b-112233445566";
    const image = (src: string) => ({ type: "image", attrs: { src, alt: "Screenshot" } });
    afterEach(() => vi.unstubAllEnvs());

    it("stores an uploaded image's full address as its path, which cleanup and export look for", () => {
      const result = parseArticleBody(doc(image(`https://kb.newhaven.edu/api/article-images/${id}`)), "https://kb.newhaven.edu");
      expect(result.body.content?.[0].attrs).toEqual({ src: `/api/article-images/${id}`, alt: "Screenshot" });
    });

    it("refuses images that point at other addresses on this site", () => {
      expect(() => parseArticleBody(doc(
        image("https://example.com/a.png"),
        image("https://kb.newhaven.edu/api/admin/content-transfer?scope=all"),
      ), "https://kb.newhaven.edu")).toThrow(
        "Image 2 points at “https://kb.newhaven.edu/api/admin/content-transfer?scope=all” on this site. Upload the image instead.",
      );
    });

    it("reads this site's origin from ADMIN_ORIGIN", () => {
      vi.stubEnv("ADMIN_ORIGIN", " https://kb.newhaven.edu ");
      expect(body(image(`https://kb.newhaven.edu/api/article-images/${id}`)).body.content?.[0].attrs?.src)
        .toBe(`/api/article-images/${id}`);
      expect(() => body(image("https://kb.newhaven.edu/admin"))).toThrow("on this site. Upload the image instead.");
      expect(validateArticle(form({ ...newArticle, body: doc(image("https://kb.newhaven.edu/admin")) })))
        .toEqual({ fieldErrors: { body: "Image 1 points at “https://kb.newhaven.edu/admin” on this site. Upload the image instead." } });

      // Without a usable ADMIN_ORIGIN no address counts as this site's, and the usual rules apply.
      for (const origin of ["", "not a url", "ftp://kb.newhaven.edu"]) {
        vi.stubEnv("ADMIN_ORIGIN", origin);
        expect(body(image("https://kb.newhaven.edu/admin")).body.content?.[0].attrs?.src).toBe("https://kb.newhaven.edu/admin");
      }
    });
  });

  it("checks tabs and accordions", () => {
    const tab = (label: unknown, content: Node[] = [paragraph(text("a"))]) => ({ type: "articleTab", attrs: { label }, content });
    const tabs = (...content: unknown[]) => ({ type: "articleTabs", content });
    expect(() => body(tabs(tab("One")))).toThrow("Use between two and eight tabs in each tab group.");
    expect(() => body(tabs(...Array.from({ length: 9 }, (_, index) => tab(`Tab ${index}`))))).toThrow("Use between two and eight tabs in each tab group.");
    expect(() => body(tabs(tab("One"), tab(" ")))).toThrow("Enter a tab label between 1 and 80 characters.");
    expect(() => body(tabs(tab("One"), tab("a".repeat(81))))).toThrow("Enter a tab label between 1 and 80 characters.");
    expect(() => body(tabs(tab("One"), tab("Two\tthree")))).toThrow("Remove tabs and other special characters from the tab labels.");
    expect(() => body(tabs(tab("One"), tab("Two", [])))).toThrow("Include a paragraph or another block in each tab.");
    expect(body(tabs(tab(" One "), tab("Two"))).body.content?.[0].content?.[0].attrs).toEqual({ label: "One" });

    const section = (title: unknown) => ({ type: "articleAccordionItem", attrs: { title }, content: [paragraph(text("a"))] });
    expect(() => body({ type: "articleAccordion", content: [] })).toThrow("Use between one and eight sections in each accordion.");
    expect(() => body({ type: "articleAccordion" })).toThrow("Use between one and eight sections in each accordion.");
    expect(() => body({ type: "articleAccordion", content: Array.from({ length: 9 }, () => section("S")) }))
      .toThrow("Use between one and eight sections in each accordion.");
    expect(() => body({ type: "articleAccordion", content: [section("")] })).toThrow("Enter an accordion section title between 1 and 80 characters.");
    expect(() => body({ type: "articleAccordion", content: [section("A\u0007")] }))
      .toThrow("Remove tabs and other special characters from the accordion section titles.");
    expect(() => body({ type: "articleAccordion", content: [{ type: "articleAccordionItem", attrs: { title: "S" } }] }))
      .toThrow("Include a paragraph or another block in each accordion section.");
  });

  it("allows as many tabs and sections as the editor does", () => {
    // The messages spell these numbers out.
    expect([articleTabsMin, articleAccordionSectionsMin, articlePanelsMax]).toEqual([2, 1, 8]);
    const schema = getSchema([StarterKit, ArticleTabs, ArticleTab, ArticleAccordion, ArticleAccordionItem]);
    const groups = [
      ["articleTabs", "articleTab", "label"],
      ["articleAccordion", "articleAccordionItem", "title"],
    ] as const;
    for (const [group, panel, attr] of groups) {
      for (let count = 0; count <= articlePanelsMax + 1; count += 1) {
        const node = {
          type: group,
          content: Array.from({ length: count }, (_, index) => ({ type: panel, attrs: { [attr]: `P${index}` }, content: [paragraph(text("a"))] })),
        };
        let editorAccepts = true;
        try {
          schema.nodeFromJSON({ type: "doc", content: [node] }).check();
        } catch {
          editorAccepts = false;
        }
        let serverAccepts = true;
        try {
          body(node);
        } catch {
          serverAccepts = false;
        }
        expect(serverAccepts, `${group} with ${count}`).toBe(editorAccepts);
      }
    }
  });

  it("checks alerts", () => {
    const alert = (attrs: Record<string, unknown>, content: Node[] = [paragraph(text("a"))]) => body({ type: "articleAlert", attrs, content });
    expect(alert({}).body.content?.[0].attrs).toEqual({ status: "accent", title: "" });
    expect(alert({ status: "warning", title: " Heads up " }).body.content?.[0].attrs).toEqual({ status: "warning", title: "Heads up" });
    expect(() => alert({ status: "purple" })).toThrow("Choose a supported alert status.");
    expect(() => alert({ status: "toString" })).toThrow("Choose a supported alert status.");
    expect(() => alert({ title: "a".repeat(81) })).toThrow("Use up to 80 characters for the alert title.");
    expect(() => alert({ title: 5 })).toThrow("Use up to 80 characters for the alert title.");
    expect(() => alert({ title: "Heads\tup" })).toThrow("Remove tabs and other special characters from the alert titles.");
    expect(() => alert({}, [])).toThrow("Include a paragraph or another block in each alert.");
  });

  describe("tables", () => {
    const cell = (value: string | Node[], type = "tableCell", attrs?: Record<string, unknown>) => ({
      type,
      ...(attrs && { attrs }),
      content: typeof value === "string" ? [paragraph(text(value))] : value,
    });
    const header = (value: string, attrs?: Record<string, unknown>) => cell(value, "tableHeader", attrs);
    const row = (...content: unknown[]) => ({ type: "tableRow", content });
    const table = (...content: unknown[]) => ({ type: "table", content });
    const editorAttrs = { colspan: 1, rowspan: 1, colwidth: null, align: "center" };

    it("accepts a table with a header row and drops widths and alignment", () => {
      const result = body(table(
        row(header("Platform", editorAttrs), header("App")),
        row(cell("Windows", "tableCell", editorAttrs), cell([paragraph(text("GlobalProtect")), paragraph()])),
        row(cell([]), cell("Built in")),
      ));
      expect(result.body.content?.[0]).toEqual(table(
        row(header("Platform"), header("App")),
        row(cell("Windows"), cell([paragraph(text("GlobalProtect")), paragraph()])),
        // An empty cell gets the paragraph the editor expects.
        row(cell([paragraph()]), cell("Built in")),
      ));
      // Empty paragraphs leave blank lines, as they do elsewhere in the body.
      expect(result.bodyText).toBe("Platform\nApp\nWindows\nGlobalProtect\n\n\nBuilt in");
    });

    it("rejects merged cells", () => {
      expect(() => body(table(row(header("A", { colspan: 2 })), row(cell("B")))))
        .toThrow("Table 1 has merged cells. Split them so each cell spans one row and one column.");
      expect(() => body(
        table(row(header("A")), row(cell("B"))),
        table(row(header("A"), header("B")), row(cell("C", "tableCell", { rowspan: 2 }), cell("D")), row(cell("E"))),
      )).toThrow("Table 2 has merged cells.");
      expect(() => body(table(row(header("A", { colspan: "1" })), row(cell("B"))))).toThrow("Table 1 has merged cells.");
    });

    it("rejects malformed tables", () => {
      expect(() => body(table())).toThrow("Table 1 has no rows. Add rows to it or delete it.");
      expect(() => body({ type: "table" })).toThrow("Table 1 has no rows.");
      expect(() => body(table(row(header("A")), row()))).toThrow("Table 1 has an empty row.");
      expect(() => body(table(row(header("A"), header("B")), row(cell("C")))))
        .toThrow("Give every row in table 1 the same number of cells.");
      expect(() => body(table(row(cell("A")), row(cell("B")))))
        .toThrow("Make the first row of table 1 a header row: select a cell in it and choose Table options, then Toggle header row.");
      expect(() => body(table(row(header("A"), header(" ")), row(cell("B"), cell("C")))))
        .toThrow("Enter a column heading in every header cell of table 1.");
      expect(() => body(table(row(header("A")), row(header("B")))))
        .toThrow("Use header cells only in the first row of table 1.");
      expect(() => body(table(row(header("A"))))).toThrow("Add a row below the header row of table 1.");
      const wide = Array.from({ length: 13 }, (_, index) => header(`Column ${index}`));
      expect(() => body(table(row(...wide), row(...wide.map(() => cell("x")))))).toThrow("Use up to 12 columns in table 1.");
    });

    it("only allows paragraphs in cells and tables where blocks go", () => {
      const image = { type: "image", attrs: { src: "https://example.com/a.png", alt: "Diagram" } };
      const valid = table(row(header("A")), row(cell("B")));
      for (const content of [
        table(row(header("A")), row(cell([image]))),
        table(row(header("A")), row(cell([valid]))),
        table(row(header("A")), row(cell([{ type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("x"))] }] }]))),
        table(row(header("A")), row(paragraph(text("B")))),
        table(paragraph(text("A"))),
        { type: "paragraph", content: [valid] },
      ]) {
        expect(() => body(content)).toThrow("The article body contains an unsupported element.");
      }
      expect(body({ type: "articleAlert", attrs: {}, content: [valid] }).body.content?.[0].content).toEqual([valid]);
      expect(body({ type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("x")), valid] }] }).bodyText).toBe("x\nA\nB");
    });
  });

  it("extracts searchable text", () => {
    const result = body(
      { type: "heading", attrs: { level: 2 }, content: [text("Intro")] },
      paragraph(text("Line "), text("one", [{ type: "bold" }]), { type: "hardBreak" }, text("Line two")),
      { type: "image", attrs: { src: "https://example.com/a.png", alt: "Diagram" } },
      { type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("Item"))] }] },
      {
        type: "articleTabs",
        content: [
          { type: "articleTab", attrs: { label: "Windows" }, content: [paragraph(text("Win steps"))] },
          { type: "articleTab", attrs: { label: "Mac" }, content: [paragraph(text("Mac steps"))] },
        ],
      },
      { type: "articleAccordion", content: [{ type: "articleAccordionItem", attrs: { title: "FAQ" }, content: [paragraph(text("Answer"))] }] },
      { type: "articleAlert", attrs: { title: "Heads up" }, content: [paragraph(text("Be careful"))] },
      { type: "horizontalRule" },
    );
    expect(result.bodyText).toBe([
      "Intro", "Line one", "Line two", "Diagram", "Item",
      "Windows", "Win steps", "Mac", "Mac steps", "FAQ", "Answer", "Heads up", "Be careful",
    ].join("\n"));
  });
});

describe("review requests", () => {
  const note = (value: string) => validateReviewNote(form({ note: value }));

  it("reads the submit-review intent", () => {
    const result = validateArticle(form({ ...newArticle, intent: "submit-review" }));
    expect("data" in result && result.data.intent).toBe("submit-review");
  });

  it("takes a trimmed note of up to 500 characters, with line breaks but no other control characters", () => {
    expect(note("  Add a screenshot.\r\nThen resubmit.  ")).toEqual({ data: "Add a screenshot.\nThen resubmit." });
    expect(note("x".repeat(500))).toEqual({ data: "x".repeat(500) });
    expect(note("x".repeat(501))).toEqual({ fieldErrors: { note: "Use 500 characters or fewer for the note." } });
    expect(note(" \n ")).toEqual({ fieldErrors: { note: "Enter a note saying what to change." } });
    expect(note("Bad\u0007bell")).toEqual({ fieldErrors: { note: "Remove the special characters from the note." } });
    expect(note("Next\u0085line")).toEqual({ fieldErrors: { note: "Remove the special characters from the note." } });
    expect(validateReviewNote(form({ note: ["a", "b"] }))).toEqual({ fieldErrors: { note: "Enter a note saying what to change." } });
  });

  it("checks the request token's form", () => {
    expect(validateReviewRequestToken(form({ requestToken: version }))).toBe(version);
    expect(validateReviewRequestToken(form({ requestToken: "yesterday" }))).toBeNull();
    expect(validateReviewRequestToken(form({}))).toBeNull();
  });
});

describe("isUuid", () => {
  it("accepts a UUID in the 8-4-4-4-12 form, in either case", () => {
    expect(isUuid("0b5f2a7c-1d2e-4f30-9a8b-112233445566")).toBe(true);
    expect(isUuid("0B5F2A7C-1D2E-4F30-9A8B-112233445566")).toBe(true);
  });

  it("refuses anything else", () => {
    for (const value of [
      "",
      "not-a-guid",
      "0b5f2a7c1d2e4f309a8b112233445566",
      "{0b5f2a7c-1d2e-4f30-9a8b-112233445566}",
      " 0b5f2a7c-1d2e-4f30-9a8b-112233445566",
      "0b5f2a7c-1d2e-4f30-9a8b-11223344556",
      "0b5f2a7c-1d2e-4f30-9a8b-1122334455667",
      "0b5f2a7g-1d2e-4f30-9a8b-112233445566",
      "0b5f2a7c-1d2e-4f30-9a8b-112233445566\n",
    ]) {
      expect(isUuid(value), JSON.stringify(value)).toBe(false);
    }
  });
});
