import type { Editor } from "@tiptap/core";
import { articleImageAccept, articleImageMaxBytes } from "@/lib/article-media";

const imageTypes = articleImageAccept.split(",");
export const imageLimitMiB = articleImageMaxBytes / (1024 * 1024);
export const imageFileMessage = `Choose a PNG, JPEG, GIF, or WebP image up to ${imageLimitMiB} MiB.`;
/** Shown and announced when an image is pasted or dropped while another one is uploading. */
export const imageIgnoredMessage = "Wait for the current image to finish uploading.";

/** A message the image panel shows while it uploads. Each new `id` announces it again. */
export type UploadNotice = { id: number; message: string };

/** An image pasted or dropped into the article body, waiting for its alt text before it's uploaded. */
export type ImageRequest = {
  id: number;
  source: "paste" | "drop";
  /** Where to insert the image. The panel maps it through later edits. */
  position: number;
  file: File | null;
  error?: string;
};

export function validImageFile(file: File | null | undefined): file is File {
  return !!file && imageTypes.includes(file.type) && file.size > 0 && file.size <= articleImageMaxBytes;
}

/**
 * The files a paste or drop carries, or null when the editor should handle it as usual. Content
 * with HTML, such as a copied web page, Word document or spreadsheet, is pasted as HTML even when
 * the clipboard also holds a picture of it, so its images follow the usual image address rules.
 */
export function transferredFiles(data: DataTransfer | null | undefined): File[] | null {
  if (!data?.files?.length || Array.from(data.types ?? []).includes("text/html")) return null;
  return Array.from(data.files);
}

let requests = 0;

/**
 * Turns pasted or dropped files into a request for the image panel. One image at a time: the
 * editor writes alt text for each image as it's added, so several files are refused with a message
 * instead of being uploaded together.
 */
export function imageRequest(files: File[], position: number, source: ImageRequest["source"]): ImageRequest {
  requests += 1;
  const verb = source === "paste" ? "Paste" : "Drop";
  if (files.length > 1) {
    return { id: requests, source, position, file: null, error: `${verb} one image at a time, or choose one image below.` };
  }
  const [file] = files;
  return validImageFile(file)
    ? { id: requests, source, position, file }
    : { id: requests, source, position, file: null, error: imageFileMessage };
}

/**
 * Where a block such as an image can go for a position in the document: after the code block or
 * table that holds the position, since neither can contain one, or the position itself.
 */
export function blockInsertPosition(state: Editor["state"], position: number) {
  const $position = state.doc.resolve(Math.max(0, Math.min(position, state.doc.content.size)));
  for (let depth = 1; depth <= $position.depth; depth += 1) {
    const name = $position.node(depth).type.name;
    if (name === "codeBlock" || name === "table") return $position.after(depth);
  }
  return $position.pos;
}
