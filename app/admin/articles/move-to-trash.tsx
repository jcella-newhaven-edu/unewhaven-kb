"use client";

import { useActionState } from "react";
import { AlertDialog, Button } from "@heroui/react";
import { trashArticle } from "@/lib/admin/article-actions";
import { TRASH_RETENTION_DAYS } from "@/lib/trash";
import AdminFeedback, { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles as styles } from "../admin-styles";

const moveToTrash = keepFormOnFailure(trashArticle);

/**
 * Moves an article to the trash, after a confirmation. Shown to administrators only; the action
 * checks too. On the Articles dashboard the row's More actions menu opens it (isOpen and
 * onOpenChange), and it has no button of its own.
 */
export function MoveToTrash({
  slug,
  title,
  updatedToken,
  draftToken = "",
  isOpen,
  onOpenChange,
  hasUnsavedChanges = false,
}: {
  slug: string;
  title: string;
  updatedToken: string;
  draftToken?: string;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** In the editor: edits that aren't saved, which don't go to the trash with the article. */
  hasUnsavedChanges?: boolean;
}) {
  const [result, submit, pending] = useActionState(moveToTrash, {});
  const controlled = isOpen !== undefined;
  return (
    <div className={controlled ? "contents" : styles.deleteArea}>
      <AlertDialog isOpen={isOpen} onOpenChange={onOpenChange}>
        {!controlled && <Button type="button" variant="danger-soft" className="touch:min-h-11">Move to trash</Button>}
        <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
          <AlertDialog.Container>
            <AlertDialog.Dialog className={styles.deleteDialog}>
              {({ close }) => (
                <>
                  <AlertDialog.Header>
                    <AlertDialog.Heading className={styles.dialogHeading}>Move this article to the trash?</AlertDialog.Heading>
                  </AlertDialog.Header>
                  <form action={submit} aria-busy={pending}>
                    <input type="hidden" name="slug" value={slug} />
                    <input type="hidden" name="updatedToken" value={updatedToken} />
                    <input type="hidden" name="draftToken" value={draftToken} />
                    <AlertDialog.Body>
                      <p>
                        <strong>{title}</strong> will be unpublished and removed from the article list at once.
                        An administrator can restore it from Trash for {TRASH_RETENTION_DAYS} days, with its history and
                        working draft. After that it is deleted permanently.
                      </p>
                      {hasUnsavedChanges && <p className="mt-3">Your unsaved edits in this editor will be lost.</p>}
                      {result.error && (
                        <AdminFeedback status="danger" className="mt-3">
                          {result.error}
                          <SignInAgain state={result} retry="try again" keepsChanges={false} />
                        </AdminFeedback>
                      )}
                    </AlertDialog.Body>
                    <AlertDialog.Footer>
                      <Button type="button" autoFocus variant="secondary" onPress={close} isDisabled={pending}>Cancel</Button>
                      <Button type="submit" variant="danger" isPending={pending} isDisabled={pending}>
                        {pending ? "Moving…" : "Move to trash"}
                      </Button>
                    </AlertDialog.Footer>
                  </form>
                </>
              )}
            </AlertDialog.Dialog>
          </AlertDialog.Container>
        </AlertDialog.Backdrop>
      </AlertDialog>
    </div>
  );
}
