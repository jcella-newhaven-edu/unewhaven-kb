"use client";

import { useActionState } from "react";
import { Alert, AlertDialog, Button } from "@heroui/react";
import { TrashIcon } from "@heroicons/react/24/outline";
import { deleteTopic } from "@/lib/admin/topic-actions";
import { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";
import { RowActionTooltip } from "../row-actions";

const removeTopic = keepFormOnFailure(deleteTopic);

export function DeleteTopic({
  slug,
  title,
  updatedToken,
  compact = false,
  blockedReason,
}: {
  slug: string;
  title: string;
  updatedToken: string;
  compact?: boolean;
  blockedReason?: string;
}) {
  const [result, remove, pending] = useActionState(removeTopic, {});
  const trigger = compact ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      isIconOnly
      isDisabled={!!blockedReason}
      aria-label={`Delete ${title}${blockedReason ? `. ${blockedReason}` : ""}`}
      className={`${adminStyles.rowAction} ${adminStyles.rowActionIcon} ${adminStyles.rowActionDanger}`}
    >
      <TrashIcon aria-hidden="true" />
    </Button>
  ) : (
    <Button type="button" variant="danger-soft" isDisabled={!!blockedReason}>Delete topic</Button>
  );

  // A disabled button can't show a tooltip, so the reason goes in a native hover title instead
  // (and in the button's accessible name).
  if (blockedReason) return <span title={blockedReason} className="inline-flex">{trigger}</span>;

  return (
    <div className={compact ? undefined : "mt-3.5 border-t border-kb-line pt-3.5"}>
      <AlertDialog>
        {compact ? <RowActionTooltip label="Delete topic">{trigger}</RowActionTooltip> : trigger}
        <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
          <AlertDialog.Container>
            <AlertDialog.Dialog className={adminStyles.deleteDialog}>
              {({ close }) => (
                <>
                  <AlertDialog.Header>
                    <AlertDialog.Heading>Delete this topic?</AlertDialog.Heading>
                  </AlertDialog.Header>
                  <form action={remove} aria-busy={pending}>
                    <input type="hidden" name="slug" value={slug} />
                    <input type="hidden" name="updatedToken" value={updatedToken} />
                    <AlertDialog.Body>
                      <p><strong>{title}</strong> will be permanently deleted.</p>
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
                      <Button type="button" autoFocus variant="secondary" onPress={close} isDisabled={pending}>
                        Cancel
                      </Button>
                      <Button type="submit" variant="danger" isPending={pending} isDisabled={pending}>
                        {pending ? "Deleting…" : "Delete topic"}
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
