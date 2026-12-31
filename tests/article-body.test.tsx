import type { JSONContent } from "@tiptap/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ArticleBody, { prepareArticleBody } from "@/components/ArticleBody";

const paragraph = (text: string): JSONContent => ({ type: "paragraph", content: [{ type: "text", text }] });

describe("prepareArticleBody", () => {
  it("keeps the content and lists the section headings", () => {
    const body = {
      type: "doc",
      content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Before you start" }] }, paragraph("Install it.")],
    };

    const { content, headings } = prepareArticleBody(body);
    expect(headings).toEqual([{ id: "section-before-you-start", title: "Before you start", level: 2 }]);
    expect(content.content?.[1]).toMatchObject(paragraph("Install it."));
  });

  it.each([
    ["an empty document", { type: "doc", content: [] }],
    ["blank paragraphs and an empty heading", { type: "doc", content: [{ type: "paragraph" }, paragraph("  "), { type: "heading", attrs: { level: 2 } }] }],
    ["an unknown node", { type: "doc", content: [{ type: "unknown", content: [{ type: "text", text: "Hidden" }] }] }],
    ["something that isn't a document", {}],
  ])("returns nothing to show for %s", (_name, body) => {
    expect(prepareArticleBody(body)).toEqual({ content: { type: "doc", content: [] }, headings: [] });
  });
});

describe("ArticleBody links", () => {
  function linked(href: string) {
    const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Open it", marks: [{ type: "link", attrs: { href } }] }] }] };
    const page = document.createElement("div");
    page.innerHTML = renderToStaticMarkup(<ArticleBody body={body} />);
    return page.querySelector("a")?.getAttribute("href") ?? null;
  }

  it.each(["/articles/vpn", "https://a.example/", "mailto:help@example.edu", "#section-steps", " /articles/vpn "])(
    "links %j, as saves and imports allow",
    (href) => {
      expect(linked(href)).toBe(href.trim());
    },
  );

  it.each(["/\t/evil.example", "/\n/evil.example", "//evil.example", "/\\evil.example", " javascript:alert(1)", "https://user:pw@a.example/", "https://"])(
    "renders %j as plain text, as saves and imports refuse it",
    (href) => {
      expect(linked(href)).toBeNull();
    },
  );
});
