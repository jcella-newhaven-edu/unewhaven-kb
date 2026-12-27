import Link from "next/link";
import { Suspense } from "react";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import { errorPageStyles } from "../error-styles";
import NotFoundSuggestions from "../not-found-suggestions";

/**
 * What a search that finds nothing shows under its heading: ways to search again, links to browse,
 * recently updated articles and how to reach the Help Desk. The suggestions are optional, so the
 * rest still shows when they can't be loaded.
 */
export default function NoResults() {
  return (
    <div className="max-w-[50.625rem]">
      <p className="mt-2 max-w-[40rem] text-[0.9375rem] leading-[1.55] text-kb-muted">
        Check the spelling, try fewer or more general words, or describe what you’re trying to do
        instead of pasting an error message.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Link href="/topics" className={errorPageStyles.secondary}>Browse topics</Link>
        {/* For a guide whose name someone half remembers but didn't search for in the same words. */}
        <Link href="/articles" className={errorPageStyles.secondary}>Browse guides A to Z</Link>
      </div>
      <Suspense>
        <NotFoundSuggestions className="mt-10" />
      </Suspense>
      {/* No copy button: a link to an empty search wouldn't tell the Help Desk anything. */}
      <NeedMoreHelp showCopyLink={false} className="mt-10" />
    </div>
  );
}
