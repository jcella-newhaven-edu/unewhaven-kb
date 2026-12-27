"use client";

import { useActionState, useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type ReactNode } from "react";
import type { JSONContent } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { Button, Chip, Description, FieldError, Form, Input, InputGroup, Label, TextField } from "@heroui/react";
import Link from "next/link";
import { find } from "linkifyjs";
import { createArticle, updateArticle } from "@/lib/admin/actions";
import type { AdminArticle, AdminTopic, ArticleOwner } from "@/lib/admin/articles";
import { articleTableExtensions } from "@/components/article-extensions";
import { slugFromTitle } from "@/lib/admin/slug";
import { validHref } from "@/lib/admin/validation";
import SiteTime from "../site-time";
import AdminFeedback, { keepFormOnFailure, needsSignIn, SignInAgain } from "../admin-feedback";
import AdminSelect from "../admin-select";
import AutoGrowTextArea, { toSingleLine } from "../auto-grow-text-area";
import { adminStyles as styles } from "../admin-styles";
import DiscardDraft from "./discard-draft";
import DraftPreview from "./draft-preview";
import {
  EditorArticleAccordion,
  EditorArticleAccordionItem,
  EditorArticleAlert,
  EditorArticleImage,
  EditorArticleTab,
  EditorArticleTabs,
} from "./editor-nodes";
import FormattingToolbar from "./formatting-toolbar";
import {
  imageIgnoredMessage,
  imageRequest as requestImage,
  transferredFiles,
  type ImageRequest,
  type UploadNotice,
} from "./image-files";
import { MoveToTrash } from "./move-to-trash";
import PublishReview from "./publish-review";
import UnpublishArticle from "./unpublish";
import UnsavedChangesWarning from "../unsaved-changes";

type EditableArticle = Pick<AdminArticle, "slug" | "title" | "summary" | "topicSlug" | "topicSlugs" | "updatedToken" | "body">;
type ExistingArticle = EditableArticle & Pick<AdminArticle, "published" | "workingDraft" | "ownerId" | "reviewDueOn" | "reviewToken">;

const emptyDocument: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };
const saveMessages = new Map([
  ["1", "Article saved."],
  ["working-draft", "Working draft saved."],
  ["discarded-draft", "Working draft discarded."],
  ["published", "Article published."],
  ["unpublished", "Article unpublished."],
  ["restored", "Revision restored."],
]);
const saveNewArticle = keepFormOnFailure(createArticle);
const saveExistingArticle = keepFormOnFailure(updateArticle);
// From 58rem, on windows at least 40rem tall, the Publication card sticks under the site header.
// The strip above it, outside its border, is in the page colour. The bottom bar is hidden under
// exactly the same condition, so one of the two is always in view. Written out in full so
// Tailwind finds the classes.
const stickyPublication = [
  "min-[58rem]:[@media(min-height:40rem)]:sticky",
  "min-[58rem]:[@media(min-height:40rem)]:top-[calc(var(--kb-header-height)+1rem)]",
  "min-[58rem]:[@media(min-height:40rem)]:z-10",
  "min-[58rem]:[@media(min-height:40rem)]:before:absolute",
  "min-[58rem]:[@media(min-height:40rem)]:before:-inset-x-px",
  "min-[58rem]:[@media(min-height:40rem)]:before:bottom-[calc(100%+1px)]",
  "min-[58rem]:[@media(min-height:40rem)]:before:h-4",
  "min-[58rem]:[@media(min-height:40rem)]:before:bg-background",
].join(" ");
// While stuck, the card's contents are capped at the window height below the header, less a 1rem
// gap above and below and its 2px of border, and scroll inside it. The card can be taller than
// that: a long live title, a working draft with Discard and Unpublish, and a save error with
// Sign in again together come to about 640px in the 15-19rem column. Tabbing to a button below
// the fold then scrolls it into view inside the card, which a card that moves with the page
// can't do. The scroll area is inside the card so the strip above it isn't clipped.
const stuckPublicationContents = [
  "min-[58rem]:[@media(min-height:40rem)]:max-h-[calc(100dvh-var(--kb-header-height)-2rem-2px)]",
  "min-[58rem]:[@media(min-height:40rem)]:overflow-y-auto",
  "min-[58rem]:[@media(min-height:40rem)]:overscroll-contain",
  "min-[58rem]:[@media(min-height:40rem)]:rounded-[.8125rem]",
].join(" ");
const fieldHint = "text-[.8125rem] leading-[1.5] text-kb-muted";
const editorSurface = [
  "[&_.tiptap]:min-h-60 min-[58rem]:[&_.tiptap]:min-h-88 [&_.tiptap]:p-4 [&_.tiptap]:leading-[1.65] [&_.tiptap]:text-kb-heading [&_.tiptap]:[overflow-wrap:anywhere]",
  "[&_.tiptap:focus-visible]:-outline-offset-2 [&_.tiptap:focus-visible]:outline-2 [&_.tiptap:focus-visible]:outline-focus",
  "[&_:is(h2,h3)]:mt-4 [&_:is(h2,h3)]:mb-1.5 [&_:is(h2,h3)]:font-bold [&_:is(h2,h3)]:leading-[1.3] [&_h2]:text-[1.375rem] [&_h3]:text-lg",
  "[&_p+p]:mt-2 [&_:is(ul,ol)]:my-1.5 [&_:is(ul,ol)]:ps-6 [&_ul]:list-disc [&_ol]:list-decimal",
  "[&_blockquote]:border-s-[3px] [&_blockquote]:border-kb-line [&_blockquote]:ps-[.8rem]",
  "[&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-kb-panel [&_pre]:p-3 [&_a]:text-link [&_a]:underline",
  "[&_.tableWrapper]:my-3 [&_.tableWrapper]:overflow-x-auto [&_table]:w-full [&_table]:border-collapse",
  "[&_:is(th,td)]:min-w-24 [&_:is(th,td)]:border [&_:is(th,td)]:border-kb-line [&_:is(th,td)]:px-2.5 [&_:is(th,td)]:py-1.5 [&_:is(th,td)]:align-top",
  "[&_th]:bg-kb-panel [&_th]:text-left [&_th]:font-semibold [&_:is(th,td)_p+p]:mt-1 [&_.selectedCell]:bg-kb-highlight",
].join(" ");

