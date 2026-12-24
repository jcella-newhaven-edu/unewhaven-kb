import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import ImagePanel from "@/app/admin/articles/image-panel";
import { ArticleImage } from "@/components/article-extensions";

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
