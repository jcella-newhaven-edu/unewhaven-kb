"use client";

import { PrinterIcon } from "@heroicons/react/20/solid";

/**
 * Opens the browser's print dialog for the article. globals.css lays the page out for paper: the
 * site's header, navigation and this button are left out, and every tab and accordion section is
 * shown. Its name, "Print this guide", starts with the visible "Print" (WCAG 2.5.3).
 */
export default function PrintButton({ className = "" }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-[0.625rem] border border-kb-line bg-background px-3 text-[0.8125rem] font-[650] text-kb-heading hover:border-link hover:bg-kb-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-[49.375rem]:min-h-11 pointer-coarse:min-h-11 print:hidden ${className}`}
    >
      <PrinterIcon aria-hidden="true" className="size-4 flex-none" />
      Print <span className="sr-only">this guide</span>
    </button>
  );
}
