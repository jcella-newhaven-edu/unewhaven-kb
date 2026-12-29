/**
 * A label that keeps its width when it turns bold: an invisible bold copy under it, in the same grid
 * cell, sets the width, so a tab or link that becomes current doesn't nudge the ones beside it. The
 * copy is hidden from screen readers too, and find in page skips it.
 *
 * The shown label takes its weight from the element around it (an article tab or a header link is
 * bold when it's selected or current); `bold` makes it bold itself, for an element whose other
 * text, such as a count, stays at its own weight.
 */
export default function BoldSafeLabel({ children, bold = false }: { children: string; bold?: boolean }) {
  return (
    <span className="inline-grid justify-items-center">
      <span className={`col-start-1 row-start-1${bold ? " font-bold" : ""}`}>{children}</span>
      <span aria-hidden="true" className="invisible col-start-1 row-start-1 font-bold">{children}</span>
    </span>
  );
}
