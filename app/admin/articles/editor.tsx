"use client";

import { useActionState, useCallback, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { JSONContent } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { Button, Chip, Description, FieldError, Form, Input, InputGroup, Label, TextField } from "@heroui/react";
import { CheckIcon } from "@heroicons/react/16/solid";
import Link from "next/link";
import { find } from "linkifyjs";
import { createArticle, updateArticle } from "@/lib/admin/article-actions";
import type { AdminArticle, AdminTopic, ArticleOwner, RelatedGuideOption } from "@/lib/admin/articles";
import { articleTemplate, articleTemplates, type ArticleTemplateId } from "@/lib/admin/article-templates";
import { isAwaitingReview } from "@/lib/admin/review-request";
import { canPublish, type AdminRole } from "@/lib/admin/roles";
import { articleTableExtensions } from "./editor-extensions";
import { slugFromTitle } from "@/lib/admin/slug";
import { articleKeywordMaxLength, articleKeywordsMax, splitArticleKeywords, validHref } from "@/lib/admin/validation";
import { audienceChoices, defaultArticleAudience, type ArticleAudience } from "@/lib/article-audience";
import { shortDate } from "@/lib/date-format";
import SiteTime from "../site-time";
import { LastReviewedDetail } from "../last-reviewed";
import AdminFeedback, { keepFormOnFailure, needsSignIn, SignInAgain } from "../admin-feedback";
import AdminSelect from "../admin-select";
import AutoGrowTextArea, { toSingleLine } from "../auto-grow-text-area";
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
import PublishReview, { reviewButtonLabel } from "./publish-review";
import RelatedGuidesPicker from "./related-guides";
import { ReviewRequestBanner } from "./review-request";
import UnpublishArticle from "./unpublish";
import UnsavedChangesWarning from "../unsaved-changes";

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
const fieldHint = "text-[.8125rem] leading-[1.5] text-kb-muted";
// The Audience choices: 44px rows on phones and touch screens.
const choiceRow = "flex cursor-pointer items-center gap-2.5 justify-self-start rounded-lg py-1 text-sm text-kb-heading max-[52rem]:min-h-11 pointer-coarse:min-h-11 has-[:disabled]:cursor-default has-[:disabled]:text-kb-muted";
const choiceInput = "size-4 flex-none accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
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
  role,
  topics,
  owners,
  relatedOptions = [],
  history,
  trash,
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
  trash?: { draftToken: string };
  saved?: string;
}) {
  const [result, save, saving] = useActionState(article ? saveExistingArticle : saveNewArticle, {});
  const publisher = canPublish(role);
  const reviewMode = publisher ? "publish" : "submit";
  const reviewRequest = article?.reviewRequest ?? null;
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
  const savedKeywords = editable?.keywords ?? [];
  const [keywordsText, setKeywordsText] = useState(() => savedKeywords.join(", "));
  const keywords = splitArticleKeywords(keywordsText);
  const [savedRelatedSlugs] = useState(() => editable?.relatedSlugs ?? []);
  const [relatedSlugs, setRelatedSlugs] = useState(savedRelatedSlugs);
  const savedAudience = editable?.audience ?? defaultArticleAudience;
  const [audience, setAudience] = useState<ArticleAudience>(savedAudience);
  const audienceId = `${formId}-audience`;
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
  // The paste and drop handlers below are kept from the editor's first render, so they read this.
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
    || keywords.join("\0") !== savedKeywords.join("\0")
    || relatedSlugs.join("\0") !== savedRelatedSlugs.join("\0")
    || audience !== savedAudience
    || extraTopics.length !== initialExtraTopics.length
    || extraTopics.some((candidate) => !initialExtraTopics.includes(candidate));

  function topicLabel({ title, parentSlug }: AdminTopic) {
    const parent = parentSlug ? topicsBySlug.get(parentSlug) : undefined;
    return parent ? `${parent} / ${title}` : title;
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
    keywords,
    relatedSlugs,
    audience,
  };
  const relatedTitles = new Map(relatedOptions.map(({ slug, title }) => [slug, title]));

  return (
    <Form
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
          <section
            className="grid min-w-0 gap-3 rounded-[.875rem] border border-kb-line bg-kb-panel p-4.5"
            aria-labelledby={publicationId}
          >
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
            {!publisher && (
              <p className={fieldHint}>
                Student workers can’t publish. Submit your changes for review, and an editor or administrator publishes them.
              </p>
            )}
            {saveError && (
              <AdminFeedback status="danger">
                {saveError}
                <SignInAgain state={result} />
              </AdminFeedback>
            )}
            {showSaved && <AdminFeedback status="success">{savedMessage}</AdminFeedback>}
            <div ref={publicationActions} className={styles.formActions}>
              {saveButton}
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
              <DraftPreview
                title={title}
                summary={summary}
                audience={audience}
                body={body ?? initialBody}
                isDisabled={!editor || saving || uploading}
              />
              <Link className={styles.backLink} href="/admin" prefetch={false}>Cancel</Link>
            </div>
            {article && (
              <div className="flex flex-wrap items-center gap-2 border-t border-kb-line pt-3">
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
              </div>
            )}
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

            {/* A text area, so Enter adds a line, which also separates keywords, instead of
                saving the draft. */}
            <TextField
              className={styles.field}
              name="keywords"
              value={keywordsText}
              onChange={setKeywordsText}
              isInvalid={!!errors.keywords}
            >
              <Label>Search keywords</Label>
              <AutoGrowTextArea fullWidth maxLength={2000} autoCapitalize="none" className="min-h-12" />
              <Description className={fieldHint}>
                Other words people search for that the title doesn’t use, such as a product name, separated by commas.
                Search finds the article by them. Not shown to readers. Up to {articleKeywordsMax}, each up
                to {articleKeywordMaxLength} characters ({keywords.length} of {articleKeywordsMax}).
              </Description>
              {errors.keywords && <FieldError>{errors.keywords}</FieldError>}
            </TextField>

            {/* A label for readers, not access control, so the help text says the guide stays public. */}
            <fieldset
              className="grid min-w-0 gap-1"
              aria-describedby={`${audienceId}-hint${errors.audience ? ` ${audienceId}-error` : ""}`}
            >
              <legend className="pb-1.5 text-sm font-[650] text-kb-heading">Audience</legend>
              {audienceChoices.map((choice) => (
                <label key={choice.value} className={choiceRow}>
                  <input
                    type="radio"
                    name="audience"
                    value={choice.value}
                    checked={audience === choice.value}
                    onChange={() => setAudience(choice.value)}
                    className={choiceInput}
                  />
                  <span>{choice.label}</span>
                </label>
              ))}
              <p id={`${audienceId}-hint`} className={fieldHint}>
                Who the guide is written for. Students only or Faculty and staff only adds a label by its title and
                lets readers filter lists. It’s only a label: the guide stays public, and everyone can still find and read it.
              </p>
              {errors.audience && <AdminFeedback id={`${audienceId}-error`} status="danger">{errors.audience}</AdminFeedback>}
            </fieldset>

            <RelatedGuidesPicker
              options={relatedOptions}
              selfSlug={article?.slug}
              value={relatedSlugs}
              onChange={setRelatedSlugs}
              error={errors.relatedSlugs}
              disabled={saving}
            />
          </div>
          <section className="grid min-w-0 gap-3 rounded-[.875rem] border border-kb-line bg-kb-panel p-4.5" aria-labelledby={reviewId}>
            <h2 id={reviewId} className="text-[1.0625rem] font-bold tracking-[-.025em] text-kb-heading">Review schedule</h2>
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
                  <Input type="date" fullWidth />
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
      {/* Save and Review and publish also sit in a bar along the bottom of the window: in a form
          narrower than 58rem the Publication card is below the body, and in a wider one it's beside
          the body and scrolls away with the page. There the bar is hidden while the card's Save
          button is wholly on screen, so the same buttons don't show twice, unless focus is in the
          bar or the review dialog is open: focus moves into the dialog, and when it closes it goes
          back to the button that opened it, which must still be shown or focus would fall to the
          page. It's last in the form, so once
          scrolled to the end it takes its own space and covers nothing. The buttons are the same
          ones as in the Publication card: one submits the form, the other opens the same review
          dialog. It reaches out to the window's edges, except from 64rem, where the admin menu is
          to the left: there it spans the page's column exactly, clear of the menu, with its
          buttons lined up with the page's left edge. */}
      <div
        role="group"
        aria-label={publisher ? "Save and publish" : "Save and submit for review"}
        data-kb-sticky-actions=""
        data-card-save-in-view={(cardSaveInView && !reviewOpen) || undefined}
        className="sticky bottom-0 z-20 -mx-8 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-kb-line bg-background/95 px-8 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur max-[48rem]:-mx-[.9375rem] max-[48rem]:px-[.9375rem] @min-[58rem]/editor:data-card-save-in-view:not-focus-within:hidden min-[64rem]:mx-0 min-[64rem]:px-0"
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
          {reviewButtonLabel(reviewMode)}
        </Button>
      </div>
      <UnsavedChangesWarning active={hasUnsavedChanges} />
    </Form>
  );
}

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
            {dueOn ? <time dateTime={dueOn}>{shortDate.format(new Date(dueOn))}</time> : "Not set"}
          </dd>
        </div>
        {lastReview && <LastReviewedDetail {...lastReview} />}
      </dl>
      <p className={fieldHint}>Only editors and administrators can change the review schedule.</p>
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
      <p id={helpId} className={fieldHint}>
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
      <span id={`${id}-label`} className="text-sm font-[650] text-kb-heading">Start from a template</span>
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
              className={`max-[52rem]:h-11 ${pressed ? "font-bold" : "font-medium"}`}
              onPress={() => onChoose(template.id)}
            >
              {pressed && <CheckIcon aria-hidden="true" className="size-4" />}
              {template.label}
            </Button>
          );
        })}
      </div>
      <p id={`${id}-hint`} className={fieldHint}>
        {replaceable
          ? "A template adds headings and placeholder text to the body for you to replace."
          : "To choose a template, clear the article body first. Templates replace the whole body."}
      </p>
    </div>
  );
}
