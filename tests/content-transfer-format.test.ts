import { describe, expect, it } from "vitest";
import { paragraphsFromText, parseContentTransfer } from "@/lib/admin/content-transfer-format";
import { transferMaxBytes } from "@/lib/admin/content-transfer-types";

const imageId = "0b5f2a7c-1d2e-4f30-9a8b-112233445566";
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from([0, 0, 0, 13])]);

const topic = { slug: "accounts", title: "Accounts" };
const article = { slug: "reset-password", title: "Reset password", topicSlug: "accounts", bodyText: "First line\n\n  Second line  " };

function transfer(fields: Record<string, unknown> = {}) {
  return JSON.stringify({ format: "unewhaven-kb", version: 1, topics: [topic], articles: [article], ...fields });
}

function issues(raw: string) {
  const result = parseContentTransfer(raw);
  return "issues" in result ? result.issues : [];
}

function topicIssue(fields: Record<string, unknown>) {
  return issues(transfer({ topics: [{ ...topic, ...fields }], articles: [] }));
}

function articleIssue(fields: Record<string, unknown>) {
  return issues(transfer({ articles: [{ ...article, ...fields }] }));
}

describe("parseContentTransfer", () => {
  it("reads a minimal file and fills in defaults", () => {
    expect(parseContentTransfer(transfer())).toEqual({
      data: {
        topics: [{ slug: "accounts", title: "Accounts", description: "", sortOrder: 0, parentSlug: null, icon: "book-open" }],
        articles: [{
          slug: "reset-password",
          title: "Reset password",
          summary: "",
          topicSlug: "accounts",
          additionalTopicSlugs: [],
          published: false,
          body: {
            type: "doc",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "First line" }] },
              { type: "paragraph", content: [{ type: "text", text: "Second line" }] },
            ],
          },
          bodyText: "First line\nSecond line",
          // Files from before keywords were exported have none.
          keywords: [],
          // Nor related guides, from before those were exported.
          relatedSlugs: [],
          // And they're for everyone, from before audiences were exported.
          audience: "everyone",
        }],
        images: [],
        // Files from before redirects were exported have none.
        redirects: [],
        // Nor synonym or getting started groups, which only exports of all content have.
        synonymGroups: [],
        gettingStartedGroups: [],
      },
    });
  });

  it("reads the same content back after an export", () => {
    const first = parseContentTransfer(transfer({
      topics: [
        { ...topic, description: " Sign-in help ", sortOrder: -3, icon: "key" },
        { slug: "mfa", title: "MFA", parentSlug: "accounts" },
      ],
      articles: [{
        slug: "Legacy_Slug",
        title: " Set up MFA ",
        summary: "Authenticator app steps.",
        topicSlug: "mfa",
        additionalTopicSlugs: ["accounts"],
        published: true,
        body: {
          type: "doc",
          content: [
            { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Steps" }] },
            { type: "paragraph", content: [{ type: "text", text: "Help", marks: [{ type: "link", attrs: { href: "mailto:help@newhaven.edu" } }] }] },
            { type: "image", attrs: { src: `/api/article-images/${imageId}`, alt: "QR code" } },
            {
              type: "table",
              content: [
                { type: "tableRow", content: ["Method", "Where"].map((heading) => ({ type: "tableHeader", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: "paragraph", content: [{ type: "text", text: heading }] }] })) },
                { type: "tableRow", content: ["Authenticator app", "Phone"].map((value) => ({ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: value }] }] })) },
              ],
            },
          ],
        },
        // Ignored when a body is supplied: the text is rebuilt from the body.
        bodyText: "stale",
        // Cleaned up as the editor does: spaces collapsed, repeats dropped ignoring case.
        keywords: [" Duo  Mobile ", "duo mobile", "2FA"],
      }],
      images: [{ id: imageId, contentType: "image/png", data: png.toString("base64") }],
      redirects: [{ oldSlug: "mfa-setup", articleSlug: "Legacy_Slug" }],
    }));
    if (!("data" in first)) throw new Error(first.issues.join("\n"));
    expect(first.data.articles[0]).toMatchObject({ title: "Set up MFA", published: true, bodyText: "Steps\nHelp\nQR code\nMethod\nWhere\nAuthenticator app\nPhone" });
    expect(first.data.articles[0].keywords).toEqual(["Duo Mobile", "2FA"]);
    // The table is kept, without the editor's span and width attributes.
    expect(first.data.articles[0].body.content?.[3].content?.[0].content?.[0]).toEqual({
      type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Method" }] }],
    });
    expect(first.data.topics[0]).toMatchObject({ description: "Sign-in help", sortOrder: -3, icon: "key" });
    expect(first.data.images[0].content.equals(png)).toBe(true);
    expect(first.data.redirects).toEqual([{ oldSlug: "mfa-setup", articleSlug: "Legacy_Slug" }]);

    const exported = {
      format: "unewhaven-kb",
      version: 1,
      topics: first.data.topics,
      articles: first.data.articles,
      images: first.data.images.map(({ content, ...image }) => ({ ...image, data: content.toString("base64") })),
      redirects: first.data.redirects,
    };
    expect(parseContentTransfer(JSON.stringify(exported))).toEqual(first);
  });

  it("rejects files over the size limit, counted in UTF-8 bytes", () => {
    const tooLarge = ["Choose a JSON file no larger than 32 MiB."];
    expect(issues(" ".repeat(transferMaxBytes + 1))).toEqual(tooLarge);
    // Fewer characters than the limit, but more bytes.
    expect(issues("é".repeat(transferMaxBytes / 2 + 1))).toEqual(tooLarge);
  });

  it("rejects files that are not this format", () => {
    expect(issues("{")).toEqual(["Choose a valid JSON file."]);
    expect(issues("")).toEqual(["Choose a valid JSON file."]);
    const wrongFormat = ["Use a unewhaven-kb version 1 content file."];
    expect(issues("[]")).toEqual(wrongFormat);
    expect(issues("null")).toEqual(wrongFormat);
    expect(issues(transfer({ format: "other" }))).toEqual(wrongFormat);
    expect(issues(transfer({ version: 2 }))).toEqual(wrongFormat);
    expect(issues(transfer({ version: "1" }))).toEqual(wrongFormat);
  });

  it("requires arrays and limits their length", () => {
    const arrays = [
      "Provide topics and articles arrays. If included, images, redirects, synonymGroups and gettingStartedGroups must also be arrays.",
    ];
    expect(issues(transfer({ topics: undefined }))).toEqual(arrays);
    expect(issues(transfer({ articles: {} }))).toEqual(arrays);
    expect(issues(transfer({ images: null }))).toEqual(arrays);
    expect(issues(transfer({ redirects: {} }))).toEqual(arrays);
    expect(issues(transfer({ synonymGroups: {} }))).toEqual(arrays);
    expect(issues(transfer({ gettingStartedGroups: "students" }))).toEqual(arrays);
    expect(issues(transfer({ images: [], redirects: [], synonymGroups: [], gettingStartedGroups: [] }))).toEqual([]);

    expect(issues(transfer({ articles: Array.from({ length: 10_001 }, () => 0) })))
      .toEqual(["Use at most 10,000 records in each array."]);
    expect(issues(transfer({ redirects: Array.from({ length: 10_001 }, () => 0) })))
      .toEqual(["Use at most 10,000 records in each array."]);
    expect(issues(transfer({ synonymGroups: Array.from({ length: 10_001 }, () => 0) })))
      .toEqual(["Use at most 10,000 records in each array."]);
  });

  it("numbers each issue and stops after 20", () => {
    expect(issues(transfer({ topics: [topic, 5, { ...topic, title: "" }], articles: ["x"] }))).toEqual([
      "Topic 2. Expected a topic object.",
      "Topic 3. Enter a single-line title between 1 and 160 characters.",
      "Article 1. Expected an article object.",
    ]);
    expect(issues(transfer({ topics: Array.from({ length: 30 }, () => null), articles: [null] }))).toHaveLength(20);
  });

  it("reports duplicates", () => {
    expect(issues(transfer({ topics: [topic, { ...topic, title: "Again" }] })))
      .toEqual(["Topic 2. “accounts” appears more than once."]);
    expect(issues(transfer({ articles: [article, article] })))
      .toEqual(["Article 2. “reset-password” appears more than once."]);
  });

  it("checks topics", () => {
    const slugError = "Topic 1. Use a valid URL slug without #, ?, or %. The slug “new” is reserved.";
    for (const slug of ["new", "a#b", "a?b", "a%20b", "a/b", "", 5]) {
      expect(topicIssue({ slug }), String(slug)).toEqual([slugError]);
    }
    expect(topicIssue({ title: "Two\nlines" })).toEqual(["Topic 1. Enter a single-line title between 1 and 160 characters."]);
    expect(topicIssue({ title: "a".repeat(161) })).toEqual(["Topic 1. Enter a single-line title between 1 and 160 characters."]);
    expect(topicIssue({ description: "a".repeat(501) })).toEqual(["Topic 1. Use 500 characters or fewer for the description."]);
    expect(topicIssue({ description: null })).toEqual(["Topic 1. Use 500 characters or fewer for the description."]);
    for (const sortOrder of [1.5, 2147483648, -2147483649, "1", null]) {
      expect(topicIssue({ sortOrder }), String(sortOrder))
        .toEqual(["Topic 1. Enter a whole-number sort order between -2,147,483,648 and 2,147,483,647."]);
    }
    expect(topicIssue({ sortOrder: 2147483647 })).toEqual([]);
    expect(topicIssue({ parentSlug: "new" })).toEqual(["Topic 1. Use a valid parent topic slug or null."]);
    expect(topicIssue({ parentSlug: "accounts" })).toEqual(["Topic 1. Choose a different slug for the parent topic."]);
    expect(topicIssue({ icon: "rocket" })).toEqual(["Topic 1. Choose an icon from the topic icon catalog."]);
    expect(topicIssue({ icon: "constructor" })).toEqual(["Topic 1. Choose an icon from the topic icon catalog."]);
  });

  it("checks articles", () => {
    expect(articleIssue({ slug: "new" })).toEqual(["Article 1. Use a valid URL slug without #, ?, or %. The slug “new” is reserved."]);
    expect(articleIssue({ title: 5 })).toEqual(["Article 1. Enter a title."]);
    expect(articleIssue({ summary: null })).toEqual(["Article 1. Enter a text summary."]);
    expect(articleIssue({ topicSlug: "a?b" })).toEqual(["Article 1. Enter a valid primary topic slug."]);
    expect(articleIssue({ additionalTopicSlugs: "accounts" })).toEqual(["Article 1. Use an array of up to 99 valid additional topic slugs."]);
    expect(articleIssue({ additionalTopicSlugs: ["new"] })).toEqual(["Article 1. Use an array of up to 99 valid additional topic slugs."]);
    expect(articleIssue({ published: "true" })).toEqual(["Article 1. Use true or false for published."]);
    expect(articleIssue({ bodyText: undefined })).toEqual(["Article 1. Provide a rich-text body or plain bodyText."]);
    expect(articleIssue({ bodyText: "a".repeat(200_001) })).toEqual(["Article 1. Provide a rich-text body or plain bodyText."]);
    expect(articleIssue({ body: [] })).toEqual(["Article 1. Provide a rich-text body or plain bodyText."]);
    const keywordsArray = ["Article 1. Use an array of up to 20 keyword strings for keywords."];
    expect(articleIssue({ keywords: "vpn" })).toEqual(keywordsArray);
    expect(articleIssue({ keywords: [5] })).toEqual(keywordsArray);
    expect(articleIssue({ keywords: Array.from({ length: 21 }, (_, index) => `k${index}`) })).toEqual(keywordsArray);
    expect(articleIssue({ keywords: ["a".repeat(41)] }))
      .toEqual([`Article 1. Keep each keyword to 40 characters or fewer. Shorten “${"a".repeat(41)}”.`]);
    expect(issues(transfer({ articles: [{ ...article, keywords: ["vpn", "remote access"] }] }))).toEqual([]);
  });

  it("checks the audience: one of the three values, for everyone when it's left out", () => {
    const audienceIssue = ['Article 1. Use "everyone", "students", "faculty_staff" for audience.'];
    for (const audience of ["", "Students", "faculty-staff", "staff", null, 1, ["students"]]) {
      expect(articleIssue({ audience }), String(audience)).toEqual(audienceIssue);
    }
    for (const audience of ["everyone", "students", "faculty_staff"]) {
      const parsed = parseContentTransfer(transfer({ articles: [{ ...article, audience }] }));
      if (!("data" in parsed)) throw new Error(parsed.issues.join("\n"));
      expect(parsed.data.articles[0].audience).toBe(audience);
    }
  });

  it("checks related guides: up to five different article slugs, in order, never the article itself", () => {
    const relatedIssue = ["Article 1. Use an array of up to 5 different article slugs, other than the article’s own, for relatedSlugs."];
    expect(articleIssue({ relatedSlugs: "vpn" })).toEqual(relatedIssue);
    expect(articleIssue({ relatedSlugs: [5] })).toEqual(relatedIssue);
    expect(articleIssue({ relatedSlugs: ["a", "b", "c", "d", "e", "f"] })).toEqual(relatedIssue);
    expect(articleIssue({ relatedSlugs: ["duo", "duo"] })).toEqual(relatedIssue);
    expect(articleIssue({ relatedSlugs: [article.slug] })).toEqual(relatedIssue);
    // Slugs import can't route, such as one with a "?", are refused like article slugs.
    expect(articleIssue({ relatedSlugs: ["a?b"] })).toEqual(relatedIssue);
    const parsed = parseContentTransfer(transfer({ articles: [{ ...article, relatedSlugs: ["wifi", "duo", "printing"] }] }));
    if (!("data" in parsed)) throw new Error(parsed.issues.join("\n"));
    // Targets needn't be in the file: import leaves out any that name no article.
    expect(parsed.data.articles[0].relatedSlugs).toEqual(["wifi", "duo", "printing"]);
  });

  it("reports the article validation messages", () => {
    expect(articleIssue({ title: " " })).toEqual(["Article 1. Enter a title between 1 and 160 characters."]);
    expect(articleIssue({ additionalTopicSlugs: ["accounts"] })).toEqual(["Article 1. Choose each topic only once."]);
    expect(articleIssue({
      title: "",
      summary: "a".repeat(501),
    })).toEqual(["Article 1. Enter a title between 1 and 160 characters. Use 500 characters or fewer for the summary."]);
    // The message goes on to name the link.
    expect(articleIssue({
      body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }] },
    })).toEqual([expect.stringMatching(/^Article 1\. Use links starting with https:\/\/, http:\/\/, mailto:, \/, or #\./)]);
    expect(articleIssue({ body: { type: "doc", content: [{ type: "image", attrs: { src: "http://example.com/a.png" } }] } }))
      .toEqual(["Article 1. Use an HTTPS image URL or an uploaded image."]);
  });

  it("checks images", () => {
    const image = (fields: Record<string, unknown>) =>
      issues(transfer({ images: [{ id: imageId, contentType: "image/png", data: png.toString("base64"), ...fields }] }));
    expect(image({})).toEqual([]);
    expect(image({ id: imageId.toUpperCase() })).toEqual(["Image 1. Use a lowercase UUID for the image ID."]);
    expect(image({ contentType: undefined })).toEqual(["Image 1. Specify an image content type."]);

    const size = "Image 1. Provide base64 image data up to 5 MiB when decoded.";
    expect(image({ data: "" })).toEqual([size]);
    expect(image({ data: "abc" })).toEqual([size]);
    expect(image({ data: "A".repeat(Math.ceil((5 * 1024 * 1024) / 3) * 4 + 4) })).toEqual([size]);

    const invalid = "Image 1. Provide valid base64 image data up to 5 MiB when decoded.";
    expect(image({ data: "!!!!" })).toEqual([invalid]);
    // Base64 that decodes but does not re-encode to the same text.
    expect(image({ data: "QR==" })).toEqual([invalid]);
    expect(image({ data: "-_-_" })).toEqual([invalid]);

    const mismatch = "Image 1. Use PNG, JPEG, GIF, or WebP data matching the declared content type.";
    expect(image({ contentType: "image/jpeg" })).toEqual([mismatch]);
    expect(image({ contentType: "image/svg+xml", data: Buffer.from("<svg/>").toString("base64") })).toEqual([mismatch]);
  });
});

