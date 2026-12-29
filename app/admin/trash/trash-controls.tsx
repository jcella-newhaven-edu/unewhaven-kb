"use client";

import { useActionState } from "react";
import { Alert, AlertDialog, Button } from "@heroui/react";
import { purgeArticle, restoreArticle } from "@/lib/admin/trash-actions";
import { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";

const restore = keepFormOnFailure(restoreArticle);
const purge = keepFormOnFailure(purgeArticle);

type Target = { slug: string; title: string; deletedToken: string };

function ActionError({ state, retry }: { state: { error?: string }; retry: string }) {
  if (!state.error) return null;
  return (
    <Alert status="danger" role="alert">
      <Alert.Content>
        <Alert.Description>
          {state.error}
          <SignInAgain state={state} retry={retry} keepsChanges={false} />
        </Alert.Description>
      </Alert.Content>
    </Alert>
  );
}

function TokenFields({ slug, deletedToken }: Target) {
  return (
    <>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="deletedToken" value={deletedToken} />
    </>
  );
}

/** Takes the article out of the trash, unpublished. */
export function RestoreArticle(target: Target) {
  const [result, submit, pending] = useActionState(restore, {});
  return (
    <form action={submit} aria-busy={pending} className="grid justify-items-start gap-2">
      <TokenFields {...target} />
      <Button type="submit" variant="outline" size="sm" isPending={pending} isDisabled={pending} aria-label={`Restore ${target.title}`} className={`${adminStyles.rowAction} ${adminStyles.rowActionText}`}>
        {pending ? "Restoring…" : "Restore"}
      </Button>
      <ActionError state={result} retry="restore it again" />
    </form>
  );
}

/** Deletes the article for good, after a confirmation. */
export function PurgeArticle(target: Target) {
  const [result, submit, pending] = useActionState(purge, {});
  return (
    <AlertDialog>
      <Button type="button" variant="outline" size="sm" aria-label={`Delete permanently: ${target.title}`} className={`${adminStyles.rowAction} ${adminStyles.rowActionText} ${adminStyles.rowActionDanger}`}>
        Delete permanently
      </Button>
      <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className={adminStyles.deleteDialog}>
            {({ close }) => (
              <>
                <AlertDialog.Header>
                  <AlertDialog.Heading className={adminStyles.dialogHeading}>Delete this article permanently?</AlertDialog.Heading>
                </AlertDialog.Header>
                <form action={submit} aria-busy={pending}>
                  <TokenFields {...target} />
                  <AlertDialog.Body>
                    <p>
                      <strong>{target.title}</strong> will be deleted with its history, working draft, old URLs and reader
                      feedback. This can’t be undone. Its URL slug becomes free for a new article.
                    </p>
                    <ActionError state={result} retry="delete again" />
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button type="button" autoFocus variant="secondary" onPress={close} isDisabled={pending}>Cancel</Button>
                    <Button type="submit" variant="danger" isPending={pending} isDisabled={pending}>
                      {pending ? "Deleting…" : "Delete permanently"}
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
