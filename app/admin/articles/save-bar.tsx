"use client";

import type { ReactNode } from "react";
import { Button } from "@heroui/react";

/**
 * Save and Review and publish, again, in a bar along the bottom of the window: in a form narrower
 * than 58rem the Publication card is below the body, and in a wider one it's beside the body and
 * scrolls away with the page. There the bar is hidden while the card's Save button is wholly on
 * screen (cardSaveInView), so the same buttons don't show twice, unless focus is in the bar or the
 * review dialog is open: focus moves into the dialog, and when it closes it goes back to the button
 * that opened it, which must still be shown or focus would fall to the page. It's last in the form,
 * so once scrolled to the end it takes its own space and covers nothing. The buttons are the same
 * ones as in the Publication card: one submits the form, the other opens the same review dialog. It
 * reaches out to the window's edges, except from 64rem, where the admin menu is to the left: there
 * it spans the page's column exactly, clear of the menu, with its buttons lined up with the page's
 * left edge. The buttons wrap onto a second row if they must, and are 44px tall on phones and touch
 * screens.
 */
export default function SaveBar({
  label,
  status,
  failed,
  saveButton,
  reviewLabel,
  reviewOpen,
  onReview,
  disabled,
  cardSaveInView,
}: {
  label: string;
  /** Whether the last save worked, or where to read why it didn't. */
  status?: string;
  failed: boolean;
  saveButton: ReactNode;
  reviewLabel: string;
  reviewOpen: boolean;
  onReview: () => void;
  disabled: boolean;
  cardSaveInView: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-kb-sticky-actions=""
      data-card-save-in-view={(cardSaveInView && !reviewOpen) || undefined}
      className="sticky bottom-0 z-(--kb-z-savebar) -mx-(--kb-gutter) flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-kb-line bg-background/95 px-(--kb-gutter) pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur touch:[&>button]:min-h-11 @min-[58rem]/editor:data-card-save-in-view:not-focus-within:hidden lg:mx-0 lg:px-0"
    >
      {status && <p className={`basis-full text-sm ${failed ? "font-semibold text-danger" : "text-kb-muted"}`}>{status}</p>}
      {saveButton}
      <Button
        type="button"
        variant="secondary"
        aria-haspopup="dialog"
        aria-expanded={reviewOpen}
        isDisabled={disabled}
        onPress={onReview}
      >
        {reviewLabel}
      </Button>
    </div>
  );
}