describe("parseContentTransfer redirects", () => {
  const redirect = { oldSlug: "password-reset", articleSlug: "reset-password" };
  const redirectIssues = (...redirects: unknown[]) => issues(transfer({ redirects }));

  it("reads redirects to articles in the file", () => {
    const result = parseContentTransfer(transfer({ redirects: [redirect, { ...redirect, oldSlug: "Old_Reset" }] }));
    expect(result).toMatchObject({ data: { redirects: [redirect, { ...redirect, oldSlug: "Old_Reset" }] } });
  });

  it("checks each redirect", () => {
    expect(redirectIssues(null)).toEqual(["Redirect 1. Expected a redirect object."]);
    for (const oldSlug of ["new", "a#b", "a?b", "a%20b", "a/b", "", undefined]) {
      expect(redirectIssues({ ...redirect, oldSlug }), String(oldSlug))
        .toEqual(["Redirect 1. Old slug: Use a valid URL slug without #, ?, or %. The slug “new” is reserved."]);
    }
    expect(redirectIssues({ ...redirect, articleSlug: 5 })).toEqual(["Redirect 1. Enter a valid article slug."]);
    expect(redirectIssues({ oldSlug: "reset-password", articleSlug: "reset-password" }))
      .toEqual(["Redirect 1. Use an old slug that differs from the article slug."]);
    expect(redirectIssues(redirect, { ...redirect }))
      .toEqual(["Redirect 2. “password-reset” appears more than once."]);
  });

  it("needs each redirect's article in the file, and no article at its old slug", () => {
    expect(redirectIssues({ oldSlug: "password-reset", articleSlug: "elsewhere" }))
      .toEqual(["Redirect 1. Article “elsewhere” is not in this file."]);
    expect(issues(transfer({
      articles: [article, { ...article, slug: "password-reset" }],
      redirects: [redirect],
    }))).toEqual(["Redirect 1. “password-reset” is also an article slug in this file."]);
  });
});

