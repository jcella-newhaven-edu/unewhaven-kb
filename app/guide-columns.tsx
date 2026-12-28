import Link from "next/link";
import AudienceBadge from "@/components/AudienceBadge";
import { keepHyphenatedWords } from "@/components/text-wrap";
import type { GuideLink } from "@/lib/browse-links";
import { browseFocus } from "./browse-styles";

// Static class names, so Tailwind finds them. The widths are the list's own: an ancestor must be
// a @container/guides. Three columns need about 17rem each, so long titles wrap at most once.
const columnClasses = {
  2: "@min-[36rem]/guides:columns-2",
  3: "@min-[36rem]/guides:columns-2 @min-[56rem]/guides:columns-3",
};

/**
 * Guide titles as links, in columns that run top to bottom, so an A to Z list reads down the
 * first column, then the next. Used by the Topics and All guides pages. Links are 44px tall on phones
 * and touch screens. A guide that isn't for everyone has its audience label after the title, inside
 * the link, so the link's name says who it's for.
 */
export default function GuideColumns({ guides, columns = 2 }: { guides: readonly GuideLink[]; columns?: 2 | 3 }) {
  if (guides.length === 0) return <p className="py-1.5 text-sm text-kb-muted">No guides published here yet.</p>;
  return (
    <ul role="list" className={`gap-x-10 ${columnClasses[columns]}`}>
      {guides.map((guide) => (
        <li key={guide.slug} className="break-inside-avoid">
          <Link
            href={guide.href}
            className={`flex min-h-8 items-center rounded-sm py-1 text-[0.9375rem] leading-[1.4] font-[560] text-pretty text-link underline-offset-4 wrap-anywhere hover:underline max-[49.375rem]:min-h-11 max-[49.375rem]:py-2 pointer-coarse:min-h-11 pointer-coarse:py-2 ${browseFocus}`}
          >
            {/* One flex item, so the no-wrap spans and the label stay inline. */}
            <span>
              {keepHyphenatedWords(guide.title)}
              <AudienceBadge audience={guide.audience} separated className="ms-1 align-[0.0625rem]" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
