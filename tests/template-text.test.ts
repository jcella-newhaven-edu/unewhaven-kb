// The check that refuses publishing, or submitting for review, while a new-article template's
// placeholder text is left in the body. The server actions that use it are tested in
// tests-db/template-text.test.ts.
import type { JSONContent } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { articleTemplate, articleTemplatePlaceholders, articleTemplates } from "@/lib/admin/article-templates";
import { findTemplateText, templateTextFailure, templateTextMessage } from "@/lib/admin/template-text";

const text = (value: string): JSONContent => ({ type: "text", text: value });
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const heading = (value: string): JSONContent => ({ type: "heading", attrs: { level: 2 }, content: [text(value)] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });
const steps = (...items: string[]): JSONContent => ({
  type: "orderedList", content: items.map((item) => ({ type: "listItem", content: [paragraph(text(item))] })),
});

describe("template placeholders", () => {
  it("are read from the templates: every paragraph's text and accordion section title, but no headings", () => {
    expect([...articleTemplatePlaceholders]).toEqual(expect.arrayContaining([
      "Describe what this guide helps with.", "Step one.", "Step two.", "Step three.",
      "Summarize the issue in one sentence.", "Question one?", "Answer.",
    ]));
    for (const kept of ["Steps", "Before you start", "Known issue", "Symptoms"]) {
      expect(articleTemplatePlaceholders.has(kept)).toBe(false);
    }
    expect(articleTemplatePlaceholders.has("")).toBe(false);
  });

  it.each(articleTemplates.filter(({ id }) => id !== "blank").map((template) => [template.label, template] as const))(
    "finds every placeholder in an untouched %s template",
    (_label, template) => {
      const found = findTemplateText(template.body).map(({ text }) => text);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((value) => articleTemplatePlaceholders.has(value))).toBe(true);
    },
  );

  it("finds nothing in a blank body, an empty one, or one whose text was all replaced", () => {
    expect(findTemplateText(articleTemplate("blank").body)).toEqual([]);
    expect(findTemplateText(null)).toEqual([]);
    expect(findTemplateText(doc())).toEqual([]);
    expect(findTemplateText(doc(heading("Steps"), steps("Open GlobalProtect.", "Sign in.")))).toEqual([]);
  });

  it("matches a paragraph's whole text, not the same words inside real prose", () => {
    expect(findTemplateText(doc(
      paragraph(text("Step one. Open the VPN app.")),
      paragraph(text("The answer. is below")),
      paragraph(text("Answer")),
      heading("Answer."),
      { type: "codeBlock", content: [text("Step one.")] },
    ))).toEqual([]);
  });

  it("matches a placeholder that was only formatted, or has spaces around it", () => {
    expect(findTemplateText(doc(
      paragraph({ type: "text", text: "Step ", marks: [{ type: "bold" }] }, text("one.")),
      paragraph(text("  Answer.  ")),
    )).map(({ text }) => text)).toEqual(["Step one.", "Answer."]);
  });

  it("says where each one is", () => {
    expect(findTemplateText(doc(
      paragraph(text("Describe what this guide helps with.")),
      heading("Steps"),
      steps("Step one.", "Open GlobalProtect."),
      {
        type: "articleAlert",
        attrs: { status: "warning", title: "Known issue" },
        content: [paragraph(text("Summarize the issue in one sentence."))],
      },
      { type: "articleAlert", attrs: { status: "info", title: "" }, content: [paragraph(text("Answer."))] },
      {
        type: "articleTabs",
        content: [
          { type: "articleTab", attrs: { label: "Windows" }, content: [heading("Install"), paragraph(text("Step two."))] },
          { type: "articleTab", attrs: { label: "Mac" }, content: [paragraph(text("Done."))] },
        ],
      },
      {
        type: "articleAccordion",
        content: [{ type: "articleAccordionItem", attrs: { title: "Question one?" }, content: [paragraph(text("Answer."))] }],
      },
      paragraph(text("Step three.")),
    ))).toEqual([
      { text: "Describe what this guide helps with.", where: "at the top of the article" },
      { text: "Step one.", where: "under “Steps”" },
      { text: "Summarize the issue in one sentence.", where: "in the “Known issue” alert" },
      { text: "Answer.", where: "in an alert" },
      { text: "Step two.", where: "under “Install”" },
      { text: "Question one?", where: "as an accordion section title" },
      { text: "Answer.", where: "in the “Question one?” accordion section" },
      // A heading inside a container doesn't name the place for blocks after the container.
      { text: "Step three.", where: "under “Steps”" },
    ]);
  });

  it("names the text and places in its message, the same place's text together", () => {
    expect(templateTextFailure(articleTemplate("how-to").body, "publish")).toBe(
      "Replace the template text before publishing: “Describe what this guide helps with.” at the top of the article; "
      + "“List what someone needs before they begin.” under “Before you start”; "
      + "“Step one.”, “Step two.”, and “Step three.” under “Steps”; "
      + "and “Describe what to check or try next.” under “If it didn’t work”.",
    );
    expect(templateTextFailure(doc(heading("Steps"), steps("Step one.")), "submit"))
      .toBe("Replace the template text before submitting for review: “Step one.” under “Steps”.");
    expect(templateTextFailure(doc(paragraph(text("Done."))), "publish")).toBeNull();
  });

  it("names up to four places, then counts the rest", () => {
    expect(templateTextFailure(articleTemplate("faq").body, "publish")).toBe(
      "Replace the template text before publishing: “Describe what these questions cover.” at the top of the article; "
      + "“Question one?” as an accordion section title; “Answer.” in the “Question one?” accordion section; "
      + "“Question two?” as an accordion section title; and 3 more further down.",
    );
    expect(templateTextMessage([{ text: "Answer.", where: "in an alert" }], "publish"))
      .toBe("Replace the template text before publishing: “Answer.” in an alert.");
  });

  it("shortens a long heading in the message", () => {
    const long = "A".repeat(80);
    const [match] = findTemplateText(doc(heading(long), paragraph(text("Answer."))));
    expect(match.where).toBe(`under “${"A".repeat(59)}…”`);
  });
});
