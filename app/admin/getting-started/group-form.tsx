"use client";

import { useActionState, useId, useRef, useState } from "react";
import Link from "next/link";
import { Button, Checkbox, Description, FieldError, Form, Input, InputGroup, Label, Radio, RadioGroup, TextArea, TextField } from "@heroui/react";
import type { RelatedGuideOption } from "@/lib/admin/articles";
import { createGettingStartedGroup, updateGettingStartedGroup } from "@/lib/admin/getting-started-actions";
import { slugFromTitle } from "@/lib/admin/slug";
import {
  GETTING_STARTED_GUIDES_MAX,
  GETTING_STARTED_INTRO_MAX,
  GETTING_STARTED_SLUG_MAX,
  GETTING_STARTED_TITLE_MAX,
  GETTING_STARTED_URL_MAX,
  gettingStartedHref,
  type GettingStartedKind,
} from "@/lib/getting-started";
import AdminFeedback, { ActionError, keepFormOnFailure } from "../admin-feedback";
import { adminStyles as styles } from "../admin-styles";
import GuidePicker, { type GuidePickerText } from "../guide-picker";
import { useFocusAfterFailedSave } from "../failed-save-focus";
import UnsavedChangesWarning, { startsFreshAfterLeaving, useFreshAfterSave } from "../unsaved-changes";

const saveNewGroup = keepFormOnFailure(createGettingStartedGroup);
const saveExistingGroup = keepFormOnFailure(updateGettingStartedGroup);

export type GroupFormValues = {
  id: string;
  updatedToken: string;
  slug: string;
  title: string;
  intro: string;
  externalUrl: string | null;
  published: boolean;
  guideSlugs: string[];
};

const pickerText: GuidePickerText = {
  legend: "Guides",
  hint: (count, max) => `Listed on the page in this order, up to ${max} (${count} of ${max}). Readers see only the published ones.`,
  listLabel: "Chosen guides",
  addLabel: "Add a guide",
  noun: "guides",
  fieldName: "guideSlugs",
};

const kinds: { value: GettingStartedKind; label: string; description: string }[] = [
  {
    value: "page",
    label: "A page on this site",
    description: "Its own page with a short intro and the guides you choose, in order, then the Help Desk contacts.",
  },
  {
    value: "link",
    label: "A link to another site",
    description: "The card opens a page that already exists elsewhere, marked as leaving this site.",
  },
];

// HeroUI's radios and checkbox, like the editor's Audience and Additional topics. The hint sits
// under the label (HeroUI's Description, read with it), not in it, so each control's name is just
// its label; it's indented to line up with the label.
const choiceLabel = `${styles.choice} font-semibold`;
const choiceHint = `ps-7 ${styles.hint}`;

/**
 * Adds or edits a getting started group. `initialTitle` starts a new group's title, from the list
 * page's suggestion. A group's URL slug is set when it's created and doesn't change, so links to its
 * page keep working.
 */
