"use client";

import { useActionState } from "react";
import { AlertDialog, Button } from "@heroui/react";
import { DocumentDuplicateIcon } from "@heroicons/react/24/outline";
import { duplicateArticle } from "@/lib/admin/article-actions";
import { duplicateSource, duplicateSourceLabel, duplicateTitle } from "@/lib/admin/article-duplicate";
import AdminFeedback, { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles as styles } from "../admin-styles";
import { RowActionTooltip } from "../row-actions";

const duplicate = keepFormOnFailure(duplicateArticle);

/**
 * Copies an article into a new private draft, after a dialog that names the copy and says which
 * saved version it copies: the working draft if there is one, else the article itself. The tokens
 * pin that version, so the action refuses if it changed since the page loaded. Shown to every role
 * that can create articles; the copy opens in the editor.
 */
export default function DuplicateArticle({
  slug,
  title,
  sourceTitle = title,
  published,
  updatedToken,
  draftToken = "",
  compact = false,
  hasUnsavedChanges = false,
  disabled = false,
}: {
  slug: string;
  title: string;
  /** The title of the version that is copied: the working draft's when there is one. */
  sourceTitle?: string;
  published: boolean;
  updatedToken: string;
  draftToken?: string;
  /** The icon-only row action of the Articles dashboard. */
  compact?: boolean;
  /** In the editor: edits that aren't saved, which the copy doesn't include. */
  hasUnsavedChanges?: boolean;
  disabled?: boolean;
}) {
  const [result, submit, pending] = useActionState(duplicate, {});
  const source = duplicateSourceLabel(duplicateSource({ published, hasWorkingDraft: !!draftToken }));

  return (
    <AlertDialog>
      {compact ? (
        <RowActionTooltip label="Duplicate">
          <Button
            type="button"
            variant="outline"
            size="sm"
            isIconOnly
            aria-label={`Duplicate ${title}`}
            className={`${styles.rowAction} ${styles.rowActionIcon}`}
          >
            <DocumentDuplicateIcon aria-hidden="true" />
          </Button>
        </RowActionTooltip>
      ) : (
        <Button type="button" variant="secondary" isDisabled={disabled}>Duplicate</Button>
      )}
      <AlertDialog.Backdrop isKeyboardDismissDisabled={pending}>
        <AlertDialog.Container>
          <AlertDialog.Dialog>
            {({ close }) => (
              <>
                <AlertDialog.Header>
                  <AlertDialog.Heading>Duplicate this article?</AlertDialog.Heading>
                </AlertDialog.Header>
                <form action={submit} aria-busy={pending}>
                  <input type="hidden" name="slug" value={slug} />
                  <input type="hidden" name="updatedToken" value={updatedToken} />
                  <input type="hidden" name="draftToken" value={draftToken} />
                  <AlertDialog.Body className="grid gap-3">
                    <p>
                      This copies {source} of <strong className="wrap-anywhere">{title}</strong> into a new private
                      draft called <strong className="wrap-anywhere">{duplicateTitle(sourceTitle)}</strong>, with the same
                      summary, topics, body, search keywords, related guides and audience, and opens it in the editor.
                    </p>
                    <p>The copy gets its own URL and history. Its review owner and due date start empty.</p>
                    {hasUnsavedChanges && <p>Your unsaved edits aren’t copied, and they’ll be lost when the copy opens. Save first to include them.</p>}
                    {result.error && (
                      <AdminFeedback status="danger">
                        {result.error}
                        <SignInAgain state={result} retry="duplicate it again" keepsChanges={false} />
                      </AdminFeedback>
                    )}
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button type="button" variant="secondary" autoFocus onPress={close} isDisabled={pending}>Cancel</Button>
                    <Button type="submit" isPending={pending} isDisabled={pending}>
                      {pending ? "Duplicating…" : "Duplicate"}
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