// Typed and pasted text is checked by the link it becomes: help@newhaven.edu links to
// mailto:help@newhaven.edu and www.newhaven.edu to http://www.newhaven.edu.
function autolinkAccepted(text: string) {
  const links = find(text, { defaultProtocol: "http" });
  if (links.length !== 1 || links[0].value !== text || !validHref(links[0].href)) return false;
  // As TipTap does, leave bare names like localhost unlinked.
  return links[0].type === "email" || links[0].href !== `http://${text}` || new URL(links[0].href).hostname.includes(".");
}

// Pasted links the server wouldn't accept keep their text but lose the link.
function withoutRejectedLinks(html: string) {
  const pasted = new DOMParser().parseFromString(html, "text/html");
  const rejected = [...pasted.querySelectorAll("a[href]")].filter((link) => !validHref(link.getAttribute("href")?.trim()));
  if (!rejected.length) return html;
  for (const link of rejected) link.replaceWith(...link.childNodes);
  return pasted.body.innerHTML;
}

const extensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    link: {
      openOnClick: false,
      // Keep links to the ones the server accepts, so a tel: or relative link can't
      // block the save. TipTap passes both hrefs and typed text here.
      isAllowedUri: (url) => validHref(url.trim()) || autolinkAccepted(url),
      shouldAutoLink: autolinkAccepted,
    },
  }),
  EditorArticleImage,
  EditorArticleTabs,
  EditorArticleTab,
  EditorArticleAccordion,
  EditorArticleAccordionItem,
  EditorArticleAlert,
  ...articleTableExtensions,
];

// TipTap adds an empty paragraph after a final list, heading, or other block on the first
// transaction, even a focus. Add it up front so an untouched body doesn't count as changed.
function withTrailingParagraph(document: JSONContent): JSONContent {
  const content = document.content ?? [];
  return content.at(-1)?.type === "paragraph" ? document : { ...document, content: [...content, { type: "paragraph" }] };
}

function editorContent(article?: EditableArticle): JSONContent {
  if (!article) return emptyDocument;
  if (article.body?.type === "doc" && Array.isArray(article.body.content) && article.body.content.length) {
    return withTrailingParagraph(article.body);
  }
  return emptyDocument;
}

