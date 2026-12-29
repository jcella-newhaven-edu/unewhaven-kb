"use client";

import { useActionState } from "react";
import { Alert, AlertDialog, Button } from "@heroui/react";
import { deleteSiteAlert, endSiteAlert } from "@/lib/admin/alert-actions";
import { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";

const takeDown = keepFormOnFailure(endSiteAlert);
const remove = keepFormOnFailure(deleteSiteAlert);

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

/**
 * Ends an active alert now. New page loads stop showing it at once. A page already open drops it
 * at its next check, which runs when the visitor moves to another page, changes a search or returns
 * to the tab, or, if that happens within 30 seconds of the page's last check, when the 30 seconds
 * are up. A page left alone doesn't check (see components/LiveSiteAlerts.tsx).
 */
export function EndAlert({ id, message }: { id: string; message: string }) {
  const [result, end, pending] = useActionState(takeDown, {});
  return (
    <form action={end} aria-busy={pending} className="grid justify-items-start gap-2">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="outline" size="sm" isPending={pending} isDisabled={pending} aria-label={`End now: ${message}`} className={`${adminStyles.rowAction} ${adminStyles.rowActionText}`}>
        {pending ? "Ending…" : "End now"}
      </Button>
      <ActionError state={result} retry="end it again" />
    </form>
  );
}

export function DeleteAlert({ id, message }: { id: string; message: string }) {
  const [result, submit, pending] = useActionState(remove, {});
  return (
    <AlertDialog>
      <Button type="button" variant="outline" size="sm" aria-label={`Delete: ${message}`} className={`${adminStyles.rowAction} ${adminStyles.rowActionText} ${adminStyles.rowActionDanger}`}>
        Delete
      </Button>
      <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className={adminStyles.deleteDialog}>
            {({ close }) => (
              <>
                <AlertDialog.Header>
                  <AlertDialog.Heading className={adminStyles.dialogHeading}>Delete this alert?</AlertDialog.Heading>
                </AlertDialog.Header>
                <form action={submit} aria-busy={pending}>
                  <input type="hidden" name="id" value={id} />
                  <AlertDialog.Body>
                    <p><strong>{message}</strong> will be permanently deleted. If it is showing, new page loads stop showing it at once. Pages already open drop it the next time the visitor moves to another page, changes a search or returns to the tab, at most 30 seconds after that.</p>
                    <ActionError state={result} retry="delete again" />
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button type="button" autoFocus variant="secondary" onPress={close} isDisabled={pending}>Cancel</Button>
                    <Button type="submit" variant="danger" isPending={pending} isDisabled={pending}>
                      {pending ? "Deleting…" : "Delete alert"}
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
