"use client";

import { useActionState } from "react";
import { Button, Description, FieldError, Input, Label, Modal, TextField } from "@heroui/react";
import { CheckBadgeIcon } from "@heroicons/react/24/outline";
import { markArticleReviewed } from "@/lib/admin/review-actions";
import AdminFeedback, { keepFormOnFailure, SignInAgain } from "../admin-feedback";
import { adminStyles } from "../admin-styles";
import { RowActionTooltip } from "../row-actions";

const markReviewed = keepFormOnFailure(markArticleReviewed);

export default function MarkReviewed({
  slug,
  title,
  updatedToken,
  reviewToken,
  returnQuery,
}: {
  slug: string;
  title: string;
  updatedToken: string;
  reviewToken: string;
  returnQuery: string;
}) {
  const [result, review, pending] = useActionState(markReviewed, {});
  const dateError = result.fieldErrors?.reviewDueOn;

  return (
    <Modal>
      <RowActionTooltip label="Mark reviewed">
        <Button type="button" size="sm" variant="outline" isIconOnly aria-label={`Mark ${title} reviewed`} className={`${adminStyles.rowAction} ${adminStyles.rowActionIcon}`}>
          <CheckBadgeIcon aria-hidden="true" />
        </Button>
      </RowActionTooltip>
      <Modal.Backdrop isDismissable={!pending} isKeyboardDismissDisabled={pending}>
        <Modal.Container>
          <Modal.Dialog>
            {({ close }) => (
              <>
                <Modal.Header>
                  <Modal.Heading>Mark article reviewed</Modal.Heading>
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
