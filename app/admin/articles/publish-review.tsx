"use client";

import { Button, Disclosure, Modal } from "@heroui/react";
import { ArrowUturnLeftIcon } from "@heroicons/react/20/solid";
import type { JSONContent } from "@tiptap/core";
import { useId, useState } from "react";
import { articleProse } from "@/components/article-prose";
import { audienceName, type ArticleAudience } from "@/lib/article-audience";
import { guideHref } from "@/lib/browse-links";
import AdminFeedback, { SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";
import { IconTooltip } from "../icon-tooltip";
import { DraftPreviewContent, PreviewDialogBody } from "./draft-preview";
import { relatedGuideTitles } from "./related-guides";
import { ReturnReviewForm } from "./review-request";

type ArticleDetails = {
  title: string;
  summary: string;
  slug: string;
  topicSlug: string;
  topicSlugs: string[];
  keywords: string[];
  relatedSlugs: string[];
  audience: ArticleAudience;
};

function PublicationComparison({ current, live, topicOptions, relatedTitles }: {
  current: ArticleDetails;
  live?: ArticleDetails;
  topicOptions: { value: string; label: string }[];
  relatedTitles: ReadonlyMap<string, string>;
}) {
  const topicLabels = new Map(topicOptions.map(({ value, label }) => [value, label]));
  const labelForTopic = (slug: string) => topicLabels.get(slug) ?? slug;
  const additionalTopics = (article: ArticleDetails) => article.topicSlugs.filter((slug) => slug !== article.topicSlug).sort();
  const url = (slug: string) => slug ? guideHref(slug) : "";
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
    // Readers never see the keywords, but publishing changes what search finds the article by.
    {
      label: "Search keywords (not shown to readers)",
      before: live?.keywords.join(", "),
      after: current.keywords.join(", "),
    },
    // In order, since readers see them in this order. With none, the page lists guides from the same topic.
    {
      label: "Related guides",
      before: live && relatedGuideTitles(live.relatedSlugs, relatedTitles),
      after: relatedGuideTitles(current.relatedSlugs, relatedTitles),
    },
    // A label readers see by the title; the guide stays public whatever it says.
    { label: "Audience", before: live && audienceName(live.audience), after: audienceName(current.audience) },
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
      ) : <p className="text-sm text-kb-muted">The title, summary, URL, topics, search keywords, related guides, and audience match the live version.</p>}
    </section>
  );
}

function LiveArticlePreview({ article }: { article: ArticleDetails & { body: JSONContent } }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <Disclosure isExpanded={expanded} onExpandedChange={setExpanded} className={`rounded-lg border border-kb-line ${articleProse.panel}`}>
      <Disclosure.Heading level={4}>
        <Disclosure.Trigger type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-semibold text-kb-heading hover:bg-kb-hover">
          Live article preview
          <Disclosure.Indicator aria-hidden="true" />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        {expanded && (
          <Disclosure.Body className="p-2">
            <DraftPreviewContent title={article.title} summary={article.summary} body={article.body} audience={article.audience} />
          </Disclosure.Body>
        )}
      </Disclosure.Content>
    </Disclosure>
  );
}

/** What the dialog ends in: publishing, or for student workers, submitting for review. */
export type ReviewMode = "publish" | "submit";

/** A submission awaiting review, which editors and administrators can return with a note. */
export type ReturnableRequest = { slug: string; token: string; submitterName: string | null };

export function reviewButtonLabel(mode: ReviewMode) {
  return mode === "submit" ? "Submit for review" : "Review and publish";
}

