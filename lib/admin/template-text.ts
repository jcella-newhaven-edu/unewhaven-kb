// Finds the new-article templates' placeholder text left in an article body, so publishing and
// submitting for review can be refused until the author replaces it (lib/admin/article-actions.ts).
import type { JSONContent } from "@tiptap/core";
import { articleTemplatePlaceholders, paragraphText } from "@/lib/admin/article-templates";
import { quoted } from "@/lib/admin/validation";

/** A placeholder left in the body, and where it is, as the error message says it. */
export type TemplateTextMatch = { text: string; where: string };

/** How many places the message names before it counts the rest. */
const placesShown = 4;
const list = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

/**
 * The template placeholders in `body`, in document order: each paragraph whose whole text is
 * exactly one of them, and each accordion section titled with one. A paragraph that only contains
 * a placeholder among other words is the author's own writing, so it isn't matched. Each says where
 * it is: under the heading before it, in the accordion section, tab or alert that holds it, or at
 * the top of the article.
 */
export function findTemplateText(body: JSONContent | null | undefined): TemplateTextMatch[] {
  const matches: TemplateTextMatch[] = [];
  function visit(nodes: JSONContent[], start: string) {
    // A heading names the place for the blocks after it, within the same container.
    let where = start;
    for (const node of nodes) {
      const content = node.content ?? [];
      const label = (name: string) => typeof node.attrs?.[name] === "string" ? node.attrs[name].trim() : "";
      if (node.type === "heading") {
        const text = paragraphText(node).trim();
        if (text) where = `under ${quoted(text)}`;
      } else if (node.type === "paragraph") {
        const text = paragraphText(node).trim();
        if (articleTemplatePlaceholders.has(text)) matches.push({ text, where });
      } else if (node.type === "articleAccordionItem") {
        const title = label("title");
        if (articleTemplatePlaceholders.has(title)) matches.push({ text: title, where: "as an accordion section title" });
        visit(content, title ? `in the ${quoted(title)} accordion section` : "in an accordion section");
      } else if (node.type === "articleTab") {
        const tab = label("label");
        visit(content, tab ? `in the ${quoted(tab)} tab` : "in a tab");
      } else if (node.type === "articleAlert") {
        const title = label("title");
        visit(content, title ? `in the ${quoted(title)} alert` : "in an alert");
      } else {
        visit(content, where);
      }
    }
  }
  visit(body?.content ?? [], "at the top of the article");
  return matches;
}

/**
 * The error that refuses publishing or submitting for review while `matches` remain, naming the
 * text and where it is: placeholders in the same place together, up to four places, then a count
 * of the rest.
 */
export function templateTextMessage(matches: TemplateTextMatch[], action: "publish" | "submit"): string {
  const places: { where: string; texts: string[] }[] = [];
  for (const { text, where } of matches) {
    const last = places.at(-1);
    if (last?.where === where) last.texts.push(text);
    else places.push({ where, texts: [text] });
  }
  const shown = places.slice(0, placesShown).map(({ where, texts }) => `${list.format(texts.map((text) => `“${text}”`))} ${where}`);
  const rest = places.slice(placesShown).reduce((count, { texts }) => count + texts.length, 0);
  if (rest) shown.push(`${rest} more further down`);
  const named = shown.length > 1 ? `${shown.slice(0, -1).join("; ")}; and ${shown.at(-1)}` : shown[0];
  return `Replace the template text before ${action === "publish" ? "publishing" : "submitting for review"}: ${named}.`;
}

/**
 * Why `body` can't be published or submitted for review yet, or null when it has no template
 * placeholders left.
 */
export function templateTextFailure(body: JSONContent | null | undefined, action: "publish" | "submit") {
  const matches = findTemplateText(body);
  return matches.length ? templateTextMessage(matches, action) : null;
}
