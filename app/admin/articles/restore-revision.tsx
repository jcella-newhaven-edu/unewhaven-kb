"use client";

import { useActionState } from "react";
import { AlertDialog, Button } from "@heroui/react";
import { buttonStyles } from "@/components/button-styles";
import { restoreArticleRevision } from "@/lib/admin/article-actions";
import AdminFeedback, { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";

const restoreRevision = keepFormOnFailure(restoreArticleRevision);

export default function RestoreArticleRevision({
  slug,
  updatedToken,
  draftToken,
  revisionId,
  published,
}: {
  slug: string;
  updatedToken: string;
  draftToken: string;
  revisionId: string;
  published: boolean;
}) {
  const [result, restore, pending] = useActionState(restoreRevision, {});
  // A private article without a working draft gets the revision applied to it directly.
  const asWorkingDraft = published || draftToken !== "";

  return (
    <AlertDialog>
      <Button type="button" variant="secondary" size="sm" className={`w-full ${buttonStyles.touchHeight}`}>
        {asWorkingDraft ? "Restore as working draft" : "Restore revision"}
      </Button>
      <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
        <AlertDialog.Container>
          <AlertDialog.Dialog>
            {({ close }) => (
              <>
                <AlertDialog.Header>
                  <AlertDialog.Heading className={adminStyles.dialogHeading}>Restore this revision?</AlertDialog.Heading>
                </AlertDialog.Header>
                <form action={restore} aria-busy={pending}>
                  <input type="hidden" name="originalSlug" value={slug} />
                  <input type="hidden" name="updatedToken" value={updatedToken} />
                  <input type="hidden" name="draftToken" value={draftToken} />
                  <input type="hidden" name="revisionId" value={revisionId} />
                  <AlertDialog.Body className="grid gap-3">
                    {asWorkingDraft ? (
                      <p>The revision opens as a private working draft. Restoring replaces any saved working draft and discards unsaved edits in this editor.</p>
                    ) : (
                      <p>The revision replaces this private draft, including its URL slug if that slug is still free. Restoring also discards unsaved edits in this editor.</p>
                    )}
                    {result.error && (
                      <AdminFeedback status="danger">
                        {result.error}
                        <SignInAgain state={result} retry="restore again" keepsChanges={false} />
                      </AdminFeedback>
                    )}
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button type="button" autoFocus variant="secondary" onPress={close} isDisabled={pending}>Cancel</Button>
                    <Button type="submit" variant="primary" isPending={pending} isDisabled={pending}>
                      {pending ? "Restoring…" : "Restore revision"}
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
