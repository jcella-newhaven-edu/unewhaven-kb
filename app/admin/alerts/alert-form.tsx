"use client";

import { useActionState, useRef, useState } from "react";
import Link from "next/link";
import { Button, Description, FieldError, Form, Input, Label, TextArea, TextField } from "@heroui/react";
import { createSiteAlert, updateSiteAlert } from "@/lib/admin/alert-actions";
import {
  ALERT_DEFAULT_LINK_TEXT,
  ALERT_LINK_TEXT_MAX,
  ALERT_LINK_URL_MAX,
  ALERT_MESSAGE_MAX,
  alertSeverities,
  type AlertSeverity,
} from "@/lib/site-alerts";
import { ActionError, keepFormOnFailure } from "../admin-feedback";
import AdminSelect from "../admin-select";
import { adminStyles as styles } from "../admin-styles";
import { useFocusAfterFailedSave } from "../failed-save-focus";
import UnsavedChangesWarning, { startsFreshAfterLeaving, useFreshAfterSave } from "../unsaved-changes";

const saveNewAlert = keepFormOnFailure(createSiteAlert);
const saveExistingAlert = keepFormOnFailure(updateSiteAlert);

/** Form values; times are datetime-local strings in SITE_TIME_ZONE. */
export type AlertFormValues = {
  id: string;
  updatedToken: string;
  severity: AlertSeverity;
  message: string;
  linkUrl: string;
  linkText: string;
  startsAt: string;
  endsAt: string;
};

const severityOptions = alertSeverities.map(({ id, label }) => ({ value: id, label }));

function AlertForm({ alert }: { alert?: AlertFormValues }) {
  const [result, save, saving] = useActionState(alert ? saveExistingAlert : saveNewAlert, {});
  const form = useRef<HTMLFormElement>(null);
  useFreshAfterSave(saving, result);
  useFocusAfterFailedSave(form, result);
  const [severity, setSeverity] = useState<string>(alert?.severity ?? "info");
  const [message, setMessage] = useState(alert?.message ?? "");
  const [linkUrl, setLinkUrl] = useState(alert?.linkUrl ?? "");
  const [linkText, setLinkText] = useState(alert?.linkText ?? "");
  const [startsAt, setStartsAt] = useState(alert?.startsAt ?? "");
  const [endsAt, setEndsAt] = useState(alert?.endsAt ?? "");
  const hasUnsavedChanges = severity !== (alert?.severity ?? "info")
    || message !== (alert?.message ?? "")
    || linkUrl !== (alert?.linkUrl ?? "")
    || linkText !== (alert?.linkText ?? "")
    || startsAt !== (alert?.startsAt ?? "")
    || endsAt !== (alert?.endsAt ?? "");
  const errors = result.fieldErrors ?? {};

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
      {alert && (
        <>
          <input type="hidden" name="id" value={alert.id} />
          <input type="hidden" name="updatedToken" value={alert.updatedToken} />
        </>
      )}

      <fieldset className={styles.fields} disabled={saving}>
        <AdminSelect
          label="Severity"
          name="severity"
          options={severityOptions}
          value={severity}
          onChange={setSeverity}
          description="Outages are announced to screen readers right away; warnings and notices wait for a pause."
          error={errors.severity}
          isRequired
          isDisabled={saving}
        />

        <TextField className={styles.field} name="message" value={message} onChange={setMessage} isRequired isInvalid={!!errors.message}>
          <Label>Message</Label>
          <TextArea fullWidth rows={3} maxLength={ALERT_MESSAGE_MAX} />
          <Description>
            Plain text on every page, up to {ALERT_MESSAGE_MAX} characters ({ALERT_MESSAGE_MAX - message.length} left). Line breaks become spaces.
          </Description>
          {errors.message && <FieldError>{errors.message}</FieldError>}
        </TextField>

        <div className={styles.fieldPair}>
          <TextField className={styles.field} name="linkUrl" value={linkUrl} onChange={setLinkUrl} isInvalid={!!errors.linkUrl}>
            <Label>Link address (optional)</Label>
            <Input fullWidth type="url" inputMode="url" maxLength={ALERT_LINK_URL_MAX} spellCheck={false} placeholder="https://" />
            <Description>Must start with https://, such as a status page.</Description>
            {errors.linkUrl && <FieldError>{errors.linkUrl}</FieldError>}
          </TextField>
          <TextField className={styles.field} name="linkText" value={linkText} onChange={setLinkText} isInvalid={!!errors.linkText}>
            <Label>Link text (optional)</Label>
            <Input fullWidth maxLength={ALERT_LINK_TEXT_MAX} />
            <Description>Defaults to “{ALERT_DEFAULT_LINK_TEXT}”.</Description>
            {errors.linkText && <FieldError>{errors.linkText}</FieldError>}
          </TextField>
        </div>

        <div className={styles.fieldPair}>
          <TextField className={styles.field} name="startsAt" value={startsAt} onChange={setStartsAt} isInvalid={!!errors.startsAt}>
            <Label>Starts (Eastern Time)</Label>
            <Input fullWidth type="datetime-local" />
            <Description>Leave empty to start now.</Description>
            {errors.startsAt && <FieldError>{errors.startsAt}</FieldError>}
          </TextField>
          <TextField className={styles.field} name="endsAt" value={endsAt} onChange={setEndsAt} isRequired isInvalid={!!errors.endsAt}>
            <Label>Ends (Eastern Time)</Label>
            <Input fullWidth type="datetime-local" />
            <Description>The banner comes down on its own at this time.</Description>
            {errors.endsAt && <FieldError>{errors.endsAt}</FieldError>}
          </TextField>
        </div>
      </fieldset>

      <div className={styles.formActions}>
        {/* Pending, not disabled, while saving, so focus stays on it: see useFocusAfterFailedSave. */}
        <Button type="submit" variant="primary" isPending={saving}>
          {saving ? "Saving…" : alert ? "Save changes" : "Post alert"}
        </Button>
        <Link className={styles.textAction} href="/admin/alerts" prefetch={false}>Cancel</Link>
      </div>
      <UnsavedChangesWarning active={hasUnsavedChanges} />
    </Form>
  );
}

export default startsFreshAfterLeaving(AlertForm);