function GroupForm({
  group,
  options,
  initialTitle = "",
}: {
  group?: GroupFormValues;
  options: RelatedGuideOption[];
  initialTitle?: string;
}) {
  const id = useId();
  const [result, save, saving] = useActionState(group ? saveExistingGroup : saveNewGroup, {});
  const form = useRef<HTMLFormElement>(null);
  useFreshAfterSave(saving, result);
  useFocusAfterFailedSave(form, result);
  const savedKind: GettingStartedKind = group?.externalUrl ? "link" : "page";
  const [title, setTitle] = useState(group?.title ?? initialTitle);
  const [slugOverride, setSlugOverride] = useState<string>();
  const [kind, setKind] = useState<GettingStartedKind>(savedKind);
  const [intro, setIntro] = useState(group?.intro ?? "");
  const [externalUrl, setExternalUrl] = useState(group?.externalUrl ?? "");
  const [guides, setGuides] = useState<string[]>(group?.guideSlugs ?? []);
  const [published, setPublished] = useState(group?.published ?? false);
  const errors = result.fieldErrors ?? {};
  const slug = slugOverride ?? slugFromTitle(title);
  const hasUnsavedChanges = title !== (group?.title ?? initialTitle)
    || (!group && slugOverride !== undefined && slugOverride !== slugFromTitle(title))
    || kind !== savedKind
    || intro !== (group?.intro ?? "")
    || (kind === "link" && externalUrl !== (group?.externalUrl ?? ""))
    || (kind === "page" && guides.join("\0") !== (group?.guideSlugs ?? []).join("\0"))
    || published !== (group?.published ?? false);
  // A saved page's guides are dropped if it's saved as a link.
  const droppedGuides = kind === "link" ? group?.guideSlugs.length ?? 0 : 0;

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
      {group && (
        <>
          <input type="hidden" name="id" value={group.id} />
          <input type="hidden" name="updatedToken" value={group.updatedToken} />
        </>
      )}

      <fieldset className={styles.fields} disabled={saving}>
        <TextField className={styles.field} name="title" value={title} onChange={setTitle} isRequired isInvalid={!!errors.title}>
          <Label>Title</Label>
          <Input fullWidth maxLength={GETTING_STARTED_TITLE_MAX} />
          <Description>Who the group is for, such as the people it helps. It’s the card’s heading and the page’s.</Description>
          {errors.title && <FieldError>{errors.title}</FieldError>}
        </TextField>

        {group ? (
          <div className={styles.slug}>
            <span>{savedKind === "page" ? "Page URL" : "URL slug"}</span>
            {savedKind === "page" && group.published ? (
              <Link href={gettingStartedHref(group.slug)} prefetch={false}>{gettingStartedHref(group.slug)}</Link>
            ) : (
              <p className="text-sm wrap-anywhere text-kb-heading">{savedKind === "page" ? gettingStartedHref(group.slug) : group.slug}</p>
            )}
          </div>
        ) : (
          <TextField className={styles.field} name="slug" value={slug} onChange={setSlugOverride} isRequired isInvalid={!!errors.slug}>
            <Label>URL slug</Label>
            <InputGroup fullWidth className="min-w-0 max-w-full [&_input]:min-w-0 [&_input]:flex-1">
              <InputGroup.Prefix aria-hidden="true">/getting-started/</InputGroup.Prefix>
              <InputGroup.Input maxLength={GETTING_STARTED_SLUG_MAX} autoCapitalize="none" autoComplete="off" spellCheck={false} />
            </InputGroup>
            <Description>
              {kind === "page" ? "The page’s address. " : "A link has no page here; the slug only tells groups apart. "}
              It can’t be changed after the group is created.
            </Description>
            {errors.slug && <FieldError>{errors.slug}</FieldError>}
          </TextField>
        )}

        <RadioGroup
          name="kind"
          value={kind}
          onChange={(value) => setKind(value as GettingStartedKind)}
          aria-describedby={errors.kind ? `${id}-kind-error` : undefined}
          className="grid min-w-0 gap-1"
        >
          <Label className={styles.legend}>Type</Label>
          {kinds.map((option) => (
            <Radio key={option.value} value={option.value} className="mt-0">
              <Radio.Content className={choiceLabel}>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                {option.label}
              </Radio.Content>
              <Description className={choiceHint}>{option.description}</Description>
            </Radio>
          ))}
          {errors.kind && <AdminFeedback id={`${id}-kind-error`} status="danger">{errors.kind}</AdminFeedback>}
        </RadioGroup>

        <TextField className={styles.field} name="intro" value={intro} onChange={setIntro} isInvalid={!!errors.intro}>
          <Label>Intro</Label>
          <TextArea fullWidth rows={4} maxLength={GETTING_STARTED_INTRO_MAX} />
          <Description>
            Plain text, up to {GETTING_STARTED_INTRO_MAX.toLocaleString("en-US")} characters. A blank line starts a new
            paragraph. {kind === "page" ? "Shown at the top of the page; its first paragraph is also on the card." : "Shown on the card."}
          </Description>
          {errors.intro && <FieldError>{errors.intro}</FieldError>}
        </TextField>

        {kind === "link" ? (
          <TextField
            className={styles.field}
            name="externalUrl"
            type="url"
            value={externalUrl}
            onChange={setExternalUrl}
            isRequired
            isInvalid={!!errors.externalUrl}
          >
            <Label>Address</Label>
            <Input fullWidth maxLength={GETTING_STARTED_URL_MAX} inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="https://" />
            <Description>
              The full address of the page, starting with https://.
              {droppedGuides > 0 && ` Saving it as a link removes the ${droppedGuides === 1 ? "guide" : `${droppedGuides} guides`} it lists.`}
            </Description>
            {errors.externalUrl && <FieldError>{errors.externalUrl}</FieldError>}
          </TextField>
        ) : (
          <GuidePicker
            text={pickerText}
            max={GETTING_STARTED_GUIDES_MAX}
            options={options}
            value={guides}
            onChange={setGuides}
            error={errors.guideSlugs}
            disabled={saving}
          />
        )}

        <Checkbox name="published" value="on" isSelected={published} onChange={setPublished} isInvalid={!!errors.published} className="mt-0">
          <Checkbox.Content className={choiceLabel}>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            Published
          </Checkbox.Content>
          <Description className={choiceHint}>
            Shown on the public Getting started page.
            {kind === "page" && " A page needs at least one guide, and is hidden while none of its guides are published."}
          </Description>
          {errors.published && <FieldError>{errors.published}</FieldError>}
        </Checkbox>
      </fieldset>

      <div className={styles.formActions}>
        {/* Pending, not disabled, while saving, so focus stays on it: see useFocusAfterFailedSave. */}
        <Button type="submit" variant="primary" isPending={saving}>
          {saving ? "Saving…" : group ? "Save changes" : "Add group"}
        </Button>
        <Link className={styles.textAction} href="/admin/getting-started" prefetch={false}>Cancel</Link>
      </div>
      <UnsavedChangesWarning active={hasUnsavedChanges} />
    </Form>
  );
}

export default startsFreshAfterLeaving(GroupForm);
