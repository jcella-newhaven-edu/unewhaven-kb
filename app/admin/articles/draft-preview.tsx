"use client";

import { useId, type ReactNode } from "react";
import type { JSONContent } from "@tiptap/core";
import { Button, Modal } from "@heroui/react";
import { EyeIcon } from "@heroicons/react/20/solid";
import { prepareArticleBody } from "@/components/ArticleBody";
import { ArticleHeader, ArticleText, MobileOutline } from "@/components/ArticlePresentation";
import type { ArticleAudience } from "@/lib/article-audience";
import { adminStyles } from "../admin-styles";
import { IconTooltip } from "../icon-tooltip";

type PreviewArticle = { title: string; summary: string; body: JSONContent; audience?: ArticleAudience };

export function DraftPreviewContent({ title, summary, body, audience }: PreviewArticle) {
  const id = useId();
  const { content, headings } = prepareArticleBody(body, `preview-${id}`);

  return (
    // w-full: in the review dialog the article sits in a grid, where it would otherwise size to its
    // content (up to 49rem) instead of the dialog, and be cut off on phones and tablets.
    <article className="mx-auto w-full min-w-0 max-w-[49rem] wrap-anywhere">
      <ArticleHeader title={title.trim() || "Untitled article"} summary={summary.trim()} audience={audience} />
      {headings.length > 0 && (
        <MobileOutline
          headings={headings}
          onJump={(heading) => document.getElementById(heading)?.scrollIntoView({ block: "start" })}
          className="mt-4.5"
        />
      )}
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
