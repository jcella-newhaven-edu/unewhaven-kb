import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Editor, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blockInsertPosition, imageRequest, transferredFiles, type ImageRequest } from "@/app/admin/articles/image-files";
import ImagePanel from "@/app/admin/articles/image-panel";
import { ArticleImage, editorTableExtensions } from "@/app/admin/articles/editor-extensions";

const id = "0b5f2a7c-1d2e-4f30-9a8b-112233445566";
const editors: Editor[] = [];

function createEditor(content = "<p></p>") {
  const editor = new Editor({ element: document.createElement("div"), extensions: [StarterKit, ArticleImage], content });
  editors.push(editor);
  return editor;
}

function imageSources(editor: Editor) {
  const sources: unknown[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "image") sources.push(node.attrs.src);
  });
  return sources;
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

describe("images pasted from this site", () => {
  it("stores an uploaded image's full address as its path, as the server does", () => {
    // Browsers make image addresses absolute when copying from a rendered page.
    const editor = createEditor(
      `<img src="${window.location.origin}/api/article-images/${id}" alt="Screenshot">`
      + `<img src="https://example.com/a.png" alt="Diagram">`,
    );
    expect(imageSources(editor)).toEqual([`/api/article-images/${id}`, "https://example.com/a.png"]);
    expect(editor.getJSON().content?.[0]).toEqual({ type: "image", attrs: { src: `/api/article-images/${id}`, alt: "Screenshot" } });
  });

  it("drops images that point at other addresses on this site", () => {
    const editor = createEditor(`<img src="${window.location.origin}/api/admin/content-transfer?scope=all" alt="x"><p>Text</p>`);
    expect(imageSources(editor)).toEqual([]);
  });
});

describe("tables pasted from elsewhere", () => {
  function pasteTable(cell: string, otherCell: string) {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit.configure({ heading: { levels: [2, 3] } }), ArticleImage, ...editorTableExtensions],
      content: "<p></p>",
    });
    editors.push(editor);
    const html = `<table><tr><th>A</th><th>B</th></tr><tr><td>${cell}</td><td>Z</td></tr><tr><td>1</td><td>${otherCell}</td></tr></table>`;
    // Runs ProseMirror's paste handling, as a clipboard paste would. jsdom has no ClipboardEvent.
    editor.view.pasteHTML(html, new Event("paste") as ClipboardEvent);
    const blocks: string[] = [];
    editor.state.doc.forEach((node) => blocks.push(node.type.name));
    const types = new Set<string>();
    editor.state.doc.descendants((node) => { types.add(node.type.name); });
    const table = editor.state.doc.firstChild!;
    return { blocks, types, table };
  }

  it("stays whole when its cells hold headings, quotes, code, rules, lists or images", () => {
    const { blocks, types, table } = pasteTable(
      "<h3>Step</h3><hr><pre><code>ipconfig\n/all</code></pre>",
      "<blockquote><p>Quote</p></blockquote><h2>Two</h2><ul><li>Item</li></ul><img src=\"https://example.com/a.png\" alt=\"\">",
    );
    expect(blocks).toEqual(["table", "paragraph"]);
    expect(table.childCount).toBe(3);
    for (const type of ["heading", "horizontalRule", "blockquote", "codeBlock", "bulletList", "listItem", "image"]) {
      expect(types.has(type), type).toBe(false);
    }
    const cells: string[][] = [];
    table.forEach((row) => {
      const texts: string[] = [];
      row.forEach((cell) => {
        const paragraphs: string[] = [];
        // A hard break reads as "\n".
        cell.forEach((paragraph) => paragraphs.push(paragraph.textBetween(0, paragraph.content.size, undefined, "\n")));
        texts.push(paragraphs.join("|"));
      });
      cells.push(texts);
    });
    // Code keeps its lines, as line breaks in the cell's paragraph.
    expect(cells).toEqual([["A", "B"], ["Step|ipconfig\n/all", "Z"], ["1", "Quote|Two|Item"]]);
  });
});

