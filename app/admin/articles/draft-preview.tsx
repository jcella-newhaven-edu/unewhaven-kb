"use client";

import { useId } from "react";
import type { JSONContent } from "@tiptap/core";
import { Button, Modal } from "@heroui/react";
import { EyeIcon } from "@heroicons/react/24/outline";
import { prepareArticleBody } from "@/components/ArticleBody";
import { ArticleHeader, ArticleText, MobileOutline } from "@/components/ArticlePresentation";
import type { ArticleAudience } from "@/lib/article-audience";

type PreviewArticle = { title: string; summary: string; body: JSONContent; audience?: ArticleAudience };

export function DraftPreviewContent({ title, summary, body, audience }: PreviewArticle) {
  const id = useId();
  const { content, headings } = prepareArticleBody(body, `preview-${id}`);

  return (
    <article className="mx-auto min-w-0 max-w-[49rem] wrap-anywhere">
      <ArticleHeader title={title.trim() || "Untitled article"} summary={summary.trim()} audience={audience} />
      {headings.length > 0 && (
        <MobileOutline
          headings={headings}
          onJump={(heading) => document.getElementById(heading)?.scrollIntoView({ block: "start" })}
          className="mt-[1.125rem]"
        />
      )}
      {content.content?.length
        ? <ArticleText body={content} />
        : <p className="mt-5 text-sm text-kb-muted">Add article content to preview it here.</p>}
    </article>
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
              <Modal.Heading className="text-base font-semibold text-kb-heading">Draft preview</Modal.Heading>
              <Modal.CloseTrigger aria-label="Close draft preview" />
            </Modal.Header>
            <Modal.Body className="min-w-0">
              <DraftPreviewContent title={title} summary={summary} body={body} audience={audience} />
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
