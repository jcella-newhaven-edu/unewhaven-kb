"use client";

import { Button, Disclosure, Modal } from "@heroui/react";
import type { JSONContent } from "@tiptap/core";
import { useState } from "react";
import AdminFeedback, { SignInAgain } from "../admin-feedback";
import { DraftPreviewContent } from "./draft-preview";

type ArticleDetails = {
  title: string;
  summary: string;
  slug: string;
  topicSlug: string;
  topicSlugs: string[];
};

function PublicationComparison({ current, live, topicOptions }: {
  current: ArticleDetails;
  live?: ArticleDetails;
  topicOptions: { value: string; label: string }[];
}) {
  const topicLabels = new Map(topicOptions.map(({ value, label }) => [value, label]));
  const labelForTopic = (slug: string) => topicLabels.get(slug) ?? slug;
  const additionalTopics = (article: ArticleDetails) => article.topicSlugs.filter((slug) => slug !== article.topicSlug).sort();
  const url = (slug: string) => slug ? `/articles/${encodeURIComponent(slug)}` : "";
  const currentAdditional = additionalTopics(current);
  const liveAdditional = live ? additionalTopics(live) : [];
  const changes = [
    { label: "Title", before: live?.title, after: current.title },
    { label: "Summary", before: live?.summary, after: current.summary },
    { label: "Article URL", before: live && url(live.slug), after: url(current.slug) },
    { label: "Primary topic", before: live && labelForTopic(live.topicSlug), after: labelForTopic(current.topicSlug), changed: live?.topicSlug !== current.topicSlug },
    {
      label: "Additional topics",
      before: liveAdditional.map(labelForTopic).join(" · "),
      after: currentAdditional.map(labelForTopic).join(" · "),
      changed: liveAdditional.join("\0") !== currentAdditional.join("\0"),
    },
  ].filter(({ before, after, changed }) => !live || (changed ?? (before !== after)));

  return (
    <section className="grid gap-2.5" aria-label={live ? "Changes to the live article" : "Publication details"}>
      <h3 className="font-semibold text-kb-heading">{live ? "Changes to the live article" : "Publication details"}</h3>
      {changes.length ? (
        <dl className="grid gap-2.5">
          {changes.map(({ label, before, after }) => (
            <div key={label} className="grid gap-1.5 rounded-lg border border-kb-line bg-kb-panel px-3 py-2">
              <dt className="text-sm font-semibold text-kb-heading">{label}</dt>
              <dd className={`grid min-w-0 gap-2 text-sm text-kb-heading ${live ? "sm:grid-cols-2" : ""}`}>
                {live && (
                  <div className="min-w-0 wrap-anywhere">
                    <p className="text-xs text-kb-muted">Live version</p>
                    <p className="whitespace-pre-wrap">{before || "Empty"}</p>
                  </div>
                )}
                <div className="min-w-0 wrap-anywhere">
                  {live && <p className="text-xs text-kb-muted">After publishing</p>}
                  <p className="whitespace-pre-wrap">{after || "Empty"}</p>
                </div>
              </dd>
            </div>
          ))}
        </dl>
      ) : <p className="text-sm text-kb-muted">The title, summary, URL, and topics match the live version.</p>}
    </section>
  );
}

function LiveArticlePreview({ article }: { article: ArticleDetails & { body: JSONContent } }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <Disclosure isExpanded={expanded} onExpandedChange={setExpanded} className="rounded-lg border border-kb-line bg-kb-panel">
      <Disclosure.Heading level={4}>
        <Disclosure.Trigger type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-semibold text-kb-heading hover:bg-kb-hover">
          Live article preview
          <Disclosure.Indicator aria-hidden="true" />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        {expanded && (
          <Disclosure.Body className="p-2">
            <DraftPreviewContent title={article.title} summary={article.summary} body={article.body} />
          </Disclosure.Body>
        )}
      </Disclosure.Content>
    </Disclosure>
  );
}

export default function PublishReview({ formId, current, body, live, changesLiveBody, topicOptions, disabled, saving, error, signInRequired = false, isOpen, onOpenChange }: {
  formId: string;
  current: ArticleDetails;
  body: JSONContent;
  live?: ArticleDetails & { body: JSONContent };
  changesLiveBody: boolean;
  topicOptions: { value: string; label: string }[];
  disabled: boolean;
  saving: boolean;
  error?: string;
  signInRequired?: boolean;
  /** Lets the editor open the same dialog from its phone action bar. */
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
}) {
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange}>
      <Button type="button" variant="secondary" isDisabled={disabled}>Review and publish</Button>
      <Modal.Backdrop isDismissable={!saving} isKeyboardDismissDisabled={saving}>
        <Modal.Container scroll="inside" size="lg">
          <Modal.Dialog className="max-w-[54rem] border border-kb-line bg-background" aria-busy={saving}>
            <Modal.Header className="border-b border-kb-line">
              <Modal.Heading>Review and publish</Modal.Heading>
              <Modal.CloseTrigger aria-label="Close publication review" isDisabled={saving} />
            </Modal.Header>
            <Modal.Body className="grid min-w-0 gap-5">
              <p className="text-sm text-kb-muted">Publishing makes the version shown below public.</p>
              <PublicationComparison current={current} live={live} topicOptions={topicOptions} />
              <section className="grid min-w-0 gap-3 border-t border-kb-line pt-4" aria-label="Article preview">
                <h3 className="font-semibold text-kb-heading">{live && changesLiveBody ? "Proposed article preview" : "Article preview"}</h3>
                {live && changesLiveBody && <LiveArticlePreview article={live} />}
                <DraftPreviewContent title={current.title} summary={current.summary} body={body} />
              </section>
            </Modal.Body>
            <Modal.Footer className="flex-wrap border-t border-kb-line">
              {error && (
                <AdminFeedback status="danger" className="basis-full">
                  {error}
                  <SignInAgain state={{ signInRequired }} retry="publish again" />
                </AdminFeedback>
              )}
              <Button type="button" variant="secondary" slot="close" isDisabled={saving}>Cancel</Button>
              <Button type="submit" form={formId} name="intent" value="apply" variant="primary" isPending={saving} isDisabled={disabled}>
                {saving ? "Publishing…" : live ? "Publish changes" : "Publish article"}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
