"use client";

import { useActionState } from "react";
import { Button, Description, FieldError, Input, Label, Modal, TextField } from "@heroui/react";
import { markArticleReviewed } from "@/lib/admin/review-actions";
import AdminFeedback, { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";

const markReviewed = keepFormOnFailure(markArticleReviewed);

/**
 * The Mark reviewed dialog, opened from an Articles dashboard row's More actions menu (isOpen and
 * onOpenChange). It asks for the next review date, which may be left blank.
 */
export default function MarkReviewed({
  slug,
  title,
  updatedToken,
  reviewToken,
  returnQuery,
  isOpen,
  onOpenChange,
}: {
  slug: string;
  title: string;
  updatedToken: string;
  reviewToken: string;
  returnQuery: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [result, review, pending] = useActionState(markReviewed, {});
  const dateError = result.fieldErrors?.reviewDueOn;

  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Backdrop isDismissable={!pending} isKeyboardDismissDisabled={pending}>
        <Modal.Container>
          <Modal.Dialog>
            {({ close }) => (
              <>
                <Modal.Header>
                  <Modal.Heading className={adminStyles.dialogHeading}>Mark article reviewed</Modal.Heading>
                </Modal.Header>
                <form action={review} aria-busy={pending} onResetCapture={(event) => event.preventDefault()}>
                  <input type="hidden" name="slug" value={slug} />
                  <input type="hidden" name="updatedToken" value={updatedToken} />
                  <input type="hidden" name="reviewToken" value={reviewToken} />
                  <input type="hidden" name="returnQuery" value={returnQuery} />
                  <Modal.Body className="grid gap-3">
                    <p className="text-sm font-semibold text-kb-heading wrap-anywhere">{title}</p>
                    <TextField className={adminStyles.field} name="reviewDueOn" isInvalid={!!dateError}>
                      <Label>Next review date</Label>
                      <Input type="date" max="9999-12-31" />
                      <Description>Leave blank to clear the current due date.</Description>
                      {dateError && <FieldError>{dateError}</FieldError>}
                    </TextField>
                    {result.error && (
                      <AdminFeedback status="danger">
                        {result.error}
                        <SignInAgain state={result} retry="mark it reviewed again" keepsChanges={false} />
                      </AdminFeedback>
                    )}
                  </Modal.Body>
                  <Modal.Footer>
                    <Button type="button" variant="secondary" onPress={close} isDisabled={pending}>Cancel</Button>
                    <Button type="submit" isPending={pending} isDisabled={pending}>Mark reviewed</Button>
                  </Modal.Footer>
                </form>
              </>
            )}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
