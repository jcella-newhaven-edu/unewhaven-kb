"use client";

import { AlertDialog, Button } from "@heroui/react";
import { useActionState } from "react";
import { discardWorkingDraft } from "@/lib/admin/article-actions";
import AdminFeedback, { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";

const discardDraft = keepFormOnFailure(discardWorkingDraft);

export default function DiscardDraft({ slug, title, published, updatedToken, draftToken, hasUnsavedChanges, disabled }: {
  slug: string;
  title: string;
  published: boolean;
  updatedToken: string;
  draftToken: string;
  hasUnsavedChanges: boolean;
  disabled: boolean;
}) {
  const [result, discard, pending] = useActionState(discardDraft, {});

  return (
    <AlertDialog>
      <Button type="button" variant="danger-soft" isDisabled={disabled}>Discard working draft</Button>
      <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
        <AlertDialog.Container>
          <AlertDialog.Dialog>
            {({ close }) => (
              <>
                <AlertDialog.Header>
                  <AlertDialog.Heading className={adminStyles.dialogHeading}>Discard this working draft?</AlertDialog.Heading>
                </AlertDialog.Header>
                <form action={discard} aria-busy={pending}>
                  <input type="hidden" name="originalSlug" value={slug} />
                  <input type="hidden" name="updatedToken" value={updatedToken} />
                  <input type="hidden" name="draftToken" value={draftToken} />
                  <AlertDialog.Body className="grid gap-3">
                    <p>The editor will reopen the {published ? "live" : "last saved private"} version of <strong className="wrap-anywhere">{title}</strong>. You can restore saved revisions from Article history.</p>
                    {hasUnsavedChanges && <p>Discarding also clears your unsaved edits.</p>}
                    {result.error && (
                      <AdminFeedback status="danger">
                        {result.error}
                        <SignInAgain state={result} retry="discard the draft again" keepsChanges={false} />
                      </AdminFeedback>
                    )}
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button type="button" variant="secondary" autoFocus onPress={close} isDisabled={pending}>Keep editing</Button>
                    <Button type="submit" variant="danger" isPending={pending} isDisabled={pending}>
                      {pending ? "Discarding…" : "Discard working draft"}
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
