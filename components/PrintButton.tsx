"use client";

import { Button } from "@heroui/react";
import { PrinterIcon } from "@heroicons/react/20/solid";
import { buttonStyles } from "./button-styles";

/**
 * Opens the browser's print dialog for the article. globals.css lays the page out for paper: the
 * site's header, navigation and this button are left out, and every tab and accordion section is
 * shown. Its name, "Print this guide", starts with the visible "Print" (WCAG 2.5.3). HeroUI's
 * small outline button, 44px tall on phones and touch screens.
 */
export default function PrintButton({ className = "" }: { className?: string }) {
  return (
    <Button type="button" variant="outline" size="sm" onPress={() => window.print()} className={`${buttonStyles.outline} print:hidden ${className}`}>
      <PrinterIcon aria-hidden="true" />
      Print <span className="sr-only">this guide</span>
    </Button>
  );
}
