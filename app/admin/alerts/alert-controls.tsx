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
 * Ends an active alert now. New page loads stop showing it at once; pages already open drop it
 * within about a minute, once the visitor moves to another page or returns to the tab (see
 * components/LiveSiteAlerts.tsx).
 */
export function EndAlert({ id, message }: { id: string; message: string }) {
  const [result, end, pending] = useActionState(takeDown, {});
  return (
    <form action={end} aria-busy={pending} className="grid justify-items-start gap-2">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="secondary" size="sm" isPending={pending} isDisabled={pending} aria-label={`End now: ${message}`}>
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
      <Button type="button" variant="danger-soft" size="sm" aria-label={`Delete: ${message}`}>Delete</Button>
      <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className={adminStyles.deleteDialog}>
            {({ close }) => (
              <>
                <AlertDialog.Header>
                  <AlertDialog.Heading>Delete this alert?</AlertDialog.Heading>
                </AlertDialog.Header>
                <form action={submit} aria-busy={pending}>
                  <input type="hidden" name="id" value={id} />
                  <AlertDialog.Body>
                    <p><strong>{message}</strong> will be permanently deleted. If it is showing, it comes down for visitors within about a minute, as they move to another page or return to the tab.</p>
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
