// The new-article templates: fixed bodies that must pass the same validation as a save, use only
// the editor's existing nodes, and hold generic placeholder text rather than University facts.
import type { JSONContent } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { articleTemplate, articleTemplates } from "@/lib/admin/article-templates";
import { parseArticleBody } from "@/lib/admin/validation";

function nodes(node: JSONContent): JSONContent[] {
  return [node, ...(node.content ?? []).flatMap(nodes)];
}

function headings(body: JSONContent) {
  return nodes(body).filter(({ type }) => type === "heading").map((heading) => heading.content?.map(({ text }) => text).join(""));
}

const allowedNodes = new Set([
  "doc", "paragraph", "text", "heading", "bulletList", "orderedList", "listItem",
  "articleAlert", "articleAccordion", "articleAccordionItem",
]);

describe("article templates", () => {
  it("offers Blank, How-to, Troubleshooting, Known issue and FAQ, in that order", () => {
    expect(articleTemplates.map(({ id, label }) => [id, label])).toEqual([
      ["blank", "Blank"],
      ["how-to", "How-to"],
      ["troubleshooting", "Troubleshooting"],
      ["known-issue", "Known issue"],
      ["faq", "FAQ"],
    ]);
  });

  it.each(articleTemplates.map((template) => [template.label, template] as const))(
    "%s passes the body validation a save uses, unchanged",
    (_label, template) => {
      const parsed = parseArticleBody(JSON.stringify(template.body), "https://kb.example.test");
      expect(parsed.body).toEqual(template.body);
    },
  );

  it.each(articleTemplates.map((template) => [template.label, template] as const))(
    "%s uses only text, headings, lists, alerts and accordions, with no links or images",
    (_label, template) => {
      const all = nodes(template.body);
      expect(all.filter(({ type }) => !allowedNodes.has(type ?? ""))).toEqual([]);
      expect(all.filter(({ marks }) => marks?.length)).toEqual([]);
    },
  );

  it("holds generic placeholder text: no names, addresses, numbers or links", () => {
    for (const template of articleTemplates) {
      const { bodyText } = parseArticleBody(JSON.stringify(template.body), null);
      expect(bodyText).not.toMatch(/new\s*haven|universit|@|https?:|www\.|\d/i);
    }
  });

  it("gives each structured template its sections", () => {
    expect(articleTemplate("blank").body).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    expect(headings(articleTemplate("how-to").body)).toEqual(["Before you start", "Steps", "If it didn’t work"]);
    expect(headings(articleTemplate("troubleshooting").body)).toEqual(["Symptoms", "Cause", "Fix", "Still stuck"]);
    expect(headings(articleTemplate("known-issue").body)).toEqual(["Who is affected", "Workaround", "Status"]);
    expect(nodes(articleTemplate("known-issue").body)[1]).toMatchObject({ type: "articleAlert", attrs: { status: "warning" } });
    const faq = nodes(articleTemplate("faq").body).filter(({ type }) => type === "articleAccordionItem");
    expect(faq.map(({ attrs }) => attrs?.title)).toEqual(["Question one?", "Question two?", "Question three?"]);
    expect(nodes(articleTemplate("how-to").body).some(({ type }) => type === "orderedList")).toBe(true);
  });
});
