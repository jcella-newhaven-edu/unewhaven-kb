import type { JSONContent } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { prepareArticleBody } from "@/components/ArticleBody";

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