export default function AdminArticleForm({
  article,
  topics,
  owners,
  history,
  trash,
  saved,
}: {
  article?: ExistingArticle;
  topics: AdminTopic[];
  owners: ArticleOwner[];
  history?: ReactNode;
  /** Shows Move to trash, for administrators: the action checks too. */
  trash?: { draftToken: string };
  saved?: string;
}) {
  const [result, save, saving] = useActionState(article ? saveExistingArticle : saveNewArticle, {});
  const formId = useId();
  const extraTopicsId = `${formId}-extra-topics`;
  const bodyLabelId = `${formId}-body-label`;
  const settingsId = `${formId}-settings`;
  const reviewId = `${formId}-review`;
  const publicationId = `${formId}-publication`;
  const editable = article?.workingDraft ?? article;
  const [title, setTitle] = useState(editable?.title ?? "");
  const [summary, setSummary] = useState(editable?.summary ?? "");
  const [topic, setTopic] = useState(editable?.topicSlug ?? "");
  const [initialExtraTopics] = useState(() => editable?.topicSlugs?.filter((slug) => slug !== editable.topicSlug) ?? []);
  const [extraTopics, setExtraTopics] = useState(initialExtraTopics);
  const savedOwnerId = article?.ownerId ?? "";
  const savedReviewDueOn = article?.reviewDueOn ?? "";
  const [ownerId, setOwnerId] = useState(savedOwnerId);
  const [reviewDueOn, setReviewDueOn] = useState(savedReviewDueOn);
  const [slugOverride, setSlugOverride] = useState<string>();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  // The paste and drop handlers below are kept from the editor's first render, so they read this.
  const uploadingNow = useRef(false);
  const publicationCard = useRef<HTMLElement>(null);
  // How many pastes and drops came in while an image was uploading and were ignored. Each one
  // gives the notice a new id, so screen readers announce it again.
  const [imagesIgnored, setImagesIgnored] = useState(0);
  const changeUploading = useCallback((value: boolean) => {
    uploadingNow.current = value;
    setUploading(value);
    if (!value) setImagesIgnored(0);
  }, []);
  const [imageRequest, setImageRequest] = useState<ImageRequest | null>(null);
  const [body, setBody] = useState<JSONContent | null>(() => article ? null : emptyDocument);
  const [initialBody] = useState(() => editorContent(editable));
  const originalDocument = useRef<Editor["state"]["doc"] | null>(null);
  const [bodyChanged, setBodyChanged] = useState(false);
  const editor = useEditor({
    extensions,
    content: initialBody,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        "aria-labelledby": bodyLabelId,
        "aria-multiline": "true",
        role: "textbox",
        spellcheck: "true",
      },
      transformPastedHTML: withoutRejectedLinks,
      // Keep the cursor clear of the sticky site header, formatting toolbar and any link or image
      // panel open under it above, and the phone action bar below, when typing scrolls the page.
      scrollThreshold: { top: 192, right: 0, bottom: 112, left: 0 },
      scrollMargin: { top: 192, right: 5, bottom: 112, left: 5 },
      // A pasted or dropped image file opens the image panel, which asks for alt text before it
      // uploads the image and inserts it where it was pasted or dropped. While an image is
      // uploading, another one is ignored with a message: opening it would replace the panel and
      // cancel the upload.
      handlePaste: (view, event) => {
        const files = transferredFiles(event.clipboardData);
        if (!files) return false;
        if (uploadingNow.current) {
          setImagesIgnored((count) => count + 1);
          return true;
        }
        setImageRequest(requestImage(files, view.state.selection.to, "paste"));
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = moved ? null : transferredFiles(event.dataTransfer);
        if (!files) return false;
        if (uploadingNow.current) {
          setImagesIgnored((count) => count + 1);
          return true;
        }
        const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.to;
        setImageRequest(requestImage(files, position, "drop"));
        return true;
      },
    },
    onCreate: ({ editor }) => {
      originalDocument.current = editor.state.doc;
    },
    onUpdate: ({ editor }) => {
      setBody(editor.getJSON());
      setBodyChanged(!originalDocument.current?.eq(editor.state.doc));
    },
  });

  useEffect(() => {
    editor?.setEditable(!saving, false);
  }, [editor, saving]);

  const errors = result.fieldErrors ?? {};
  const saveError = result.error || (Object.keys(errors).length ? "Review the highlighted fields." : undefined);
  const savedMessage = saved === "restored" && article?.workingDraft
    ? "Revision restored as a working draft."
    : saved ? saveMessages.get(saved) : undefined;
  const topicsBySlug = new Map(topics.map((item) => [item.slug, item.title]));
  const slug = slugOverride ?? editable?.slug ?? slugFromTitle(title);
  const live = article?.published ? article : undefined;
  const liveDocument = useMemo(() => {
    if (!editor || !live) return null;
    try {
      return editor.schema.nodeFromJSON(editorContent(live));
    } catch {
      return null;
    }
  }, [editor, live]);
  const changesLiveBody = !!live && !!editor && !liveDocument?.eq(editor.state.doc);
  const workingDraft = article?.workingDraft;
  // Send the review settings only when they were changed here, so a review recorded
  // elsewhere doesn't block saving the content.
  const ownerChanged = ownerId !== savedOwnerId;
  const reviewDueOnChanged = reviewDueOn !== savedReviewDueOn;
  const reviewChanged = ownerChanged || reviewDueOnChanged;
  const actionsDisabled = !editor || !topics.length || saving || uploading;
  const hasUnsavedChanges = bodyChanged
    || title !== (editable?.title ?? "")
    || summary !== (editable?.summary ?? "")
    || topic !== (editable?.topicSlug ?? "")
    || slug !== (editable?.slug ?? "")
    || reviewChanged
    || extraTopics.length !== initialExtraTopics.length
    || extraTopics.some((candidate) => !initialExtraTopics.includes(candidate));

  function topicLabel({ title, parentSlug }: AdminTopic) {
    const parent = parentSlug ? topicsBySlug.get(parentSlug) : undefined;
    return parent ? `${parent} / ${title}` : title;
  }

  const topicOptions = topics.map((item) => ({ value: item.slug, label: topicLabel(item) }));
  const showSaved = !!savedMessage && !hasUnsavedChanges && !saving && !saveError;
  // The details stay in the Publication card, where the alert is announced; the bar says where.
  const barStatus = saveError ? "Not saved. The reason is in the Publication section." : showSaved ? savedMessage : undefined;
  // Shown in the Publication card and in the phone action bar.
  const saveButton = (
    <Button type="submit" name="intent" value="working-draft" variant="primary" isPending={saving} isDisabled={actionsDisabled}>
      {saving ? "Saving…" : live ? "Save working draft" : "Save draft"}
    </Button>
  );
  const publicationDetails = {
    title: title.trim(),
    summary: summary.trim(),
    slug: slug === article?.slug ? slug : slug.trim(),
    topicSlug: topic,
    topicSlugs: [topic, ...extraTopics],
  };

  // The cards after Publication scroll under it while it sticks. If focus moves into one of them
  // there, by Tab or to a field with an error, scroll the page so the control shows below it.
  function revealFocusedSetting(event: FocusEvent<HTMLElement>) {
    const card = publicationCard.current;
    const target = event.target;
    // Focus inside a popover is in a portal, outside the aside, and is left alone.
    if (!card || card.contains(target) || !event.currentTarget.contains(target)) return;
    if (getComputedStyle(card).position !== "sticky") return;
    const cardBottom = card.getBoundingClientRect().bottom;
    const { top } = target.getBoundingClientRect();
    if (top < cardBottom + 8) window.scrollBy({ top: top - cardBottom - 16 });
  }

  return (
    <Form
      id={formId}
      action={save}
      className="grid gap-5"
      aria-busy={saving}
      validationBehavior="aria"
      render={(props) => <form {...props} onResetCapture={(event) => event.preventDefault()} />}
    >
      {article && (
        <>
          <input type="hidden" name="originalSlug" value={article.slug} />
          <input type="hidden" name="updatedToken" value={article.updatedToken} />
          <input type="hidden" name="draftToken" value={workingDraft?.updatedToken ?? ""} />
          {reviewChanged && <input type="hidden" name="reviewToken" value={article.reviewToken} />}
        </>
      )}
      {body && <input type="hidden" name="body" value={JSON.stringify(body)} />}

      <fieldset
        className="grid min-w-0 grid-cols-1 items-start gap-5 min-[58rem]:grid-cols-[minmax(0,1fr)_minmax(15rem,19rem)]"
        disabled={saving}
      >
        <div className="grid min-w-0 gap-4.5 rounded-[.875rem] border border-kb-line bg-background p-[clamp(1rem,2.3vw,1.5rem)]">
          {/* A long title wraps onto more lines instead of scrolling out of sight. */}
          <TextField
            className={styles.field}
            name="title"
            value={title}
            onChange={(value) => setTitle(toSingleLine(value))}
            isRequired
            isInvalid={!!errors.title}
          >
            <Label>Title</Label>
            <AutoGrowTextArea singleLine fullWidth maxLength={160} className="min-h-12 text-lg font-[650]" />
            {errors.title && <FieldError>{errors.title}</FieldError>}
          </TextField>

          <TextField className={styles.field} name="summary" value={summary} onChange={setSummary} isInvalid={!!errors.summary}>
            <Label>Summary</Label>
            <AutoGrowTextArea fullWidth maxLength={500} className="min-h-15" />
            {errors.summary && <FieldError>{errors.summary}</FieldError>}
          </TextField>

          <BodyField
            editor={editor}
            labelId={bodyLabelId}
            error={errors.body}
            imageRequest={imageRequest}
            onImageRequestDone={() => setImageRequest(null)}
            onUploadChange={changeUploading}
            uploadNotice={imagesIgnored ? { id: imagesIgnored, message: imageIgnoredMessage } : undefined}
          />
        </div>

        {/* Publication comes first so Save and Publish are near the top. From 58rem, on windows
            tall enough for it, the Publication card stays in view while the body scrolls and the
            other cards scroll with the page under it. The aside stretches to the body's height so
            the card can stick all the way down, and a strip in the page colour hides the cards
            passing through the gap above it. */}
        <aside className="grid min-w-0 content-start gap-4 min-[58rem]:self-stretch" aria-labelledby={settingsId} onFocus={revealFocusedSetting}>
          <section
            ref={publicationCard}
            className={`min-w-0 rounded-[.875rem] border border-kb-line bg-kb-panel ${stickyPublication}`}
            aria-labelledby={publicationId}
          >
            <div data-kb-publication-contents="" className={`grid min-w-0 gap-3 p-4.5 ${stuckPublicationContents}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id={publicationId} className="text-[1.0625rem] font-bold tracking-[-.025em] text-kb-heading">Publication</h2>
                <Chip size="sm" variant="soft" color={live ? "success" : "default"}>
                  <Chip.Label>{live ? "Live" : "Private draft"}</Chip.Label>
                </Chip>
              </div>
              {live && (
                <div className="grid min-w-0 gap-0.5 text-sm wrap-anywhere">
                  <span className="font-semibold text-kb-heading">Live version</span>
                  <span className="text-kb-muted">{live.title}</span>
                  <Link href={`/articles/${encodeURIComponent(live.slug)}`} className={styles.backLink}>/articles/{live.slug}</Link>
                </div>
              )}
              {workingDraft ? (
                <div className="grid min-w-0 gap-0.5 text-sm">
                  <span className="font-semibold text-kb-heading">Editing the working draft</span>
                  <span className={fieldHint}>Saved <SiteTime date={workingDraft.updated} /></span>
                </div>
              ) : live && <p className={fieldHint}>Save a working draft to keep your edits private.</p>}
              {saveError && (
                <AdminFeedback status="danger">
                  {saveError}
                  <SignInAgain state={result} />
                </AdminFeedback>
              )}
              {showSaved && <AdminFeedback status="success">{savedMessage}</AdminFeedback>}
              <div className={styles.formActions}>
                {saveButton}
                <PublishReview
                  formId={formId}
                  current={publicationDetails}
                  body={body ?? initialBody}
                  live={live}
                  changesLiveBody={changesLiveBody}
                  topicOptions={topicOptions}
                  disabled={actionsDisabled}
                  saving={saving}
                  error={saveError}
                  signInRequired={needsSignIn(result)}
                  isOpen={reviewOpen}
                  onOpenChange={setReviewOpen}
                />
                <DraftPreview
                  title={title}
                  summary={summary}
                  body={body ?? initialBody}
                  isDisabled={!editor || saving || uploading}
                />
                <Link className={styles.backLink} href="/admin" prefetch={false}>Cancel</Link>
              </div>
              {(live || workingDraft) && (
                <div className="flex flex-wrap items-center gap-2 border-t border-kb-line pt-3">
                  {article && workingDraft && (
                    <DiscardDraft
                      slug={article.slug}
                      title={article.title}
                      published={article.published}
                      updatedToken={article.updatedToken}
                      draftToken={workingDraft.updatedToken}
                      hasUnsavedChanges={hasUnsavedChanges}
                      disabled={saving || uploading}
                    />
                  )}
                  {live && (
                    <UnpublishArticle
                      slug={live.slug}
                      title={live.title}
                      updatedToken={live.updatedToken}
                      draftToken={workingDraft?.updatedToken ?? ""}
                      hasUnsavedChanges={hasUnsavedChanges}
                      disabled={actionsDisabled}
                    />
                  )}
                </div>
              )}
            </div>
          </section>
          <div className="grid min-w-0 gap-4 rounded-[.875rem] border border-kb-line bg-kb-panel p-4.5">
            <h2 id={settingsId} className="text-[1.0625rem] font-bold tracking-[-.025em] text-kb-heading">Article settings</h2>
            <AdminSelect
              label="Primary topic"
              name="topicSlug"
              options={topicOptions}
              value={topic}
              onChange={(selected) => {
                setTopic(selected);
                setExtraTopics((slugs) => slugs.filter((candidate) => candidate !== selected));
              }}
              placeholder="Select a topic"
              error={errors.topicSlug}
              isRequired
              isDisabled={saving}
            />

            {topics.length > 1 && (
              <fieldset className="grid min-w-0 gap-1.5" aria-describedby={errors.additionalTopicSlug ? `${extraTopicsId}-error` : undefined}>
                <legend className="pb-1.5 text-sm font-[650] text-kb-heading">Additional topics</legend>
                <div className="grid max-h-44 divide-y divide-kb-line overflow-y-auto rounded-lg border border-kb-line bg-background px-2.5 py-1">
                  {topics.map((item) => (
                    <label
                      key={item.slug}
                      className="flex items-baseline gap-2 py-1.5 text-[.8125rem] leading-[1.4] text-kb-heading [overflow-wrap:anywhere] has-[:disabled]:text-kb-muted"
                    >
                      <input
                        className="flex-none accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                        type="checkbox"
                        name="additionalTopicSlug"
                        value={item.slug}
                        checked={extraTopics.includes(item.slug)}
                        disabled={item.slug === topic || (extraTopics.length >= 99 && !extraTopics.includes(item.slug))}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setExtraTopics((slugs) => checked ? [...slugs, item.slug] : slugs.filter((candidate) => candidate !== item.slug));
                        }}
                      />
                      <span>{topicLabel(item)}</span>
                    </label>
                  ))}
                </div>
                {errors.additionalTopicSlug && (
                  <AdminFeedback id={`${extraTopicsId}-error`} status="danger">{errors.additionalTopicSlug}</AdminFeedback>
                )}
              </fieldset>
            )}

            <TextField
              className={styles.field}
              name="slug"
              value={slug}
              onChange={setSlugOverride}
              isRequired
              isInvalid={!!errors.slug}
            >
              <Label>Article URL slug</Label>
              <InputGroup fullWidth className="min-w-0 max-w-full [&_input]:min-w-0 [&_input]:flex-1">
                <InputGroup.Prefix aria-hidden="true">/articles/</InputGroup.Prefix>
                <InputGroup.Input maxLength={96} autoCapitalize="none" autoComplete="off" spellCheck={false} />
              </InputGroup>
              <Description className={fieldHint}>
                Use lowercase letters, numbers, and hyphens.
                {live && " Publishing a new slug redirects the current public URL."}
              </Description>
              {errors.slug && <FieldError>{errors.slug}</FieldError>}
            </TextField>
          </div>
          <section className="grid min-w-0 gap-3 rounded-[.875rem] border border-kb-line bg-kb-panel p-4.5" aria-labelledby={reviewId}>
            <h2 id={reviewId} className="text-[1.0625rem] font-bold tracking-[-.025em] text-kb-heading">Review schedule</h2>
            <AdminSelect
              label="Review owner"
              name={ownerChanged ? "ownerId" : undefined}
              options={[{ value: "", label: "Unassigned" }, ...owners.map(({ id, name }) => ({ value: id, label: name }))]}
              value={ownerId}
              onChange={setOwnerId}
              error={errors.ownerId}
              isDisabled={saving}
            />
            <TextField
              className={styles.field}
              name={reviewDueOnChanged ? "reviewDueOn" : undefined}
              value={reviewDueOn}
              onChange={setReviewDueOn}
              isInvalid={!!errors.reviewDueOn}
            >
              <Label>Review due date</Label>
              <Input type="date" fullWidth />
              {errors.reviewDueOn && <FieldError>{errors.reviewDueOn}</FieldError>}
            </TextField>
            {errors.reviewToken && reviewChanged && (
              <div className="grid gap-2">
                <AdminFeedback status="warning">{errors.reviewToken}</AdminFeedback>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="justify-self-start"
                  isDisabled={saving}
                  onPress={() => {
                    setOwnerId(savedOwnerId);
                    setReviewDueOn(savedReviewDueOn);
                  }}
                >
                  Undo review changes
                </Button>
              </div>
            )}
          </section>
          {history}
          {article && trash && (
            <MoveToTrash
              slug={article.slug}
              title={article.title}
              updatedToken={article.updatedToken}
              draftToken={trash.draftToken}
              hasUnsavedChanges={hasUnsavedChanges}
            />
          )}
        </aside>
      </fieldset>
      {/* Below 58rem the Publication card is below the body, and on windows under 40rem tall it
          doesn't stick, so Save and Review and publish also sit in a bar along the bottom of the
          window. The bar is hidden only where the card sticks. It's last in the form, so once
          scrolled to the end it takes its own space and covers nothing. The buttons are the same ones as in
          the Publication card: one submits the form, the other opens the same review dialog. */}
      <div
        role="group"
        aria-label="Save and publish"
        data-kb-sticky-actions=""
        className="sticky bottom-0 z-20 -mx-8 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-kb-line bg-background/95 px-8 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur max-[48rem]:-mx-[.9375rem] max-[48rem]:px-[.9375rem] min-[58rem]:[@media(min-height:40rem)]:hidden"
      >
        {barStatus && <p className={`basis-full text-[.8125rem] ${saveError ? "font-semibold text-danger" : "text-kb-muted"}`}>{barStatus}</p>}
        {saveButton}
        <Button
          type="button"
          variant="secondary"
          aria-haspopup="dialog"
          aria-expanded={reviewOpen}
          isDisabled={actionsDisabled}
          onPress={() => setReviewOpen(true)}
        >
          Review and publish
        </Button>
      </div>
      <UnsavedChangesWarning active={hasUnsavedChanges} />
    </Form>
  );
}

function BodyField({
  editor,
  labelId,
  error,
  imageRequest,
  onImageRequestDone,
  onUploadChange,
  uploadNotice,
}: {
  editor: Editor | null;
  labelId: string;
  error?: string;
  imageRequest: ImageRequest | null;
  onImageRequestDone: () => void;
  onUploadChange: (uploading: boolean) => void;
  uploadNotice?: UploadNotice;
}) {
  const helpId = `${labelId}-help`;
  const errorId = `${labelId}-error`;
  useEffect(() => {
    if (!editor) return;
    const element = editor.view.dom;
    element.setAttribute("aria-describedby", error ? `${helpId} ${errorId}` : helpId);
    if (error) element.setAttribute("aria-invalid", "true");
    else element.removeAttribute("aria-invalid");
  }, [editor, error, errorId, helpId]);

  return (
    <div className={styles.field}>
      <span id={labelId}>Article body</span>
      <p id={helpId} className={fieldHint}>
        Use headings for sections and lists for steps. Paste or drop a screenshot to add it with alt text.
      </p>
      <div className={`${styles.editor} bg-background`}>
        {editor ? (
          <>
            <FormattingToolbar
              editor={editor}
              imageRequest={imageRequest}
              onImageRequestDone={onImageRequestDone}
              onUploadChange={onUploadChange}
              uploadNotice={uploadNotice}
            />
            <EditorContent editor={editor} className={editorSurface} />
          </>
        ) : <p className={styles.editorLoading} role="status">Loading editor…</p>}
      </div>
      {error && <AdminFeedback id={errorId} status="danger">{error}</AdminFeedback>}
    </div>
  );
}
