"use client";

import { useActionState, useId, useState } from "react";
import Link from "next/link";
import { Alert, Button, Description, FieldError, Form, Input, InputGroup, Label, TextArea, TextField } from "@heroui/react";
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
import AdminFeedback, { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles as styles } from "../admin-styles";
import GuidePicker, { type GuidePickerText } from "../guide-picker";
import UnsavedChangesWarning from "../unsaved-changes";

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

// Native controls, like the editor's topic checkboxes, with rows 44px tall on phones.
// The hint sits under the label, not in it, so each control's name is just its label.
const choiceRow = "flex cursor-pointer items-center gap-2.5 justify-self-start rounded-lg py-1 text-sm text-kb-heading max-[52rem]:min-h-11 has-[:disabled]:cursor-default has-[:disabled]:text-kb-muted";
const choiceInput = "size-4 flex-none accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const choiceHint = "ps-6.5 text-[0.8125rem] leading-normal text-kb-muted";

/**
 * Adds or edits a getting started group. `initialTitle` starts a new group's title, from the list
 * page's suggestion. A group's URL slug is set when it's created and doesn't change, so links to its
 * page keep working.
 */
export default function GroupForm({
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
      action={save}
      className={styles.form}
      aria-busy={saving}
      validationBehavior="aria"
      render={(props) => <form {...props} onResetCapture={(event) => event.preventDefault()} />}
    >
      {result.error && (
        <Alert status="danger" role="alert">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>
              {result.error}
              <SignInAgain state={result} />
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}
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

        <fieldset className="grid min-w-0 gap-1" aria-describedby={errors.kind ? `${id}-kind-error` : undefined}>
          <legend className="pb-1.5 text-sm font-[650] text-kb-heading">Type</legend>
          {kinds.map((option) => (
            <div key={option.value} className="grid">
              <label className={choiceRow}>
                <input
                  type="radio"
                  name="kind"
                  value={option.value}
                  checked={kind === option.value}
                  onChange={() => setKind(option.value)}
                  aria-describedby={`${id}-kind-${option.value}`}
                  className={choiceInput}
                />
                <span className="font-semibold">{option.label}</span>
              </label>
              <p id={`${id}-kind-${option.value}`} className={choiceHint}>{option.description}</p>
            </div>
          ))}
          {errors.kind && <AdminFeedback id={`${id}-kind-error`} status="danger">{errors.kind}</AdminFeedback>}
        </fieldset>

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

        <div className="grid">
          <label className={choiceRow}>
            <input
              type="checkbox"
              name="published"
              checked={published}
              onChange={(event) => setPublished(event.target.checked)}
              aria-describedby={`${id}-published-hint`}
              className={choiceInput}
            />
            <span className="font-semibold">Published</span>
          </label>
          <p id={`${id}-published-hint`} className={choiceHint}>
            Shown on the public Getting started page.
            {kind === "page" && " A page needs at least one guide, and is hidden while none of its guides are published."}
          </p>
        </div>
      </fieldset>

      <div className={styles.formActions}>
        <Button type="submit" variant="primary" isPending={saving} isDisabled={saving}>
          {saving ? "Saving…" : group ? "Save changes" : "Add group"}
        </Button>
        <Link className={styles.backLink} href="/admin/getting-started" prefetch={false}>Cancel</Link>
      </div>
      <UnsavedChangesWarning active={hasUnsavedChanges} />
    </Form>
  );
}