describe("parseContentTransfer synonym groups", () => {
  const synonymIssue = (group: unknown) => issues(transfer({ synonymGroups: [group] }));

  it("reads groups as the Search synonyms form saves them: normalized, repeats dropped", () => {
    const result = parseContentTransfer(transfer({ synonymGroups: [{ terms: ["Wi‑Fi,", "wireless", "WIRELESS"] }, { terms: ["vpn", "remote access"] }] }));
    expect(result).toMatchObject({ data: { synonymGroups: [{ terms: ["wi-fi", "wireless"] }, { terms: ["vpn", "remote access"] }] } });
  });

  it("checks each group as the form does", () => {
    expect(synonymIssue(null)).toEqual(["Synonym group 1. Expected a synonym group object."]);
    expect(synonymIssue({ terms: "wifi, wireless" })).toEqual(["Synonym group 1. Use an array of 2 to 10 term strings for terms."]);
    expect(synonymIssue({ terms: ["wifi", 5] })).toEqual(["Synonym group 1. Use an array of 2 to 10 term strings for terms."]);
    expect(synonymIssue({ terms: Array.from({ length: 11 }, (_, n) => `term ${n}`) }))
      .toEqual(["Synonym group 1. Use an array of 2 to 10 term strings for terms."]);
    expect(synonymIssue({ terms: ["wifi", "WiFi"] })).toEqual(["Synonym group 1. Enter at least 2 different terms, separated by commas."]);
    expect(synonymIssue({ terms: ["wifi", "x".repeat(41)] })[0]).toContain("Keep each term to 40 characters or fewer.");
  });

  it("reports the same terms twice, in any order", () => {
    expect(issues(transfer({ synonymGroups: [{ terms: ["wifi", "wireless"] }, { terms: ["Wireless", "wifi"] }] })))
      .toEqual(["Synonym group 2. “wifi, wireless” appears more than once."]);
  });
});

