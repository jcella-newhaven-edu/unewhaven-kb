"use client";

import { useId, useRef, type MouseEvent, type ReactNode } from "react";
import type { JSONContent } from "@tiptap/core";
import { Button, Modal } from "@heroui/react";
import { EyeIcon } from "@heroicons/react/20/solid";
import { prepareArticleBody } from "@/components/ArticleBody";
import { ArticleHeader, ArticleText, MobileOutline } from "@/components/ArticlePresentation";
import type { ArticleAudience } from "@/lib/article-audience";
import { adminStyles } from "../admin-styles";
import { IconTooltip } from "../icon-tooltip";

type PreviewArticle = { title: string; summary: string; body: JSONContent; audience?: ArticleAudience };

/** The start of the published page's heading IDs (prepareArticleBody's default prefix). */
const publishedHeadingPrefix = "section-";

export function DraftPreviewContent({ title, summary, body, audience }: PreviewArticle) {
  // The preview's headings get IDs of their own, so they stay unique on the editor's page, which
  // can show two previews at once (the review dialog's live article and the draft).
  const prefix = `preview-${useId()}-`;
  const { content, headings } = prepareArticleBody(body, prefix.slice(0, -1));
  const article = useRef<HTMLElement>(null);

  function jump(id: string) {
    const heading = document.getElementById(id);
    if (heading && article.current?.contains(heading)) heading.scrollIntoView({ block: "start" });
  }

  // A link in the body to a heading uses the published page's ID, such as #section-steps. Here it
  // goes to the same heading in this preview. No in-page link changes the editor's address.
  function followInPageLink(event: MouseEvent<HTMLElement>) {
    const link = event.target instanceof Element ? event.target.closest("a[href^='#']") : null;
    if (event.defaultPrevented || !link) return;
    event.preventDefault();
    let fragment: string;
    try {
      fragment = decodeURIComponent(link.getAttribute("href")!.slice(1));
    } catch {
      return;
    }
    if (fragment.startsWith(publishedHeadingPrefix)) jump(prefix + fragment.slice(publishedHeadingPrefix.length));
  }

  return (
    // w-full: in the review dialog the article sits in a grid, where it would otherwise size to its
    // content (up to 49rem) instead of the dialog, and be cut off on phones and tablets.
    <article ref={article} onClick={followInPageLink} className="mx-auto w-full min-w-0 max-w-[49rem] wrap-anywhere">
      <ArticleHeader title={title.trim() || "Untitled article"} summary={summary.trim()} audience={audience} />
      {headings.length > 0 && <MobileOutline headings={headings} onJump={jump} className="mt-4.5" />}
      {content.content?.length
        ? <ArticleText body={content} />
        : <p className="mt-5 text-sm text-kb-muted">Add article content to preview it here.</p>}
    </article>
  );
}

/**
 * The body of a dialog that previews an article, which scrolls inside the dialog (Modal.Container
 * scroll="inside"). It is a named region that takes keyboard focus, as code blocks and article
 * tables are, so a keyboard user can scroll it with the arrow keys when it holds nothing else
 * focusable, such as a short article on a phone. Safari doesn't make a scrolling area focusable
 * on its own, as Chrome and Firefox do.
 */
export function PreviewDialogBody({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  return (
    <Modal.Body tabIndex={0} role="region" aria-label={label} className={`${className} kb-focus-inset`}>
      {children}
    </Modal.Body>
  );
}

export default function DraftPreview({
  title,
  summary,
  body,
  audience,
  isDisabled,
}: PreviewArticle & { isDisabled?: boolean }) {
  return (
    <Modal>
      <Button type="button" variant="secondary" isDisabled={isDisabled}>
        <EyeIcon aria-hidden="true" className="size-4" />
        Preview
      </Button>
      <Modal.Backdrop>
        <Modal.Container scroll="inside" size="lg">
          <Modal.Dialog className="max-w-[54rem] border border-kb-line bg-background">
            <Modal.Header className="border-b border-kb-line">
              <Modal.Heading className={adminStyles.dialogHeading}>Draft preview</Modal.Heading>
              <IconTooltip label="Close">
                <Modal.CloseTrigger aria-label="Close draft preview" />
              </IconTooltip>
            </Modal.Header>
            <PreviewDialogBody label="Draft preview" className="min-w-0">
              <DraftPreviewContent title={title} summary={summary} body={body} audience={audience} />
            </PreviewDialogBody>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
