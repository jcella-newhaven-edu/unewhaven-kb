"use client";

import { useActionState, useRef, useState } from "react";
import Link from "next/link";
import { Button, Description, FieldError, Form, Label, TextField } from "@heroui/react";
import { createSynonymGroup, updateSynonymGroup } from "@/lib/admin/synonym-actions";
import {
  splitSynonymTerms,
  SYNONYM_TERM_MAX_LENGTH,
  SYNONYM_TERMS_MAX,
  SYNONYM_TERMS_MIN,
} from "@/lib/search-synonyms";
import { ActionError, keepFormOnFailure } from "../admin-feedback";
import { adminStyles as styles } from "../admin-styles";
import AutoGrowTextArea from "../auto-grow-text-area";
import { useFocusAfterFailedSave } from "../failed-save-focus";
import UnsavedChangesWarning, { startsFreshAfterLeaving, useFreshAfterSave } from "../unsaved-changes";

const saveNewGroup = keepFormOnFailure(createSynonymGroup);
const saveExistingGroup = keepFormOnFailure(updateSynonymGroup);

export type SynonymFormValues = { id: string; updatedToken: string; terms: string[] };

/**
 * Adds or edits a synonym group. `initialText` is what the terms field starts with. A term added to
 * an existing group from Search insights counts as a change, so leaving warns before it is lost; the
 * one term a new group starts with doesn't, as it can't be saved alone.
 */
function SynonymForm({ group, initialText }: { group?: SynonymFormValues; initialText: string }) {
  const [result, save, saving] = useActionState(group ? saveExistingGroup : saveNewGroup, {});
  const form = useRef<HTMLFormElement>(null);
  useFreshAfterSave(saving, result);
  useFocusAfterFailedSave(form, result);
  const savedText = group ? group.terms.join(", ") : initialText;
  const [text, setText] = useState(initialText);
  // Counted as they will be saved, so "Wi-Fi, wi-fi" is one term.
  const count = splitSynonymTerms(text).length;
  const error = result.fieldErrors?.terms;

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
      {group && (
        <>
          <input type="hidden" name="id" value={group.id} />
          <input type="hidden" name="updatedToken" value={group.updatedToken} />
        </>
      )}

      <fieldset className={styles.fields} disabled={saving}>
        <TextField className={styles.field} name="terms" value={text} onChange={setText} isRequired isInvalid={!!error}>
          <Label>Terms</Label>
          <AutoGrowTextArea fullWidth maxLength={2000} autoCapitalize="none" spellCheck={false} className="min-h-15" />
          <Description>
            Words or phrases that mean the same thing, separated by commas, such as “wifi, wireless”. Use
            {" "}{SYNONYM_TERMS_MIN} to {SYNONYM_TERMS_MAX} terms of up to {SYNONYM_TERM_MAX_LENGTH} characters each.
            Case, dashes and punctuation around words don’t matter: “Wi-Fi” matches “wifi”.
            {` ${count} ${count === 1 ? "term" : "terms"}.`}
          </Description>
          {error && <FieldError>{error}</FieldError>}
        </TextField>
      </fieldset>

      <div className={styles.formActions}>
        {/* Pending, not disabled, while saving, so focus stays on it: see useFocusAfterFailedSave. */}
        <Button type="submit" variant="primary" isPending={saving}>
          {saving ? "Saving…" : group ? "Save changes" : "Add group"}
        </Button>
        <Link className={styles.textAction} href="/admin/search-synonyms" prefetch={false}>Cancel</Link>
      </div>
      <UnsavedChangesWarning active={text !== savedText} />
    </Form>
  );
}

export default startsFreshAfterLeaving(SynonymForm);
