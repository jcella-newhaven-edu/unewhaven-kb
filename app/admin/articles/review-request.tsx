"use client";

import { useActionState, useId } from "react";
import { AlertDialog, Button, Description, FieldError, Label, TextArea, TextField } from "@heroui/react";
import { ArrowUturnLeftIcon, ClockIcon } from "@heroicons/react/24/outline";
import type { ReviewRequest } from "@/lib/admin/review-request";
import { returnReviewRequest, withdrawReviewRequest } from "@/lib/admin/review-request-actions";
import { reviewNoteMaxLength } from "@/lib/admin/validation";
import AdminFeedback, { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles as styles } from "../admin-styles";
import SiteTime from "../site-time";

const withdraw = keepFormOnFailure(withdrawReviewRequest);
const returnWithNote = keepFormOnFailure(returnReviewRequest);

/**
 * Where a student worker's submission stands, at the top of the editor: awaiting review, with who
 * submitted it and when, or returned, with the reviewer's note. Not a live region: it describes
 * the page as loaded, and the save notices announce changes.
 */
export function ReviewRequestBanner({ request, slug, publisher, hasUnsavedChanges, disabled }: {
  request: ReviewRequest;
  slug: string;
  /** Editors and administrators, who publish or return the submission. */
  publisher: boolean;
  hasUnsavedChanges: boolean;
  disabled: boolean;
}) {
  const headingId = useId();
  const submitter = request.submitterName ?? "a removed account";

  if (request.returnedAt) {
    return (
      <section aria-labelledby={headingId} className="grid min-w-0 gap-2 rounded-[.875rem] border border-kb-line bg-kb-panel p-4">
        <h2 id={headingId} className="flex items-start gap-2 text-[1.0625rem] font-bold text-kb-heading">
          <ArrowUturnLeftIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <span>Returned by {request.returnerName ?? "a removed account"} on <SiteTime date={request.returnedAt} /></span>
        </h2>
        {request.returnNote && (
          <blockquote className="rounded-lg border border-kb-line bg-background px-3 py-2 text-sm whitespace-pre-wrap text-kb-heading wrap-anywhere">
            {request.returnNote}
          </blockquote>
        )}
        <p className="text-sm text-kb-heading">
          {publisher
            ? `The changes aren’t published. The note stays here until ${submitter} submits them again.`
            : "Make the changes the note asks for, then submit for review again."}
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby={headingId} className="grid min-w-0 gap-2 rounded-[.875rem] border border-kb-line bg-kb-panel p-4">
      <h2 id={headingId} className="flex items-start gap-2 text-[1.0625rem] font-bold text-kb-heading">
        <ClockIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        <span>Submitted for review by {submitter} on <SiteTime date={request.submittedAt} /></span>
      </h2>
      <p className="text-sm text-kb-heading">
        {publisher
          ? "Open Review and publish to check the changes, then publish them or return them with a note. You can edit them first."
          : "An editor or administrator will publish these changes or return them with a note. Changes you save are included in the review."}
      </p>
      {!publisher && request.submittedByMe && (
        <WithdrawReview slug={slug} token={request.token} hasUnsavedChanges={hasUnsavedChanges} disabled={disabled} />
      )}
    </section>
  );
}

function WithdrawReview({ slug, token, hasUnsavedChanges, disabled }: {
  slug: string;
  token: string;
  hasUnsavedChanges: boolean;
  disabled: boolean;
}) {
  const [result, action, pending] = useActionState(withdraw, {});

  return (
    <AlertDialog>
      <Button type="button" variant="secondary" size="sm" className="justify-self-start max-[42rem]:min-h-11" isDisabled={disabled}>
        Withdraw submission
      </Button>
      <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
        <AlertDialog.Container>
          <AlertDialog.Dialog>
            {({ close }) => (
              <>
                <AlertDialog.Header>
                  <AlertDialog.Heading>Withdraw this submission?</AlertDialog.Heading>
                </AlertDialog.Header>
                <form action={action} aria-busy={pending}>
                  <input type="hidden" name="slug" value={slug} />
                  <input type="hidden" name="requestToken" value={token} />
                  <AlertDialog.Body className="grid gap-3">
                    <p>Editors and administrators will no longer see these changes as awaiting review. Your saved changes stay, and you can submit them again later.</p>
                    {hasUnsavedChanges && <p>Save your changes first to keep your unsaved edits.</p>}
                    {result.error && (
                      <AdminFeedback status="danger">
                        {result.error}
                        <SignInAgain state={result} retry="withdraw again" keepsChanges={false} />
                      </AdminFeedback>
                    )}
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button type="button" variant="secondary" autoFocus onPress={close} isDisabled={pending}>Keep it submitted</Button>
                    <Button type="submit" variant="primary" isPending={pending} isDisabled={pending}>
                      {pending ? "Withdrawing…" : "Withdraw submission"}
                    </Button>
                  </AlertDialog.Footer>
                </form>
              </>
            )}
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  );
}

/**
 * The review dialog's other way out for editors and administrators: return the submission with a
 * note instead of publishing it. Its own form, so the note never goes with the article.
 */
export function ReturnReviewForm({ id, slug, token, submitterName, note, onNoteChange, hasUnsavedChanges, onPendingChange }: {
  id: string;
  slug: string;
  token: string;
  submitterName: string | null;
  /** Kept by the dialog, so going back to the review keeps it and its submit button can wait for it. */
  note: string;
  onNoteChange: (note: string) => void;
  hasUnsavedChanges: boolean;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [result, action, pending] = useActionState(async (previous: Parameters<typeof returnWithNote>[0], form: FormData) => {
    onPendingChange?.(true);
    try {
      return await returnWithNote(previous, form);
    } finally {
      onPendingChange?.(false);
    }
  }, {});
  const noteError = result.fieldErrors?.note;

  return (
    <form id={id} action={action} aria-busy={pending} className="grid min-w-0 gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="requestToken" value={token} />
      <p className="text-sm text-kb-heading">
        The changes stay unpublished, and {submitterName ?? "the student worker"} sees your note in the editor until they submit again.
      </p>
      <TextField className={styles.field} name="note" value={note} onChange={onNoteChange} isRequired isInvalid={!!noteError} isDisabled={pending}>
        <Label>Note</Label>
        <TextArea fullWidth rows={4} maxLength={reviewNoteMaxLength} autoFocus />
        <Description>
          Say what to change, up to {reviewNoteMaxLength} characters ({reviewNoteMaxLength - note.length} left). Don’t include passwords or personal details.
        </Description>
        {noteError && <FieldError>{noteError}</FieldError>}
      </TextField>
      {hasUnsavedChanges && <p className="text-sm text-kb-heading">Returning reloads the editor. Save your edits first to keep them.</p>}
      {result.error && (
        <AdminFeedback status="danger">
          {result.error}
          <SignInAgain state={result} retry="return it again" keepsChanges={false} />
        </AdminFeedback>
      )}
    </form>
  );
}
