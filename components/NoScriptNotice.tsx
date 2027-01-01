import { ExclamationTriangleIcon } from "@heroicons/react/20/solid";

/** What a browser with JavaScript turned off shows below the header. */
export const NO_SCRIPT_MESSAGE =
  "This knowledge base needs JavaScript to show its guides, topics and search results. Turn JavaScript on in your browser’s settings, then reload the page.";

/**
 * The public pages need JavaScript: their content is rendered at request time and streamed in, and
 * the browser only shows it once React's scripts run, so without them a page stays on its
 * "Loading…" placeholder. This says so, in the layout's place for service alerts and in a
 * warning's colours, like the alert banner (components/SiteAlertBanner.tsx). A browser that runs
 * scripts ignores it.
 */
export default function NoScriptNotice() {
  return (
    <noscript>
      <div className="kb-shell mt-3 print:hidden">
        <p className="flex items-start gap-2.5 rounded-xl border border-s-4 border-kb-warning-edge bg-kb-warning-bg px-3.5 py-2.5 text-sm leading-normal text-kb-heading">
          <ExclamationTriangleIcon aria-hidden="true" className="mt-0.5 size-4.5 flex-none text-kb-warning-icon" />
          <span className="min-w-0">
            <strong className="font-extrabold">JavaScript is turned off:</strong> {NO_SCRIPT_MESSAGE}
          </span>
        </p>
      </div>
    </noscript>
  );
}
