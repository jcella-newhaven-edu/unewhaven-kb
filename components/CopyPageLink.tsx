"use client";

import { useId, useState } from "react";
import { CheckIcon, LinkIcon } from "@heroicons/react/20/solid";

type CopyState = { status: "idle" } | { status: "copied" } | { status: "failed"; url: string };

/**
 * Copies the address of the current page, to paste into a ticket. KACE can't take the page
 * from a link, so this is how a ticket says where someone got stuck. Without clipboard access
 * (an http:// address, an older browser, a denied permission) it shows the address to copy by hand.
 */
export default function CopyPageLink() {
  const [state, setState] = useState<CopyState>({ status: "idle" });
  const fieldId = useId();

  async function copy() {
    // Clear the message first, so copying again announces it again.
    setState({ status: "idle" });
    const url = window.location.href;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(url);
      setState({ status: "copied" });
    } catch {
      setState({ status: "failed", url });
    }
  }

  return (
    <div className="mt-3 print:hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <button
          type="button"
          onClick={copy}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-[0.625rem] border border-kb-line bg-background px-3 text-[0.8125rem] font-[650] text-kb-heading hover:border-link hover:bg-kb-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <LinkIcon aria-hidden="true" className="size-4 flex-none" />
          Copy link to this page
        </button>
        {state.status === "copied" && (
          <span aria-hidden="true" className="inline-flex items-center gap-1 text-[0.8125rem] font-[650] text-kb-heading">
            <CheckIcon className="size-4 flex-none" /> Copied
          </span>
        )}
      </div>
      <p role="status" className={state.status === "failed" ? "mt-2 text-sm leading-[1.45] text-kb-heading" : "sr-only"}>
        {state.status === "copied" && "Link copied. Paste it into your ticket."}
        {state.status === "failed" && "Couldn’t copy the link. Copy the address below and paste it into your ticket."}
      </p>
      {state.status === "failed" && (
        <>
          <label htmlFor={fieldId} className="sr-only">Link to this page</label>
          <input
            id={fieldId}
            type="text"
            readOnly
            value={state.url}
            onFocus={(event) => event.currentTarget.select()}
            className="mt-1.5 min-h-10 w-full min-w-0 rounded-field border border-field-border bg-field px-2.5 py-2 text-sm text-foreground touch:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          />
        </>
      )}
    </div>
  );
}
