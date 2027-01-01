"use client";

import { useActionState, useCallback, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { EditorOptions, JSONContent } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { Button, FieldError, Form, Input, Label, TextField } from "@heroui/react";
import { CheckIcon } from "@heroicons/react/16/solid";
import Link from "next/link";
import { find } from "linkifyjs";
import { createArticle, updateArticle } from "@/lib/admin/article-actions";
import type { AdminArticle, AdminTopic, ArticleOwner, RelatedGuideOption } from "@/lib/admin/articles";
import { articleTemplate, articleTemplates, type ArticleTemplateId } from "@/lib/admin/article-templates";
import { isAwaitingReview } from "@/lib/admin/review-request";
import { topicLabels } from "@/lib/admin/topic-labels";
import { canPublish, type AdminRole } from "@/lib/admin/roles";
import { articleProse } from "@/components/article-prose";
import { editorTableExtensions } from "./editor-extensions";
import { slugFromTitle } from "@/lib/admin/slug";
import { splitArticleKeywords, validHref } from "@/lib/admin/validation";
import { defaultArticleAudience, type ArticleAudience } from "@/lib/article-audience";
import { formatCalendarDate } from "@/lib/date-format";
import { LastReviewedDetail } from "../last-reviewed";
import AdminFeedback, { keepFormOnFailure, needsSignIn, SignInAgain } from "../admin-feedback";
import AdminSelect from "../admin-select";
import AutoGrowTextArea, { toSingleLine } from "../auto-grow-text-area";
import ArticleSettings from "./article-settings";
import { adminStyles as styles } from "../admin-styles";
import DiscardDraft from "./discard-draft";
import DraftPreview from "./draft-preview";
import DuplicateArticle from "./duplicate-article";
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
import PublicationCard from "./publication-card";
import PublishReview, { reviewButtonLabel } from "./publish-review";
import { ReviewRequestBanner } from "./review-request";
import SaveBar from "./save-bar";
import UnpublishArticle from "./unpublish";
import { useFocusAfterFailedSave } from "../failed-save-focus";
import UnsavedChangesWarning, { startsFreshAfterLeaving } from "../unsaved-changes";

type EditableArticle = Pick<
  AdminArticle, "slug" | "title" | "summary" | "topicSlug" | "topicSlugs" | "updatedToken" | "body" | "keywords" | "relatedSlugs" | "audience"
>;
type ExistingArticle = EditableArticle & Pick<AdminArticle, "published" | "workingDraft" | "ownerId" | "reviewDueOn" | "reviewToken"> &
  Partial<Pick<AdminArticle, "reviewRequest" | "workingDraftMine" | "lastReviewedAt" | "lastReviewerName">>;

const emptyDocument: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };
const saveMessages = new Map([
  ["1", "Article saved."],
  ["working-draft", "Working draft saved."],
  ["discarded-draft", "Working draft discarded."],
  ["published", "Article published."],
  ["unpublished", "Article unpublished."],
  ["restored", "Revision restored."],
  ["submitted", "Submitted for review."],
  ["withdrawn", "Submission withdrawn."],
  ["returned", "Returned with your note."],
  ["duplicated", "Copy created as a private draft. Check its title, URL slug and content before it goes live."],
]);
const saveNewArticle = keepFormOnFailure(createArticle);
const saveExistingArticle = keepFormOnFailure(updateArticle);
// The body's own box and editing aids. Its text is styled like the article's (article-prose.ts),
// through each node's HTMLAttributes below.
const editorSurface = [
  articleProse.body,
  "[&_.tiptap]:min-h-60 lg:[&_.tiptap]:min-h-88 [&_.tiptap]:p-4 [&_.tiptap]:[overflow-wrap:anywhere] [&_.tiptap>:first-child]:mt-0",
  "[&_.tiptap:focus-visible]:-outline-offset-2 [&_.tiptap:focus-visible]:outline-2 [&_.tiptap:focus-visible]:outline-focus",
  // A control in the body that gets focus, such as an image's alt text or a Remove button, scrolls
  // clear of the sticky formatting toolbar as well as the site header: the page's top scroll padding
  // covers the header, and this margin the toolbar area FormattingToolbar measures.
  "[&_.tiptap_*]:scroll-mt-(--kb-editor-toolbar-height)",
  // Every cell edged, so empty cells can be seen and clicked into, and selected cells shaded.
  "[&_:is(th,td)]:border [&_:is(th,td)]:border-kb-line [&_th]:bg-kb-panel [&_.selectedCell]:bg-kb-highlight",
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
    paragraph: { HTMLAttributes: { class: articleProse.paragraph } },
    heading: { levels: [2, 3], HTMLAttributes: { class: articleProse.heading } },
    bulletList: { HTMLAttributes: { class: articleProse.bulletList } },
    orderedList: { HTMLAttributes: { class: articleProse.orderedList } },
    listItem: { HTMLAttributes: { class: articleProse.listItem } },
    blockquote: { HTMLAttributes: { class: articleProse.blockquote } },
    horizontalRule: { HTMLAttributes: { class: articleProse.rule } },
    codeBlock: { HTMLAttributes: { class: `${articleProse.codeBlock} ${articleProse.codeBlockSpacing}` } },
    code: { HTMLAttributes: { class: articleProse.code } },
    link: {
      HTMLAttributes: { class: articleProse.link },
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
  ...editorTableExtensions,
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

function AdminArticleForm({
  article,
  role,
  topics,
  owners,
  relatedOptions = [],
  history,
  canTrash = false,
  saved,
}: {
  article?: ExistingArticle;
  /** The signed-in person's role: student workers submit for review instead of publishing. */
  role: AdminRole;
  topics: AdminTopic[];
  owners: ArticleOwner[];
  /** The articles the related guides picker offers, and any already picked. */
  relatedOptions?: RelatedGuideOption[];
  history?: ReactNode;
  /** Shows Move to trash, for administrators: the action checks too. */
  canTrash?: boolean;
  saved?: string;
}) {
  const [result, save, saving] = useActionState(article ? saveExistingArticle : saveNewArticle, {});
  const form = useRef<HTMLFormElement>(null);
  useFocusAfterFailedSave(form, result);
  const publisher = canPublish(role);
  const reviewMode = publisher ? "publish" : "submit";
  const reviewRequest = article?.reviewRequest ?? null;
  const formId = useId();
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
  const savedKeywords = editable?.keywords ?? [];
  const [keywordsText, setKeywordsText] = useState(() => savedKeywords.join(", "));
  const keywords = splitArticleKeywords(keywordsText);
  const [savedRelatedSlugs] = useState(() => editable?.relatedSlugs ?? []);
  const [relatedSlugs, setRelatedSlugs] = useState(savedRelatedSlugs);
  const savedAudience = editable?.audience ?? defaultArticleAudience;
  const [audience, setAudience] = useState<ArticleAudience>(savedAudience);
  const savedOwnerId = article?.ownerId ?? "";
  const savedReviewDueOn = article?.reviewDueOn ?? "";
  // A new article has no review history to show.
  const lastReview = article
    ? { reviewedAt: article.lastReviewedAt ?? null, reviewerName: article.lastReviewerName ?? null }
    : null;
  const [ownerId, setOwnerId] = useState(savedOwnerId);
  const [reviewDueOn, setReviewDueOn] = useState(savedReviewDueOn);
  const [slugOverride, setSlugOverride] = useState<string>();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  // The paste and drop handlers below are made once, with the editor, so they read this.
  const uploadingNow = useRef(false);
  const publicationActions = useRef<HTMLDivElement>(null);
  // Whether the Publication card's Save button is wholly on screen. Until the observer below
  // reports, assume so: once the form is 58rem wide the card starts at the top of the page.
  const [cardSaveInView, setCardSaveInView] = useState(true);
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
  // The template a new article's body was last set to. Choosing one replaces the body, so it's
  // offered only while the body is untouched since then, or empty.
  const [templateId, setTemplateId] = useState<ArticleTemplateId>("blank");
  // TipTap sets the editor's options again whenever one of them is a new object, so editorProps is
  // made once: everything it reads is stable (an ID, a ref, state setters and module functions).
  const editorProps = useMemo<EditorOptions["editorProps"]>(() => ({
    attributes: {
      "aria-labelledby": bodyLabelId,
      "aria-multiline": "true",
      role: "textbox",
      spellcheck: "true",
    },
    transformPastedHTML: withoutRejectedLinks,
    // Keep the cursor clear of the sticky site header, formatting toolbar and any link or image
    // panel open under it above, and the action bar below, when typing scrolls the page.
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
  }), [bodyLabelId, setImageRequest, setImagesIgnored]);
  const editor = useEditor({
    extensions,
    content: initialBody,
    immediatelyRender: false,
    editorProps,
    onCreate: ({ editor }) => {
      const earlier = originalDocument.current;
      if (!earlier) {
        originalDocument.current = editor.state.doc;
        return;
      }
      // TipTap destroys the editor while Next.js keeps the page hidden, and makes a new one from
      // initialBody when it's shown again. The form's state is kept, so the new editor takes the
      // body the form will send, and the document changes are measured against, in its own schema.
      // Kept out of the undo history, so Undo can't put the new editor's starting body back.
      originalDocument.current = editor.schema.nodeFromJSON(earlier.toJSON());
      if (body) editor.chain().setMeta("addToHistory", false).setContent(body, { emitUpdate: false }).run();
    },
    onUpdate: ({ editor }) => {
      setBody(editor.getJSON());
      setBodyChanged(!originalDocument.current?.eq(editor.state.doc));
    },
  });

  useEffect(() => {
    editor?.setEditable(!saving, false);
  }, [editor, saving]);

  // Only the card's Save button is watched. Hiding the bottom bar while it's wholly on screen
  // means the bar never covers it, even at the bottom edge of the window. The part of the window
  // under the sticky site header doesn't count: the page's top scroll padding is the header's
  // height plus 1rem.
  useEffect(() => {
    const save = publicationActions.current?.querySelector("button[type=submit]");
    if (!save) return;
    const headerRoom = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const observer = new IntersectionObserver(
      ([entry]) => setCardSaveInView(entry.intersectionRatio > 0.99),
      { rootMargin: `-${headerRoom}px 0px 0px 0px`, threshold: [0, 1] },
    );
    observer.observe(save);
    return () => observer.disconnect();
  }, []);

  function applyTemplate(id: ArticleTemplateId) {
    if (!editor) return;
    editor.commands.setContent(withTrailingParagraph(articleTemplate(id).body));
    // Placeholder text isn't anyone's work, so a body that is still just the template doesn't
    // count as an unsaved change, and another template can replace it.
    originalDocument.current = editor.state.doc;
    setBodyChanged(false);
    setTemplateId(id);
  }

  const errors = result.fieldErrors ?? {};
  const saveError = result.error || (Object.keys(errors).length ? "Review the highlighted fields." : undefined);
  const savedMessage = saved === "restored" && article?.workingDraft
    ? "Revision restored as a working draft."
    : saved ? saveMessages.get(saved) : undefined;
  const labelsBySlug = topicLabels(topics);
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
    || keywords.join("\0") !== savedKeywords.join("\0")
    || relatedSlugs.join("\0") !== savedRelatedSlugs.join("\0")
    || audience !== savedAudience
    || extraTopics.length !== initialExtraTopics.length
    || extraTopics.some((candidate) => !initialExtraTopics.includes(candidate));

  function topicLabel({ slug, title }: AdminTopic) {
    return labelsBySlug.get(slug) ?? title;
  }

  const topicOptions = topics.map((item) => ({ value: item.slug, label: topicLabel(item) }));
  // Student workers can discard only a working draft they started and nobody else has saved; the
  // action checks too.
  const canDiscard = !!article && !!workingDraft && (publisher || !!article.workingDraftMine);
  const canUnpublish = !!live && publisher;
  const showSaved = !!savedMessage && !hasUnsavedChanges && !saving && !saveError;
  // The details stay in the Publication card, where the alert is announced; the bar says where.
  const barStatus = saveError ? "Not saved. The reason is in the Publication section." : showSaved ? savedMessage : undefined;
  // Shown in the Publication card and in the bottom action bar.
  const saveButton = (
    // Pending, not disabled, while saving, so focus can stay on it: see useFocusAfterFailedSave.
    <Button type="submit" name="intent" value="working-draft" variant="primary" isPending={saving} isDisabled={actionsDisabled && !saving}>
      {saving ? "Saving…" : live ? "Save working draft" : "Save draft"}
    </Button>
  );
  const publicationDetails = {
    title: title.trim(),
    summary: summary.trim(),
    slug: slug === article?.slug ? slug : slug.trim(),
    topicSlug: topic,
    topicSlugs: [topic, ...extraTopics],
    keywords,
    relatedSlugs,
    audience,
  };
  const relatedTitles = new Map(relatedOptions.map(({ slug, title }) => [slug, title]));

  return (
    <Form
      ref={form}
      id={formId}
      action={save}
      // A size container, so the body and its aside sit side by side only when the form itself has
      // the room (58rem, about 35rem for the body), wherever the admin menu is.
      className="@container/editor grid gap-5"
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
      {article && reviewRequest && (
        <ReviewRequestBanner
          request={reviewRequest}
          slug={article.slug}
          publisher={publisher}
          hasUnsavedChanges={hasUnsavedChanges}
          disabled={saving || uploading}
        />
      )}

      <fieldset
        className="grid min-w-0 grid-cols-1 items-start gap-5 @min-[58rem]/editor:grid-cols-[minmax(0,1fr)_minmax(15rem,19rem)]"
        disabled={saving}
      >
        <div className="grid min-w-0 gap-4.5 rounded-card border border-kb-line bg-background p-[clamp(1rem,2.3vw,1.5rem)]">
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
            <AutoGrowTextArea singleLine fullWidth maxLength={160} className="min-h-12 text-lg font-bold" />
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
            templates={article ? undefined : (
              <TemplatePicker
                // A body emptied by hand is blank again, whatever template it started from.
                current={bodyChanged && editor?.isEmpty ? "blank" : templateId}
                // An untouched template, or a body emptied by hand, can be replaced without losing work.
                replaceable={!bodyChanged || !!editor?.isEmpty}
                disabled={!editor || saving || uploading}
                onChoose={applyTemplate}
              />
            )}
          />
        </div>

        {/* Publication comes first so Save and Publish are near the top. Nothing in the aside
            sticks: a sticky card covered the cards scrolling under it, and a scroll area of the
            aside's own clipped them. Once the aside is beside the body, the bottom bar takes over
            Save and Review and publish when the card's Save button scrolls out of view. */}
        <aside className="grid min-w-0 content-start gap-4" aria-labelledby={settingsId}>
          <PublicationCard
            headingId={publicationId}
            live={live}
            workingDraftSaved={workingDraft?.updated}
            publisher={publisher}
            error={saveError && (
              <>
                {saveError}
                <SignInAgain state={result} />
              </>
            )}
            saved={showSaved ? savedMessage : undefined}
            actionsRef={publicationActions}
            save={saveButton}
            review={(
              <PublishReview
                formId={formId}
                current={publicationDetails}
                body={body ?? initialBody}
                live={live}
                changesLiveBody={changesLiveBody}
                topicOptions={topicOptions}
                relatedTitles={relatedTitles}
                disabled={actionsDisabled}
                saving={saving}
                error={saveError}
                signInRequired={needsSignIn(result)}
                isOpen={reviewOpen}
                onOpenChange={setReviewOpen}
                mode={reviewMode}
                returnable={publisher && article && reviewRequest && isAwaitingReview({ reviewRequest })
                  ? { slug: article.slug, token: reviewRequest.token, submitterName: reviewRequest.submitterName }
                  : undefined}
                hasUnsavedChanges={hasUnsavedChanges}
              />
            )}
            preview={(
              <DraftPreview
                title={title}
                summary={summary}
                audience={audience}
                body={body ?? initialBody}
                isDisabled={!editor || saving || uploading}
              />
            )}
            cancel={<Link className={styles.textAction} href="/admin" prefetch={false}>Cancel</Link>}
            more={article && (
              <>
                <DuplicateArticle
                  slug={article.slug}
                  title={article.title}
                  sourceTitle={editable?.title}
                  published={article.published}
                  updatedToken={article.updatedToken}
                  draftToken={workingDraft?.updatedToken ?? ""}
                  hasUnsavedChanges={hasUnsavedChanges}
                  disabled={saving || uploading}
                />
                {live && canUnpublish && (
                  <UnpublishArticle
                    slug={live.slug}
                    title={live.title}
                    updatedToken={live.updatedToken}
                    draftToken={workingDraft?.updatedToken ?? ""}
                    hasUnsavedChanges={hasUnsavedChanges}
                    disabled={actionsDisabled}
                  />
                )}
                {workingDraft && canDiscard && (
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
              </>
            )}
          />
          <ArticleSettings
            headingId={settingsId}
            topics={topics}
            topicOptions={topicOptions}
            topicLabel={topicLabel}
            topic={topic}
            onTopicChange={setTopic}
            extraTopics={extraTopics}
            onExtraTopicsChange={setExtraTopics}
            slug={slug}
            onSlugChange={setSlugOverride}
            live={!!live}
            keywordsText={keywordsText}
            keywordCount={keywords.length}
            onKeywordsChange={setKeywordsText}
            audience={audience}
            onAudienceChange={setAudience}
            relatedOptions={relatedOptions}
            selfSlug={article?.slug}
            relatedSlugs={relatedSlugs}
            onRelatedChange={setRelatedSlugs}
            errors={errors}
            saving={saving}
          />
          <section className={`${styles.card} gap-3`} aria-labelledby={reviewId}>
            <h2 id={reviewId} className={styles.sectionHeading}>Review schedule</h2>
            {publisher ? (
              <>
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
                  {/* As in Mark reviewed: without a max, a browser's date field takes a 5 or 6 digit year. */}
                  <Input type="date" max="9999-12-31" fullWidth />
                  {errors.reviewDueOn && <FieldError>{errors.reviewDueOn}</FieldError>}
                </TextField>
                {lastReview && (
                  <dl className="grid gap-2.5 text-sm">
                    <LastReviewedDetail {...lastReview} />
                  </dl>
                )}
                {errors.reviewToken && reviewChanged && (
                  <div className="grid gap-2">
                    <AdminFeedback status="warning">{errors.reviewToken}</AdminFeedback>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="justify-self-start touch:min-h-11"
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
              </>
            ) : (
              <ReadOnlyReviewSchedule
                owner={owners.find(({ id }) => id === savedOwnerId)?.name ?? null}
                dueOn={savedReviewDueOn}
                lastReview={lastReview}
              />
            )}
          </section>
          {history}
          {article && canTrash && (
            <MoveToTrash
              slug={article.slug}
              title={article.title}
              updatedToken={article.updatedToken}
              draftToken={workingDraft?.updatedToken ?? ""}
              hasUnsavedChanges={hasUnsavedChanges}
            />
          )}
        </aside>
      </fieldset>
      <SaveBar
        label={publisher ? "Save and publish" : "Save and submit for review"}
        status={barStatus}
        failed={!!saveError}
        saveButton={saveButton}
        reviewLabel={reviewButtonLabel(reviewMode)}
        reviewOpen={reviewOpen}
        onReview={() => setReviewOpen(true)}
        disabled={actionsDisabled}
        cardSaveInView={cardSaveInView}
      />
      <UnsavedChangesWarning active={hasUnsavedChanges} />
    </Form>
  );
}

export default startsFreshAfterLeaving(AdminArticleForm);

/** The review schedule as text, for student workers, who can't change it. */
function ReadOnlyReviewSchedule({ owner, dueOn, lastReview }: {
  owner: string | null;
  dueOn: string;
  lastReview: ComponentProps<typeof LastReviewedDetail> | null;
}) {
  return (
    <>
      <dl className="grid gap-2.5 text-sm">
        <div className="grid gap-0.5">
          <dt className="font-semibold text-kb-heading">Review owner</dt>
          <dd className="text-kb-heading wrap-anywhere">{owner ?? "Unassigned"}</dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="font-semibold text-kb-heading">Review due date</dt>
          <dd className="text-kb-heading">
            {dueOn ? <time dateTime={dueOn}>{formatCalendarDate(dueOn)}</time> : "Not set"}
          </dd>
        </div>
        {lastReview && <LastReviewedDetail {...lastReview} />}
      </dl>
      <p className={styles.hint}>Only editors and administrators can change the review schedule.</p>
    </>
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
  templates,
}: {
  editor: Editor | null;
  labelId: string;
  error?: string;
  imageRequest: ImageRequest | null;
  onImageRequestDone: () => void;
  onUploadChange: (uploading: boolean) => void;
  uploadNotice?: UploadNotice;
  /** The template picker, for a new article. */
  templates?: ReactNode;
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
      <p id={helpId} className={styles.hint}>
        Use headings for sections and lists for steps. Paste or drop a screenshot to add it with alt text.
      </p>
      {templates}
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

/**
 * A new article's choice of starting structure. Each button replaces the body with that template's
 * headings and placeholder text, and shows it pressed with a fill, bold text and a tick. Once the
 * body has been edited the buttons are disabled, so typed work is never replaced, and the hint says
 * how to choose again.
 */
function TemplatePicker({ current, replaceable, disabled, onChoose }: {
  current: ArticleTemplateId;
  /** Whether the body is still the template, or empty, so choosing another loses no work. */
  replaceable: boolean;
  disabled: boolean;
  onChoose: (id: ArticleTemplateId) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-hint`}>
      <span id={`${id}-label`} className="text-sm font-bold text-kb-heading">Start from a template</span>
      <div className="flex flex-wrap gap-1.5">
        {articleTemplates.map((template) => {
          const pressed = template.id === current;
          return (
            <Button
              key={template.id}
              type="button"
              size="sm"
              variant={pressed ? "secondary" : "outline"}
              aria-pressed={pressed}
              isDisabled={disabled || !replaceable}
              className={`touch:h-11 max-table:h-11 ${pressed ? "font-bold" : "font-medium"}`}
              onPress={() => onChoose(template.id)}
            >
              {pressed && <CheckIcon aria-hidden="true" className="size-4" />}
              {template.label}
            </Button>
          );
        })}
      </div>
      <p id={`${id}-hint`} className={styles.hint}>
        {replaceable
          ? "A template adds headings and placeholder text to the body for you to replace."
          : "To choose a template, clear the article body first. Templates replace the whole body."}
      </p>
    </div>
  );
}
