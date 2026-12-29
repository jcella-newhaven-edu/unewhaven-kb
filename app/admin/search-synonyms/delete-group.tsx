"use client";

import { useActionState } from "react";
import { Alert, AlertDialog, Button } from "@heroui/react";
import { deleteSynonymGroup } from "@/lib/admin/synonym-actions";
import { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";

const remove = keepFormOnFailure(deleteSynonymGroup);

export default function DeleteSynonymGroup({ id, label }: { id: string; label: string }) {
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
                  <AlertDialog.Heading className={adminStyles.dialogHeading}>Delete this synonym group?</AlertDialog.Heading>
                </AlertDialog.Header>
                <form action={submit} aria-busy={pending}>
                  <input type="hidden" name="id" value={id} />
                  <AlertDialog.Body>
                    <p>
                      Searches stop treating <strong>{label}</strong> as the same from the next search. The Activity page
                      keeps the terms, so the group can be added again.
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
