"use client";

import { useId } from "react";
import { Checkbox, CheckboxGroup, Description, FieldError, InputGroup, Label, Radio, RadioGroup, TextField } from "@heroui/react";
import type { AdminTopic, RelatedGuideOption } from "@/lib/admin/articles";
import { articleAdditionalTopicsMax, articleKeywordMaxLength, articleKeywordsMax } from "@/lib/admin/validation";
import { audienceChoices, type ArticleAudience } from "@/lib/article-audience";
import AdminFeedback from "../admin-feedback";
import AdminSelect from "../admin-select";
import AutoGrowTextArea from "../auto-grow-text-area";
import { adminStyles as styles } from "../admin-styles";
import RelatedGuidesPicker from "./related-guides";

// Additional topics: HeroUI's checkbox, its whole row the label to tap.
const topicRow = "mt-0 w-full";
const topicLabelRow = `w-full ${styles.choice}`;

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
    <div className={`${styles.card} gap-4`}>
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
          <Label className={styles.legend}>Additional topics</Label>
          <div className="grid max-h-44 divide-y divide-kb-line overflow-y-auto rounded-lg border border-kb-line bg-background px-2.5 py-1">
            {topics.map((item) => (
              <Checkbox
                key={item.slug}
                value={item.slug}
                isDisabled={item.slug === topic || (extraTopics.length >= articleAdditionalTopicsMax && !extraTopics.includes(item.slug))}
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
        <Description className={styles.hint}>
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
        <Description className={styles.hint}>
          Other words people search for that the title doesn’t use, such as a product name, separated by commas.
          Search finds the article by them. Not shown to readers. Up to {articleKeywordsMax}, each up
          to {articleKeywordMaxLength} characters ({keywordCount} of {articleKeywordsMax}).
        </Description>
        {errors.keywords && <FieldError>{errors.keywords}</FieldError>}
      </TextField>

      {/* A label for readers, not access control, so the help text says the guide stays public. */}
      <RadioGroup
        name="audience"
        value={audience}
        onChange={(value) => onAudienceChange(value as ArticleAudience)}
        aria-describedby={`${audienceId}-hint${errors.audience ? ` ${audienceId}-error` : ""}`}
        className="grid min-w-0 gap-1"
      >
        <Label className={styles.legend}>Audience</Label>
        {audienceChoices.map((choice) => (
          <Radio key={choice.value} value={choice.value} className="mt-0">
            <Radio.Content className={styles.choice}>
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              {choice.label}
            </Radio.Content>
          </Radio>
        ))}
        <p id={`${audienceId}-hint`} className={styles.hint}>
          Who the guide is written for. Students only or Faculty and staff only adds a label by its title and
          lets readers filter lists. It’s only a label: the guide stays public, and everyone can still find and read it.
        </p>
        {errors.audience && <AdminFeedback id={`${audienceId}-error`} status="danger">{errors.audience}</AdminFeedback>}
      </RadioGroup>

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
