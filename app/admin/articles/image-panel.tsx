"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button, Input } from "@heroui/react";
import type { Editor } from "@tiptap/react";
import {
  articleImageAccept,
  articleImageAltMaxLength,
  siteArticleImageSrc,
  validArticleImageSrc,
} from "@/lib/article-media";
import AdminFeedback, { SignInAgain } from "../admin-feedback";
import {
  blockInsertPosition,
  imageFileMessage,
  imageLimitMiB,
  validImageFile,
  type ImageRequest,
  type UploadNotice,
} from "./image-files";

const sizeFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const imageFieldLabel = "text-[0.8125rem] font-[650] text-kb-heading";

type ImageError = { message: string; field?: "source" | "alt"; signInRequired?: boolean };

function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${sizeFormat.format(bytes / 1024)} KB` : `${sizeFormat.format(bytes / (1024 * 1024))} MB`;
}

/** Shows a pasted or dropped image so the editor can describe it. */
function ImagePreview({ file }: { file: File }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const element = image.current;
    if (!element || typeof URL.createObjectURL !== "function") return;
    const url = URL.createObjectURL(file);
    element.src = url;
    return () => {
      element.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element -- A local preview of a file that isn't uploaded yet.
  return <img ref={image} alt="" className="max-h-40 max-w-full justify-self-start rounded-md border border-kb-line object-contain" />;
}

export default function ImagePanel({
  editor,
  id,
  request,
  onClose,
  onUploadChange,
  uploadNotice,
}: {
  editor: Editor;
  id: string;
  /** An image pasted or dropped into the body: the panel asks for its alt text, then uploads it. */
  request?: ImageRequest | null;
  onClose: () => void;
  onUploadChange: (uploading: boolean) => void;
  /**
   * Shown next to the buttons while uploading, such as why a paste was ignored, in place of the
   * screen-reader-only "Uploading the image…". A new id announces the same message again.
   */
  uploadNotice?: UploadNotice;
}) {
  const formId = useId();
  const [mode, setMode] = useState<"url" | "upload">(request ? "upload" : "url");
  const [src, setSrc] = useState("");
  const [alt, setAlt] = useState("");
  const [file, setFile] = useState<File | null>(request?.file ?? null);
  // A pasted or dropped file is shown instead of the file picker until the editor changes source.
  const [transferred, setTransferred] = useState(!!request?.file);
  const [error, setError] = useState<ImageError | null>(request?.error ? { field: "source", message: request.error } : null);
  const [uploading, setUploading] = useState(false);
  const sourceInput = useRef<HTMLInputElement>(null);
  const altInput = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  // Where a pasted or dropped image goes, kept in step with edits made while the panel is open.
  const position = useRef(request?.position ?? null);
  const errorId = `${formId}-error`;
  const formatsId = `${formId}-formats`;
  const transferredId = `${formId}-transferred`;
  const sourceError = error?.field === "source";
  const altError = error?.field === "alt";
  const showTransferred = mode === "upload" && transferred && !!file;

  useEffect(() => {
    // A pasted or dropped image only needs its alt text, so that field takes focus.
    (showTransferred ? altInput : sourceInput).current?.focus();
  }, [mode, showTransferred]);

  useEffect(() => {
    if (position.current === null) return;
    const follow = ({ transaction }: { transaction: Editor["state"]["tr"] }) => {
      if (position.current !== null) position.current = transaction.mapping.map(position.current);
    };
    editor.on("transaction", follow);
    return () => {
      editor.off("transaction", follow);
    };
  }, [editor]);

  useEffect(() => () => {
    if (pending.current) {
      pending.current.abort();
      pending.current = null;
      onUploadChange(false);
    }
  }, [onUploadChange]);

  function insertImage(imageSrc: string) {
    const at = blockInsertPosition(editor.state, position.current ?? editor.state.selection.to);
    const inserted = editor.chain().focus().insertContentAt(at, {
      type: "image",
      attrs: { src: imageSrc, alt: alt.trim() },
    }).run();
    if (inserted) onClose();
    else setError({ message: "Place the cursor where you want the image and try again." });
  }

  async function addImage() {
    if (pending.current) return;
    setError(null);
    if (!alt.trim()) {
      setError({ field: "alt", message: "Enter alt text that describes the image." });
      return;
    }
    if (mode === "url") {
      // An uploaded image's full address is stored as its path, as the server does.
      const imageSrc = siteArticleImageSrc(src.trim(), window.location.origin);
      if (!validArticleImageSrc(imageSrc)) {
        setError({
          field: "source",
          message: imageSrc === null
            ? "That address is another page on this site. Upload the image instead."
            : "Enter an HTTPS image URL, or upload the image instead.",
        });
        return;
      }
      insertImage(imageSrc);
      return;
    }
    if (!validImageFile(file)) {
      setError({ field: "source", message: imageFileMessage });
      return;
    }

    const request = new AbortController();
    pending.current = request;
    setUploading(true);
    onUploadChange(true);
    try {
      const form = new FormData();
      form.set("image", file);
      const response = await fetch("/api/admin/article-images", {
        method: "POST",
        body: form,
        signal: request.signal,
      });
      const result: { src?: unknown; error?: unknown; signInRequired?: unknown } | null = await response.json().catch(() => null);
      if (request.signal.aborted) return;
      if (!response.ok || !validArticleImageSrc(result?.src)) {
        setError({
          message: typeof result?.error === "string" ? result.error : "The image could not be uploaded. Try again.",
          signInRequired: result?.signInRequired === true,
        });
        return;
      }
      insertImage(result.src);
    } catch {
      if (!request.signal.aborted) setError({ message: "The image could not be uploaded. Try again." });
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setUploading(false);
        onUploadChange(false);
      }
    }
  }

  function selectMode(next: typeof mode) {
    if (next !== mode) {
      setFile(null);
      setTransferred(false);
    }
    setMode(next);
    setError(null);
  }

  return (
    <div
      id={id}
      className="grid gap-2 border-b border-kb-line bg-kb-panel p-3.5"
      aria-busy={uploading}
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type !== "file") {
          event.preventDefault();
          void addImage();
        }
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Image source">
        <Button type="button" size="sm" variant={mode === "url" ? "secondary" : "ghost"} aria-pressed={mode === "url"} onPress={() => selectMode("url")} isDisabled={uploading}>Use URL</Button>
        <Button type="button" size="sm" variant={mode === "upload" ? "secondary" : "ghost"} aria-pressed={mode === "upload"} onPress={() => selectMode("upload")} isDisabled={uploading}>Upload file</Button>
      </div>
      {showTransferred ? (
        <div className="grid gap-1.5">
          <p id={transferredId} className="text-[0.8125rem] leading-normal text-kb-heading">
            <span className="font-[650]">{request?.source === "drop" ? "Dropped image:" : "Pasted image:"}</span>
            {` ${file.name || "image"} (${fileSize(file.size)}). Describe it in the alt text, then insert it.`}
          </p>
          <ImagePreview file={file} />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="justify-self-start"
            isDisabled={uploading}
            onPress={() => {
              setFile(null);
              setTransferred(false);
            }}
          >
            Choose a different file
          </Button>
        </div>
      ) : (
        <label htmlFor={`${formId}-source`} className={imageFieldLabel}>{mode === "url" ? "Image URL" : "Image file"}</label>
      )}
      {showTransferred ? null : mode === "url" ? (
        <Input
          ref={sourceInput}
          id={`${formId}-source`}
          inputMode="url"
          spellCheck={false}
          placeholder="https://…"
          value={src}
          aria-invalid={sourceError || undefined}
          aria-describedby={sourceError ? errorId : undefined}
          onChange={(event) => {
            setSrc(event.target.value);
            if (sourceError) setError(null);
          }}
        />
      ) : (
        <>
          <input
            ref={sourceInput}
            id={`${formId}-source`}
            className="min-w-0 max-w-full text-[0.8125rem] text-kb-heading file:me-2 file:min-h-9 file:cursor-pointer file:rounded-md file:border file:border-kb-line file:bg-background file:px-2.5 file:font-[650] file:text-kb-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            type="file"
            accept={articleImageAccept}
            aria-invalid={sourceError || undefined}
            aria-describedby={sourceError ? `${formatsId} ${errorId}` : formatsId}
            disabled={uploading}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              if (sourceError) setError(null);
            }}
          />
          <p id={formatsId} className="text-[0.8125rem] leading-normal text-kb-muted">PNG, JPEG, GIF, or WebP. Maximum {imageLimitMiB} MiB.</p>
        </>
      )}
      <label htmlFor={`${formId}-alt`} className={imageFieldLabel}>Alt text</label>
      <Input
        ref={altInput}
        id={`${formId}-alt`}
        value={alt}
        maxLength={articleImageAltMaxLength}
        disabled={uploading}
        placeholder="Describe what the image shows"
        aria-invalid={altError || undefined}
        aria-describedby={[showTransferred && transferredId, altError && errorId].filter(Boolean).join(" ") || undefined}
        onChange={(event) => {
          setAlt(event.target.value);
          if (altError) setError(null);
        }}
      />
      {error && (
        <AdminFeedback id={errorId} status="danger">
          {error.message}
          <SignInAgain state={error} retry="upload the image again" />
        </AdminFeedback>
      )}
      <div className="mt-0.5 flex flex-wrap gap-1.5">
        <Button size="sm" type="button" variant="primary" isPending={uploading} onPress={() => void addImage()}>
          {uploading ? "Uploading…" : "Insert image"}
        </Button>
        <Button size="sm" type="button" variant="ghost" onPress={onClose}>Cancel</Button>
      </div>
      {/* Always rendered, so a change in it is announced. A notice is a new element each time. */}
      <p role="status" className={uploading && uploadNotice ? "text-[0.8125rem] leading-normal font-[650] text-kb-heading" : "sr-only"}>
        {uploading ? uploadNotice ? <span key={uploadNotice.id}>{uploadNotice.message}</span> : "Uploading the image…" : ""}
      </p>
    </div>
  );
}
