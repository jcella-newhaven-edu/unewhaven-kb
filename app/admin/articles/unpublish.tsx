"use client";

import { AlertDialog, Button } from "@heroui/react";
import { useActionState } from "react";
import { unpublishArticle } from "@/lib/admin/article-actions";
import AdminFeedback, { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";

const unpublishLive = keepFormOnFailure(unpublishArticle);

export default function UnpublishArticle({ slug, title, updatedToken, draftToken, hasUnsavedChanges, disabled }: {
  slug: string;
  title: string;
  updatedToken: string;
  draftToken: string;
  hasUnsavedChanges: boolean;
  disabled: boolean;
}) {
  const [result, unpublish, pending] = useActionState(unpublishLive, {});

  return (
    <AlertDialog>
      <Button type="button" variant="danger-soft" isDisabled={disabled}>Unpublish</Button>
      <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
        <AlertDialog.Container>
          <AlertDialog.Dialog>
            {({ close }) => (
              <>
                <AlertDialog.Header>
                  <AlertDialog.Heading className={adminStyles.dialogHeading}>Unpublish this article?</AlertDialog.Heading>
                </AlertDialog.Header>
                <form action={unpublish} aria-busy={pending}>
                  <input type="hidden" name="originalSlug" value={slug} />
                  <input type="hidden" name="updatedToken" value={updatedToken} />
                  <input type="hidden" name="draftToken" value={draftToken} />
                  <AlertDialog.Body className="grid gap-3">
                    <p>Unpublishing removes <strong className="wrap-anywhere">{title}</strong> from the public knowledge base.</p>
                    {draftToken && <p>The saved working draft will open in the editor.</p>}
                    {hasUnsavedChanges && <p>Save a working draft first to keep your unsaved edits.</p>}
                    {result.error && (
                      <AdminFeedback status="danger">
                        {result.error}
                        <SignInAgain state={result} retry="unpublish again" keepsChanges={false} />
                      </AdminFeedback>
                    )}
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button type="button" variant="secondary" autoFocus onPress={close} isDisabled={pending}>Cancel</Button>
                    <Button type="submit" variant="danger" isPending={pending} isDisabled={pending}>
                      {pending ? "Unpublishing…" : "Unpublish article"}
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
