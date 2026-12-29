"use client";

import { useActionState } from "react";
import { Alert, AlertDialog, Button } from "@heroui/react";
import { deleteGettingStartedGroup } from "@/lib/admin/getting-started-actions";
import { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";

const remove = keepFormOnFailure(deleteGettingStartedGroup);

/** Administrators only, like deleting topics; editors unpublish a group instead. */
export default function DeleteGettingStartedGroup({ id, label, isPage }: { id: string; label: string; isPage: boolean }) {
  const [result, submit, pending] = useActionState(remove, {});
  return (
    <AlertDialog>
      <Button type="button" variant="outline" size="sm" aria-label={`Delete: ${label}`} className={`${adminStyles.rowAction} ${adminStyles.rowActionText} ${adminStyles.rowActionDanger}`}>
        Delete
      </Button>
      <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className={adminStyles.deleteDialog}>
            {({ close }) => (
              <>
                <AlertDialog.Header>
                  <AlertDialog.Heading className={adminStyles.dialogHeading}>Delete this group?</AlertDialog.Heading>
                </AlertDialog.Header>
                <form action={submit} aria-busy={pending}>
                  <input type="hidden" name="id" value={id} />
                  <AlertDialog.Body>
                    <p>
                      <strong>{label}</strong> is removed from the Getting started page
                      {isPage ? ", and its page stops working" : ""}. The guides themselves aren’t changed. The Activity
                      page shows what the group had, so it can be added again by hand. To hide it for now instead, unpublish it.
                    </p>
                    {result.error && (
                      <Alert status="danger" role="alert">
                        <Alert.Content>
                          <Alert.Description>
                            {result.error}
                            <SignInAgain state={result} retry="delete again" keepsChanges={false} />
                          </Alert.Description>
                        </Alert.Content>
                      </Alert>
                    )}
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button type="button" autoFocus variant="secondary" onPress={close} isDisabled={pending}>Cancel</Button>
                    <Button type="submit" variant="danger" isPending={pending} isDisabled={pending}>
                      {pending ? "Deleting…" : "Delete group"}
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
