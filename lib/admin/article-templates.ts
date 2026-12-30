// The structures a new article can start from. Each is a fixed TipTap document that uses only the
// editor's existing nodes and passes the same body validation as a save (tests/article-templates.test.ts
// checks both). The text is generic placeholder wording for the author to replace: templates must
// never state University facts, such as names, addresses, hours or policies.
import type { JSONContent } from "@tiptap/core";

export type ArticleTemplateId = "blank" | "how-to" | "troubleshooting" | "known-issue" | "faq";

export type ArticleTemplate = {
  id: ArticleTemplateId;
  label: string;
  body: JSONContent;
};

function text(value: string): JSONContent {
  return { type: "text", text: value };
}

function paragraph(value: string): JSONContent {
  return { type: "paragraph", content: [text(value)] };
}

function heading(value: string): JSONContent {
  return { type: "heading", attrs: { level: 2 }, content: [text(value)] };
}

function list(type: "bulletList" | "orderedList", items: string[]): JSONContent {
  return { type, content: items.map((item) => ({ type: "listItem", content: [paragraph(item)] })) };
}

function steps() {
  return list("orderedList", ["Step one.", "Step two.", "Step three."]);
}

function doc(...content: JSONContent[]): JSONContent {
  return { type: "doc", content };
}

export const articleTemplates: readonly ArticleTemplate[] = [
  { id: "blank", label: "Blank", body: doc({ type: "paragraph" }) },
  {
    id: "how-to",
    label: "How-to",
    body: doc(
      paragraph("Describe what this guide helps with."),
      heading("Before you start"),
      list("bulletList", ["List what someone needs before they begin."]),
      heading("Steps"),
      steps(),
      heading("If it didn’t work"),
      paragraph("Describe what to check or try next."),
    ),
  },
  {
    id: "troubleshooting",
    label: "Troubleshooting",
    body: doc(
      paragraph("Describe the problem this guide solves."),
      heading("Symptoms"),
      list("bulletList", ["Describe what someone sees, such as an error message."]),
      heading("Cause"),
      paragraph("Explain why it happens."),
      heading("Fix"),
      steps(),
      heading("Still stuck"),
      paragraph("Describe what to try next and what to include when asking for help."),
    ),
  },
  {
    id: "known-issue",
    label: "Known issue",
    body: doc(
      {
        type: "articleAlert",
        attrs: { status: "warning", title: "Known issue" },
        content: [paragraph("Summarize the issue in one sentence.")],
      },
      heading("Who is affected"),
      paragraph("Describe who or what is affected."),
      heading("Workaround"),
      steps(),
      heading("Status"),
      paragraph("Describe the current status and when this guide will be updated."),
    ),
  },
  {
    id: "faq",
    label: "FAQ",
    body: doc(
      paragraph("Describe what these questions cover."),
      {
        type: "articleAccordion",
        content: ["Question one?", "Question two?", "Question three?"].map((question) => ({
          type: "articleAccordionItem",
          attrs: { title: question },
          content: [paragraph("Answer.")],
        })),
      },
    ),
  },
];

export function articleTemplate(id: ArticleTemplateId): ArticleTemplate {
  return articleTemplates.find((template) => template.id === id) ?? articleTemplates[0];
}

/** A paragraph's text as one string, with a line break for each hard break. */
export function paragraphText(paragraph: JSONContent): string {
  return (paragraph.content ?? []).map((node) => node.type === "hardBreak" ? "\n" : node.text ?? "").join("");
}

function placeholdersIn(node: JSONContent): string[] {
  if (node.type === "paragraph") return node.content?.length ? [paragraphText(node)] : [];
  const title = node.type === "articleAccordionItem" && typeof node.attrs?.title === "string" ? [node.attrs.title] : [];
  return [...title, ...(node.content ?? []).flatMap(placeholdersIn)];
}

/**
 * The templates' placeholder wording, which an author must replace before publishing: the text of
 * every paragraph in them and their accordion section titles, read from the templates above so the
 * list can't drift from them. Headings, such as "Steps", and the Known issue alert's title are
 * structure an author may keep, so they aren't here. Templates set no title or summary.
 */
export const articleTemplatePlaceholders: ReadonlySet<string> = new Set(
  articleTemplates.flatMap(({ body }) => placeholdersIn(body)),
);