describe("parseContentTransfer getting started groups", () => {
  const page = { slug: "faculty-and-staff", title: "Faculty and staff", intro: "Start here.", published: true, guideSlugs: ["reset-password"] };
  const groupIssue = (fields: Record<string, unknown>) => issues(transfer({ gettingStartedGroups: [{ ...page, ...fields }] }));

  it("reads pages and links, filling in defaults and tidying as the form does", () => {
    const result = parseContentTransfer(transfer({
      gettingStartedGroups: [
        { ...page, title: "  Faculty   and staff ", intro: "One.\r\n\r\nTwo.  " },
        { slug: "students", title: "Students", externalUrl: "https://Example.edu/new", published: true },
        { slug: "draft", title: "Draft" },
      ],
    }));
    expect(result).toMatchObject({
      data: {
        gettingStartedGroups: [
          { ...page, intro: "One.\n\nTwo." },
          { slug: "students", title: "Students", intro: "", externalUrl: "https://example.edu/new", published: true, guideSlugs: [] },
          { slug: "draft", title: "Draft", intro: "", externalUrl: null, published: false, guideSlugs: [] },
        ],
      },
    });
  });

  it("lets a published page list no guides, as an export of one whose guides are all in the trash does", () => {
    expect(parseContentTransfer(transfer({ gettingStartedGroups: [{ ...page, guideSlugs: [] }] })))
      .toMatchObject({ data: { gettingStartedGroups: [{ ...page, guideSlugs: [] }] } });
  });

  it("checks each group as the form does", () => {
    expect(groupIssue({ slug: "Faculty" })).toEqual(["Getting started group 1. Use up to 96 lowercase letters, numbers, or hyphen-separated words."]);
    expect(groupIssue({ slug: 5 })).toEqual(["Getting started group 1. Enter a URL slug."]);
    expect(groupIssue({ title: "" })).toEqual(["Getting started group 1. Enter a title of up to 120 characters."]);
    expect(groupIssue({ intro: "x".repeat(1001) })).toEqual(["Getting started group 1. Use 1,000 characters or fewer, as plain text."]);
    expect(groupIssue({ published: "yes" })).toEqual(["Getting started group 1. Use true or false for published."]);
    expect(groupIssue({ externalUrl: "http://example.edu", guideSlugs: [] }))
      .toEqual(["Getting started group 1. Enter a full address that starts with https://."]);
    expect(groupIssue({ externalUrl: "https://example.edu" }))
      .toEqual(["Getting started group 1. A link to another site lists no guides. Use an empty guideSlugs array, or null for externalUrl."]);
    const guides = "Getting started group 1. Use an array of up to 30 different article slugs for guideSlugs.";
    expect(groupIssue({ guideSlugs: "reset-password" })).toEqual([guides]);
    expect(groupIssue({ guideSlugs: ["a?b"] })).toEqual([guides]);
    expect(groupIssue({ guideSlugs: Array.from({ length: 31 }, (_, n) => `guide-${n}`) })).toEqual([guides]);
    expect(groupIssue({ guideSlugs: ["reset-password", "reset-password"] }))
      .toEqual(["Getting started group 1. Choose up to 30 different guides."]);
  });

  it("reports a slug used twice", () => {
    expect(issues(transfer({ gettingStartedGroups: [page, { ...page, title: "Again" }] })))
      .toEqual(["Getting started group 2. “faculty-and-staff” appears more than once."]);
  });
});

describe("paragraphsFromText", () => {
  it("makes one paragraph per non-empty line", () => {
    expect(paragraphsFromText(" One \r\n\r\nTwo\n")).toEqual({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "One" }] },
        { type: "paragraph", content: [{ type: "text", text: "Two" }] },
      ],
    });
  });

  it("keeps an empty paragraph for empty text", () => {
    expect(paragraphsFromText("\n  \n")).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });
});