export default function PublishReview({
  formId,
  current,
  body,
  live,
  changesLiveBody,
  topicOptions,
  relatedTitles = new Map(),
  disabled,
  saving,
  error,
  signInRequired = false,
  isOpen,
  onOpenChange,
  mode = "publish",
  returnable,
  hasUnsavedChanges = false,
}: {
  formId: string;
  current: ArticleDetails;
  body: JSONContent;
  live?: ArticleDetails & { body: JSONContent };
  changesLiveBody: boolean;
  topicOptions: { value: string; label: string }[];
  /** Titles of the articles the related guides can name, by slug. */
  relatedTitles?: ReadonlyMap<string, string>;
  disabled: boolean;
  saving: boolean;
  error?: string;
  signInRequired?: boolean;
  /** Lets the editor open the same dialog from its phone action bar. */
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  mode?: ReviewMode;
  /** Shows Return with note, for editors and administrators reviewing a submission. */
  returnable?: ReturnableRequest;
  hasUnsavedChanges?: boolean;
}) {
  const returnFormId = useId();
  // Whether the dialog shows the Return with note form instead of the publication review.
  const [returning, setReturning] = useState(false);
  const [returnPending, setReturnPending] = useState(false);
  const [note, setNote] = useState("");
  const submits = mode === "submit";
  const busy = saving || returnPending;
  const showReturn = returning && !!returnable;
  const heading = showReturn ? "Return with note" : reviewButtonLabel(mode);

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          setReturning(false);
          setNote("");
        }
        onOpenChange?.(open);
      }}
    >
      <Button type="button" variant="secondary" isDisabled={disabled}>{reviewButtonLabel(mode)}</Button>
      <Modal.Backdrop isDismissable={!busy} isKeyboardDismissDisabled={busy}>
        <Modal.Container scroll="inside" size="lg">
          <Modal.Dialog className="max-w-[54rem] border border-kb-line bg-background" aria-busy={busy}>
            <Modal.Header className="border-b border-kb-line">
              <Modal.Heading className={adminStyles.dialogHeading}>{heading}</Modal.Heading>
              <IconTooltip label="Close">
                <Modal.CloseTrigger aria-label={submits ? "Close review" : "Close publication review"} isDisabled={busy} />
              </IconTooltip>
            </Modal.Header>
            <PreviewDialogBody label={heading} className="grid min-w-0 gap-5">
              {showReturn ? (
                <ReturnReviewForm
                  id={returnFormId}
                  slug={returnable.slug}
                  token={returnable.token}
                  submitterName={returnable.submitterName}
                  note={note}
                  onNoteChange={setNote}
                  hasUnsavedChanges={hasUnsavedChanges}
                  onPendingChange={setReturnPending}
                />
              ) : (
                <>
                  <p className="text-sm text-kb-muted">
                    {submits
                      ? "An editor or administrator checks the version shown below before it’s published. Submitting saves your changes first, and you can keep editing while you wait."
                      : "Publishing makes the version shown below public."}
                  </p>
                  <PublicationComparison current={current} live={live} topicOptions={topicOptions} relatedTitles={relatedTitles} />
                  <section className="grid min-w-0 gap-3 border-t border-kb-line pt-4" aria-label="Article preview">
                    <h3 className="font-semibold text-kb-heading">{live && changesLiveBody ? "Proposed article preview" : "Article preview"}</h3>
                    {live && changesLiveBody && <LiveArticlePreview article={live} />}
                    <DraftPreviewContent title={current.title} summary={current.summary} body={body} audience={current.audience} />
                  </section>
                </>
              )}
            </PreviewDialogBody>
            <Modal.Footer className="flex-wrap border-t border-kb-line">
              {error && !showReturn && (
                <AdminFeedback status="danger" className="basis-full">
                  {error}
                  <SignInAgain state={{ signInRequired }} retry={submits ? "submit again" : "publish again"} />
                </AdminFeedback>
              )}
              {showReturn ? (
                <>
                  <Button type="button" variant="secondary" onPress={() => setReturning(false)} isDisabled={busy}>Back to review</Button>
                  {/* Waits for a note: a press on the review's Return with note can land here as the
                      view changes, and an empty note would only come back with an error. */}
                  <Button type="submit" form={returnFormId} variant="primary" isPending={returnPending} isDisabled={busy || !note.trim()}>
                    {returnPending ? "Returning…" : "Return with note"}
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" variant="secondary" slot="close" isDisabled={busy}>Cancel</Button>
                  {returnable && (
                    <Button type="button" variant="secondary" onPress={() => setReturning(true)} isDisabled={busy}>
                      <ArrowUturnLeftIcon aria-hidden="true" className="size-4" />
                      Return with note
                    </Button>
                  )}
                  <Button
                    type="submit"
                    form={formId}
                    name="intent"
                    value={submits ? "submit-review" : "apply"}
                    variant="primary"
                    isPending={saving}
                    // Pending, not disabled, while saving: a disabled button drops focus to the page
                    // behind the dialog, so a refusal, such as template text left in the body, would
                    // be announced with focus nowhere. Pending keeps it here and ignores presses.
                    isDisabled={disabled && !saving}
                  >
                    {submits
                      ? saving ? "Submitting…" : "Submit for review"
                      : saving ? "Publishing…" : live ? "Publish changes" : "Publish article"}
                  </Button>
                </>
              )}
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
