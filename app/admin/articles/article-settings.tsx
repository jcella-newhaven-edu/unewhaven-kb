"use client";

import { useId } from "react";
import { Checkbox, CheckboxGroup, Description, FieldError, InputGroup, Label, TextField } from "@heroui/react";
import type { AdminTopic, RelatedGuideOption } from "@/lib/admin/articles";
import { articleKeywordMaxLength, articleKeywordsMax } from "@/lib/admin/validation";
import { audienceChoices, type ArticleAudience } from "@/lib/article-audience";
import AdminFeedback from "../admin-feedback";
import AdminSelect from "../admin-select";
import AutoGrowTextArea from "../auto-grow-text-area";
import { adminStyles as styles } from "../admin-styles";
import RelatedGuidesPicker from "./related-guides";

/** A hint under a field in the editor's side cards. */
export const fieldHint = "text-sm leading-normal text-kb-muted";
/** A side card: Publication, Article settings and Review schedule. */
export const sideCard = "grid min-w-0 rounded-card border border-kb-line bg-kb-panel p-4.5";
// The Audience choices: 44px rows on phones and touch screens.
const choiceRow = "flex cursor-pointer items-center gap-2.5 justify-self-start rounded-lg py-1 text-sm text-kb-heading max-table:min-h-11 pointer-coarse:min-h-11 has-[:disabled]:cursor-default has-[:disabled]:text-kb-muted";
const choiceInput = "size-4 flex-none accent-accent kb-focus";
// Additional topics: HeroUI's checkbox, its whole row the label to tap, 44px tall on phones and
// touch screens like Audience's rows.
const topicRow = "mt-0 w-full";
const topicLabelRow = "w-full items-center gap-2 py-1.5 text-sm font-normal leading-snug text-kb-heading wrap-anywhere max-table:min-h-11 pointer-coarse:min-h-11";
const maxAdditionalTopics = 99;

type FieldErrors = Partial<Record<"topicSlug" | "additionalTopicSlug" | "slug" | "keywords" | "audience" | "relatedSlugs", string>>;

/** The editor's Article settings card: topics, URL slug, search keywords, audience and related guides. */
export default function ArticleSettings({
  headingId,
  topics,
  topicOptions,
  topicLabel,
  topic,
  onTopicChange,
  extraTopics,
  onExtraTopicsChange,
  slug,
  onSlugChange,
  live,
  keywordsText,
  keywordCount,
  onKeywordsChange,
  audience,
  onAudienceChange,
  relatedOptions,
  selfSlug,
  relatedSlugs,
  onRelatedChange,
  errors,
  saving,
}: {
  headingId: string;
  topics: AdminTopic[];
  topicOptions: { value: string; label: string }[];
  topicLabel: (topic: AdminTopic) => string;
  topic: string;
  onTopicChange: (slug: string) => void;
  extraTopics: string[];
  onExtraTopicsChange: (slugs: string[]) => void;
  slug: string;
  onSlugChange: (slug: string) => void;
  /** Whether the article is live, so a new slug redirects its public URL. */
  live: boolean;
  keywordsText: string;
  keywordCount: number;
  onKeywordsChange: (text: string) => void;
  audience: ArticleAudience;
  onAudienceChange: (audience: ArticleAudience) => void;
  relatedOptions: RelatedGuideOption[];
  selfSlug?: string;
  relatedSlugs: string[];
  onRelatedChange: (slugs: string[]) => void;
  errors: FieldErrors;
  saving: boolean;
}) {
  const id = useId();
  const extraTopicsId = `${id}-extra-topics`;
  const audienceId = `${id}-audience`;

  return (
    <div className={`${sideCard} gap-4`}>
      <h2 id={headingId} className={styles.sectionHeading}>Article settings</h2>
      <AdminSelect
        label="Primary topic"
        name="topicSlug"
        options={topicOptions}
        value={topic}
        onChange={(selected) => {
          onTopicChange(selected);
          onExtraTopicsChange(extraTopics.filter((candidate) => candidate !== selected));
        }}
        placeholder="Select a topic"
        error={errors.topicSlug}
        isRequired
        isDisabled={saving}
      />

      {/* HeroUI's checkboxes, which submit one additionalTopicSlug per topic ticked. The primary
          topic can't also be an additional one. */}
      {topics.length > 1 && (
        <CheckboxGroup
          name="additionalTopicSlug"
          value={extraTopics}
          onChange={onExtraTopicsChange}
          isDisabled={saving}
          isInvalid={!!errors.additionalTopicSlug}
          aria-describedby={errors.additionalTopicSlug ? `${extraTopicsId}-error` : undefined}
          className="grid min-w-0 gap-1.5"
        >
          <Label className="pb-1.5 text-sm font-bold text-kb-heading">Additional topics</Label>
          <div className="grid max-h-44 divide-y divide-kb-line overflow-y-auto rounded-lg border border-kb-line bg-background px-2.5 py-1">
            {topics.map((item) => (
              <Checkbox
                key={item.slug}
                value={item.slug}
                isDisabled={item.slug === topic || (extraTopics.length >= maxAdditionalTopics && !extraTopics.includes(item.slug))}
                className={topicRow}
              >
                <Checkbox.Content className={topicLabelRow}>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  {topicLabel(item)}
                </Checkbox.Content>
              </Checkbox>
            ))}
          </div>
          {errors.additionalTopicSlug && (
            <AdminFeedback id={`${extraTopicsId}-error`} status="danger">{errors.additionalTopicSlug}</AdminFeedback>
          )}
        </CheckboxGroup>
      )}

      <TextField
        className={styles.field}
        name="slug"
        value={slug}
        onChange={onSlugChange}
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

      {/* A text area, so Enter adds a line, which also separates keywords, instead of saving the
          draft. */}
      <TextField
        className={styles.field}
        name="keywords"
        value={keywordsText}
        onChange={onKeywordsChange}
        isInvalid={!!errors.keywords}
      >
        <Label>Search keywords</Label>
        <AutoGrowTextArea fullWidth maxLength={2000} autoCapitalize="none" className="min-h-12" />
        <Description className={fieldHint}>
          Other words people search for that the title doesn’t use, such as a product name, separated by commas.
          Search finds the article by them. Not shown to readers. Up to {articleKeywordsMax}, each up
          to {articleKeywordMaxLength} characters ({keywordCount} of {articleKeywordsMax}).
        </Description>
        {errors.keywords && <FieldError>{errors.keywords}</FieldError>}
      </TextField>

      {/* A label for readers, not access control, so the help text says the guide stays public. */}
      <fieldset
        className="grid min-w-0 gap-1"
        aria-describedby={`${audienceId}-hint${errors.audience ? ` ${audienceId}-error` : ""}`}
      >
        <legend className="pb-1.5 text-sm font-bold text-kb-heading">Audience</legend>
        {audienceChoices.map((choice) => (
          <label key={choice.value} className={choiceRow}>
            <input
              type="radio"
              name="audience"
              value={choice.value}
              checked={audience === choice.value}
              onChange={() => onAudienceChange(choice.value)}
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
        selfSlug={selfSlug}
        value={relatedSlugs}
        onChange={onRelatedChange}
        error={errors.relatedSlugs}
        disabled={saving}
      />
    </div>
  );
}