describe("ImagePanel", () => {
  function renderPanel(editor: Editor) {
    const onClose = vi.fn();
    render(<ImagePanel editor={editor} id="image-panel" onClose={onClose} onUploadChange={() => {}} />);
    return onClose;
  }

  it("inserts an uploaded image's full address on this site as its path", async () => {
    const user = userEvent.setup();
    const editor = createEditor();
    const onClose = renderPanel(editor);
    // Each of the panel's buttons is 44px tall on phones and touch screens.
    for (const name of ["Use URL", "Upload file", "Insert image", "Cancel"]) {
      expect(screen.getByRole("button", { name }).parentElement!.className.split(/\s+/), name).toContain("touch:*:min-h-11");
    }
    await user.type(screen.getByLabelText("Image URL"), `${window.location.origin}/api/article-images/${id}`);
    await user.type(screen.getByLabelText("Alt text"), "Screenshot");
    await user.click(screen.getByRole("button", { name: "Insert image" }));
    expect(imageSources(editor)).toEqual([`/api/article-images/${id}`]);
    expect(onClose).toHaveBeenCalled();
  });

  it("refuses other addresses on this site", async () => {
    const user = userEvent.setup();
    const editor = createEditor();
    renderPanel(editor);
    await user.type(screen.getByLabelText("Image URL"), `${window.location.origin}/admin`);
    await user.type(screen.getByLabelText("Alt text"), "Admin");
    await user.click(screen.getByRole("button", { name: "Insert image" }));
    expect(screen.getByText("That address is another page on this site. Upload the image instead.")).toBeTruthy();
    expect(imageSources(editor)).toEqual([]);
  });

  it.each([
    [{ error: "Sign in with an editorial account to upload images.", signInRequired: true }, true],
    [{ error: "Use a PNG, JPEG, GIF, or WebP image." }, false],
  ])("offers a new-tab sign-in only when the upload failed for an expired session (%o)", async (body, offered) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body, { status: offered ? 403 : 415 })));
    const user = userEvent.setup();
    const editor = createEditor();
    renderPanel(editor);
    await user.click(screen.getByRole("button", { name: "Upload file" }));
    await user.upload(screen.getByLabelText("Image file"), new File([new Uint8Array([1])], "vpn.png", { type: "image/png" }));
    await user.type(screen.getByLabelText("Alt text"), "VPN settings");
    await user.click(screen.getByRole("button", { name: "Insert image" }));

    const alert = (await screen.findByText(body.error)).closest<HTMLElement>("[role=alert]")!;
    const link = within(alert).queryByRole<HTMLAnchorElement>("link", { name: "Sign in again" });
    if (offered) {
      expect(link?.getAttribute("href")).toBe("/api/admin/auth/login");
      expect(link?.target).toBe("_blank");
      expect(alert.textContent).toContain("in a new tab, then upload the image again. Your changes are still here.");
    } else {
      expect(link).toBeNull();
    }
    expect(imageSources(editor)).toEqual([]);
  });
});

