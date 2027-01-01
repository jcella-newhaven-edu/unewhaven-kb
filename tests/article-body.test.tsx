import { Editor, type JSONContent } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ArticleBody, { prepareArticleBody } from "@/components/ArticleBody";
import { articleProse } from "@/components/article-prose";
import { parseArticleBody } from "@/lib/admin/validation";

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

describe("links that are several text nodes", () => {
  const href = "https://portal.example.com/";
  const linked = [{ type: "link", attrs: { href } }];
  const html = (body: JSONContent) => renderToStaticMarkup(<ArticleBody body={prepareArticleBody(body).content} />);
  const anchors = (markup: string) => {
    const page = document.createElement("div");
    page.innerHTML = markup;
    return [...page.querySelectorAll("a")];
  };

  it("render as one link across a line break made in the editor, before and after saving", () => {
    // What an author gets from a Shift+Enter line break, then selecting both lines and adding a link.
    const editor = new Editor({ extensions: [StarterKit.configure({ link: { openOnClick: false } })], content: "<p>Open the</p>" });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.setHardBreak();
    editor.commands.insertContent("portal");
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    editor.commands.setLink({ href });
    const drafted = editor.getJSON();
    editor.destroy();
    expect(drafted.content?.[0].content?.[1]).toMatchObject({ type: "hardBreak", marks: [{ type: "link" }] });

    // The draft preview renders the editor's own document; the page renders the saved one.
    const saved = parseArticleBody(JSON.stringify(drafted), null).body;
    expect(saved.content?.[0].content?.[1]).toEqual({ type: "hardBreak" });
    for (const body of [drafted, saved]) {
      const [link, ...others] = anchors(html(body));
      expect(others).toEqual([]);
      expect(link.innerHTML).toBe("Open the<br>portal");
      expect(link.getAttribute("href")).toBe(href);
    }
  });

  it("never leave a line break as an empty link of its own", () => {
    // A linked line break at the end of a link, or alone, stays outside any link.
    const markup = html({ type: "doc", content: [{ type: "paragraph", content: [
      { type: "text", text: "Portal", marks: linked },
      { type: "hardBreak", marks: linked },
      { type: "text", text: "Next line" },
      { type: "hardBreak", marks: linked },
    ] }] });
    expect(markup).toContain(`>Portal</a><br/>Next line<br/></p>`);
    expect(anchors(markup).map((link) => link.textContent)).toEqual(["Portal"]);
  });

  it("join only parts with the same address, and leave a refused address as text", () => {
    const markup = html({ type: "doc", content: [{ type: "paragraph", content: [
      { type: "text", text: "One", marks: linked },
      { type: "text", text: "Two", marks: [{ type: "link", attrs: { href: "https://other.example.com/" } }] },
      { type: "hardBreak" },
      { type: "text", text: "Three", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }, { type: "italic" }] },
    ] }] });
    expect(anchors(markup).map((link) => [link.textContent, link.getAttribute("href")]))
      .toEqual([["One", href], ["Two", "https://other.example.com/"]]);
    expect(markup).toContain("<br/><em>Three</em>");
  });

  it("aren't read from a stored node of the renderer's own link type", () => {
    const body = { type: "doc", content: [{ type: "paragraph", content: [
      { type: "articleLink", attrs: { href: "https://evil.example/", printsAddress: false }, content: [{ type: "text", text: "Hidden" }] },
      { type: "text", text: "Shown" },
    ] }] };
    expect(html(body)).toBe(`<p class="${articleProse.paragraph}">Shown</p>`);
  });
});
