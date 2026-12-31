"use client";

import { useActionState } from "react";
import { Alert, AlertDialog, Button, Popover } from "@heroui/react";
import { TrashIcon } from "@heroicons/react/20/solid";
import { deleteTopic } from "@/lib/admin/topic-actions";
import { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";
import { IconTooltip } from "../icon-tooltip";

const removeTopic = keepFormOnFailure(deleteTopic);

export function DeleteTopic({
  slug,
  title,
  updatedToken,
  compact = false,
  blockedReason,
}: { slug: string; title: string; updatedToken: string } & (
  // Why the topic can't be deleted yet is for the list's compact button only. The edit page shows
  // its own disabled button and reasons instead, and renders this only for a topic it can delete.
  | { compact: true; blockedReason?: string }
  | { compact?: false; blockedReason?: never }
)) {
  const [result, remove, pending] = useActionState(removeTopic, {});

  // A topic still in use can't be deleted. In the list, its trash can stays in place and can take
  // focus (aria-disabled rather than disabled), so the reason is there for everyone: its name says
  // it, a tooltip shows it on hover and keyboard focus, and pressing or tapping it opens a short
  // note saying it. Nothing it does deletes anything.
  if (compact && blockedReason) {
    return (
      <Popover>
        <IconTooltip label="Can’t delete yet">
          <Button
            type="button"
            variant="outline"
            size="sm"
            isIconOnly
            aria-disabled="true"
            aria-label={`Delete ${title}. ${blockedReason}`}
            // HeroUI greys out an aria-disabled button and lets presses through it; this one stays
            // pressable for its note, with a muted icon (6:1 on the row) and no hover tint.
            className={`${adminStyles.rowAction} ${adminStyles.rowActionIcon} pointer-events-auto cursor-default text-kb-muted opacity-100 hover:bg-transparent`}
          >
            <TrashIcon aria-hidden="true" />
          </Button>
        </IconTooltip>
        <Popover.Content placement="bottom end" className="max-w-72 rounded-xl border border-kb-line bg-background">
          <Popover.Dialog aria-label={`Why ${title} can’t be deleted`} className="grid gap-1 p-3 text-sm text-kb-heading">
            <p className="font-semibold">{title} can’t be deleted yet.</p>
            <p className="text-kb-muted">{blockedReason}</p>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    );
  }

  const trigger = compact ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      isIconOnly
      aria-label={`Delete ${title}`}
      className={`${adminStyles.rowAction} ${adminStyles.rowActionIcon} ${adminStyles.rowActionDanger}`}
    >
      <TrashIcon aria-hidden="true" />
    </Button>
  ) : (
    <Button type="button" variant="danger-soft" className="touch:h-11">Delete topic</Button>
  );

  return (
    <div className={compact ? undefined : "mt-3.5 border-t border-kb-line pt-3.5"}>
      <AlertDialog>
        {compact ? <IconTooltip label="Delete topic">{trigger}</IconTooltip> : trigger}
        <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
          <AlertDialog.Container>
            <AlertDialog.Dialog className={adminStyles.deleteDialog}>
              {({ close }) => (
                <>
                  <AlertDialog.Header>
                    <AlertDialog.Heading className={adminStyles.dialogHeading}>Delete this topic?</AlertDialog.Heading>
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
