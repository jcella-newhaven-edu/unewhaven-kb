"use client";

import { useActionState, useRef, useState } from "react";
import { Button, Description, FieldError, Form, Input, Label, ListBox, Select, TextArea, TextField } from "@heroui/react";
import Link from "next/link";
import TopicIcon from "@/components/TopicIcon";
import type { ManagedTopic } from "@/lib/admin/topics";
import { topicHref } from "@/lib/browse-links";
import { createTopic, updateTopic } from "@/lib/admin/topic-actions";
import { slugFromTitle } from "@/lib/admin/slug";
import { topicDescriptionMax, topicSlugMax, topicTitleMax } from "@/lib/admin/topic-validation";
import { defaultTopicIcon, isTopicIcon, topicIconOptions } from "@/lib/topic-icons";
import { ActionError, keepFormOnFailure } from "../admin-feedback";
import AdminSelect from "../admin-select";
import { adminStyles as styles } from "../admin-styles";
import { useFocusAfterFailedSave } from "../failed-save-focus";
import UnsavedChangesWarning, { startsFreshAfterLeaving, useFreshAfterSave } from "../unsaved-changes";

const saveNewTopic = keepFormOnFailure(createTopic);
const saveExistingTopic = keepFormOnFailure(updateTopic);

function TopicForm({
  topic,
  parentTopics,
}: {
  topic?: ManagedTopic;
  parentTopics: Pick<ManagedTopic, "slug" | "title">[];
}) {
  const [result, save, saving] = useActionState(topic ? saveExistingTopic : saveNewTopic, {});
  const form = useRef<HTMLFormElement>(null);
  useFreshAfterSave(saving, result);
  useFocusAfterFailedSave(form, result);
  const initialIcon = isTopicIcon(topic?.icon) ? topic.icon : defaultTopicIcon;
  const [title, setTitle] = useState(topic?.title ?? "");
  const [slugOverride, setSlugOverride] = useState<string>();
  const [description, setDescription] = useState(topic?.description ?? "");
  const [icon, setIcon] = useState(initialIcon);
  const [parent, setParent] = useState(topic?.parentSlug ?? "");
  const [sortOrder, setSortOrder] = useState(String(topic?.sortOrder ?? 0));
  const hasUnsavedChanges = title !== (topic?.title ?? "")
    || (slugOverride !== undefined && slugOverride !== slugFromTitle(title))
    || description !== (topic?.description ?? "")
    || icon !== initialIcon
    || parent !== (topic?.parentSlug ?? "")
    || sortOrder !== String(topic?.sortOrder ?? 0);
  const errors = result.fieldErrors ?? {};
  const currentParent = topic?.parentSlug;
  const parentOptions = [
    { value: "", label: "None (top-level topic)" },
    ...parentTopics.map(({ slug, title }) => ({ value: slug, label: title })),
  ];
  if (currentParent && !parentTopics.some(({ slug }) => slug === currentParent)) {
    parentOptions.splice(1, 0, { value: currentParent, label: `${topic?.parentTitle || currentParent} (unavailable)` });
  }

  return (
    <Form
      ref={form}
      action={save}
      className={styles.form}
      aria-busy={saving}
      validationBehavior="aria"
      render={(props) => <form {...props} onResetCapture={(event) => event.preventDefault()} />}
    >
      <ActionError state={result} />
      {Object.keys(errors).length > 0 && !result.error && (
        <p className={styles.error} role="alert">Review the fields marked below.</p>
      )}
      {topic && (
        <>
          <input type="hidden" name="slug" value={topic.slug} />
          <input type="hidden" name="updatedToken" value={topic.updatedToken} />
        </>
      )}

      <fieldset className={styles.fields} disabled={saving}>
        <TextField className={styles.field} name="title" value={title} onChange={setTitle} isRequired isInvalid={!!errors.title}>
          <Label>Title</Label>
          <Input fullWidth maxLength={topicTitleMax} />
          {errors.title && <FieldError>{errors.title}</FieldError>}
        </TextField>

        {topic ? (
          <div className={styles.slug}>
            <span>Topic URL</span>
            <Link href={topicHref(topic.slug)}>/topics/{topic.slug}</Link>
          </div>
        ) : (
          <TextField
            className={styles.field}
            name="slug"
            value={slugOverride ?? slugFromTitle(title)}
            onChange={setSlugOverride}
            isRequired
            isInvalid={!!errors.slug}
          >
            <Label>URL slug</Label>
            <Input fullWidth maxLength={topicSlugMax} spellCheck={false} />
            {errors.slug && <FieldError>{errors.slug}</FieldError>}
          </TextField>
        )}

        <TextField
          className={styles.field}
          name="description"
          value={description}
          onChange={setDescription}
          isInvalid={!!errors.description}
        >
          <Label>Description</Label>
          <TextArea fullWidth rows={3} maxLength={topicDescriptionMax} />
          {errors.description && <FieldError>{errors.description}</FieldError>}
        </TextField>

        <Select
          className={styles.field}
          name="icon"
          value={icon}
          onChange={(value) => { if (isTopicIcon(value)) setIcon(value); }}
          isDisabled={saving}
          isInvalid={!!errors.icon}
          fullWidth
        >
          <Label>Icon</Label>
          <Select.Trigger>
            <Select.Value>
              <span className="flex items-center gap-2">
                <TopicIcon icon={icon} className="size-5 shrink-0 text-link" />
                {topicIconOptions.find(({ id }) => id === icon)?.label}
              </span>
            </Select.Value>
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox className="max-h-60 overflow-y-auto">
              {topicIconOptions.map(({ id, label }) => (
                <ListBox.Item key={id} id={id} textValue={label}>
                  <span className="flex items-center gap-2">
                    <TopicIcon icon={id} className="size-5 shrink-0" />
                    {label}
                  </span>
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
          {errors.icon && <FieldError>{errors.icon}</FieldError>}
        </Select>

        <div className={styles.fieldPair}>
          <AdminSelect
            label="Parent topic"
            name="parentSlug"
            options={parentOptions}
            value={parent}
            onChange={setParent}
            description={topic?.childCount ? "Move its subtopics before making this topic a subtopic." : undefined}
            error={errors.parentSlug}
            isDisabled={saving}
          />
          <TextField
            className={styles.field}
            name="sortOrder"
            value={sortOrder}
            onChange={setSortOrder}
            isRequired
            isInvalid={!!errors.sortOrder}
          >
            <Label>Sort order</Label>
            <Input fullWidth type="number" min={-2147483648} max={2147483647} step={1} />
            <Description>Lower numbers appear first among sibling topics.</Description>
            {errors.sortOrder && <FieldError>{errors.sortOrder}</FieldError>}
          </TextField>
        </div>
      </fieldset>

      <div className={styles.formActions}>
        {/* Pending, not disabled, while saving, so focus stays on it: see useFocusAfterFailedSave. */}
        <Button type="submit" variant="primary" isPending={saving}>
          {saving ? "Saving…" : topic ? "Save changes" : "Create topic"}
        </Button>
        <Link className={styles.textAction} href="/admin/topics" prefetch={false}>Cancel</Link>
      </div>
      <UnsavedChangesWarning active={hasUnsavedChanges} />
    </Form>
  );
}

export default startsFreshAfterLeaving(TopicForm);