describe("pasted and dropped image files", () => {
  const png = (name = "screenshot.png", size = 2048) => new File([new Uint8Array(size)], name, { type: "image/png" });
  const transfer = (files: File[], types = ["Files"]) => ({ files, types }) as unknown as DataTransfer;

  it("takes files only when the clipboard has no HTML", () => {
    const file = png();
    expect(transferredFiles(transfer([file]))).toEqual([file]);
    expect(transferredFiles(transfer([file], ["text/plain", "Files"]))).toEqual([file]);
    // Word, Excel and web pages also put a picture of the copied content on the clipboard.
    expect(transferredFiles(transfer([file], ["text/html", "text/plain", "Files"]))).toBeNull();
    expect(transferredFiles(transfer([], ["text/plain"]))).toBeNull();
    expect(transferredFiles(null)).toBeNull();
  });

  it("asks for one supported image at a time", () => {
    expect(imageRequest([png()], 4, "paste")).toMatchObject({ file: expect.any(File), position: 4, source: "paste" });
    expect(imageRequest([png(), png("b.png")], 4, "drop"))
      .toMatchObject({ file: null, error: "Drop one image at a time, or choose one image below." });
    expect(imageRequest([png(), png("b.png")], 4, "paste").error).toBe("Paste one image at a time, or choose one image below.");
    for (const file of [new File(["<svg/>"], "a.svg", { type: "image/svg+xml" }), png("empty.png", 0), png("huge.png", 5 * 1024 * 1024 + 1)]) {
      expect(imageRequest([file], 1, "paste")).toMatchObject({ file: null, error: "Choose a PNG, JPEG, GIF, or WebP image up to 5 MiB." });
    }
    const first = imageRequest([png()], 1, "paste");
    expect(imageRequest([png()], 1, "paste").id).toBeGreaterThan(first.id);
  });

  it("puts a block after the code block or table that holds the position", () => {
    const editor = new Editor({
      element: document.createElement("div"),
      // The editor's own table setup (its focusable, scrolling view and article styles).
      extensions: [StarterKit, ArticleImage, ...editorTableExtensions],
      content: "<p>Intro</p><pre><code>ipconfig</code></pre><table><tr><th><p>A</p></th></tr><tr><td><p>B</p></td></tr></table><p>End</p>",
    });
    editors.push(editor);
    const { doc } = editor.state;
    const code = doc.child(1);
    const codeStart = doc.child(0).nodeSize;
    const tableStart = codeStart + code.nodeSize;
    expect(blockInsertPosition(editor.state, 3)).toBe(3);
    expect(blockInsertPosition(editor.state, codeStart + 3)).toBe(tableStart);
    expect(blockInsertPosition(editor.state, tableStart + 4)).toBe(tableStart + doc.child(2).nodeSize);
    expect(blockInsertPosition(editor.state, 10_000)).toBe(doc.content.size);
  });

  describe("in the image panel", () => {
    beforeEach(() => {
      // jsdom has no object URLs for the preview.
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:http://localhost/preview");
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    });

    function renderRequest(editor: Editor, request: ImageRequest) {
      const onClose = vi.fn();
      const onUploadChange = vi.fn();
      render(<ImagePanel editor={editor} id="image-panel" request={request} onClose={onClose} onUploadChange={onUploadChange} />);
      return { onClose, onUploadChange };
    }

    it("asks for alt text, then uploads the image and inserts it where it was pasted", async () => {
      const fetch = vi.fn().mockResolvedValue(Response.json({ src: `/api/article-images/${id}` }));
      vi.stubGlobal("fetch", fetch);
      const user = userEvent.setup();
      const editor = createEditor("<p>First</p><p>Second</p>");
      const file = png();
      // Pasted at the end of "First".
      const { onClose, onUploadChange } = renderRequest(editor, imageRequest([file], 6, "paste"));

      const alt = screen.getByLabelText("Alt text");
      expect(document.activeElement).toBe(alt);
      const summary = screen.getByText(/screenshot\.png \(2 KB\)/);
      expect(summary.textContent).toBe("Pasted image: screenshot.png (2 KB). Describe it in the alt text, then insert it.");
      expect(alt.getAttribute("aria-describedby")).toBe(summary.id);
      expect(screen.queryByLabelText("Image file")).toBeNull();
      expect(document.querySelector("#image-panel img")?.getAttribute("src")).toBe("blob:http://localhost/preview");
      expect(URL.createObjectURL).toHaveBeenCalledWith(file);

      await user.click(screen.getByRole("button", { name: "Insert image" }));
      expect(screen.getByText("Enter alt text that describes the image.")).toBeTruthy();
      expect(fetch).not.toHaveBeenCalled();

      // Text typed before the image is inserted moves the insertion point along with it.
      act(() => { editor.commands.insertContentAt(1, "Very "); });
      await user.type(alt, "The VPN settings dialog");
      await user.click(screen.getByRole("button", { name: "Insert image" }));

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      cleanup();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:http://localhost/preview");
      expect(fetch).toHaveBeenCalledWith("/api/admin/article-images", expect.objectContaining({ method: "POST" }));
      expect((fetch.mock.calls[0][1].body as FormData).get("image")).toBe(file);
      expect(onUploadChange.mock.calls).toEqual([[true], [false]]);
      expect((editor.getJSON().content as JSONContent[]).map((node) => node.type === "image" ? node.attrs : node.content?.[0]?.text)).toEqual([
        "Very First",
        { src: `/api/article-images/${id}`, alt: "The VPN settings dialog" },
        "Second",
      ]);
    });

    it("explains a refused paste and offers the file picker", async () => {
      const user = userEvent.setup();
      const editor = createEditor();
      renderRequest(editor, imageRequest([png(), png("b.png")], 1, "paste"));

      expect(screen.getByText("Paste one image at a time, or choose one image below.").closest("[role=alert]")).not.toBeNull();
      const picker = screen.getByLabelText("Image file");
      expect(document.activeElement).toBe(picker);
      expect(picker.getAttribute("aria-invalid")).toBe("true");
      await user.upload(picker, png("one.png"));
      expect(screen.queryByText("Paste one image at a time, or choose one image below.")).toBeNull();
    });

    it("lets the editor choose a different file instead", async () => {
      const user = userEvent.setup();
      renderRequest(createEditor(), imageRequest([png()], 1, "drop"));
      expect(screen.getByText(/^Dropped image:/)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Choose a different file" }).className.split(/\s+/)).toContain("touch:h-11");
      await user.click(screen.getByRole("button", { name: "Choose a different file" }));
      expect(document.activeElement).toBe(screen.getByLabelText("Image file"));
    });
  });
});
