import Link from "next/link";
import { ArrowUpRightIcon, ChevronRightIcon } from "@heroicons/react/20/solid";
import { guideCount } from "@/lib/browse-links";
import type { GettingStartedCard } from "@/lib/data/getting-started";
import { externalSite, gettingStartedHref, introParagraphs } from "@/lib/getting-started";

/** The Getting started page's intro line, which is also its description for search results and link previews. */
export const GETTING_STARTED_INTRO = "Guides for your first days at the University, by group.";

/**
 * One card per group. The title is the link, stretched over the whole card, so the card is one
 * target but its name is just the title. A link to another site has the same arrow as the Help Desk
 * link and names the site it goes to, so it's clear before choosing it that it leaves this site.
 */
export default function GroupCards({ groups }: { groups: GettingStartedCard[] }) {
  return (
    <ul role="list" className="mt-7 grid max-w-[66rem] gap-4 max-[33.125rem]:mt-5 min-[40rem]:grid-cols-2 min-[64rem]:grid-cols-3">
      {groups.map((group) => {
        const external = group.externalUrl !== null;
        const [intro] = introParagraphs(group.intro);
        return (
          <li
            key={group.slug}
            className="group relative flex min-h-36 flex-col rounded-2xl border border-kb-line bg-kb-panel px-5 py-4.5 hover:border-link hover:bg-kb-hover has-[a:focus-visible]:outline-3 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-focus max-[33.125rem]:p-4"
          >
            <h2 className="text-lg leading-[1.25] font-[720] tracking-[-0.025em] text-kb-heading wrap-anywhere">
              {external ? (
                <a href={group.externalUrl!} className="underline-offset-4 outline-none group-hover:underline after:absolute after:inset-0 after:rounded-2xl">
                  {group.title}
                  <ArrowUpRightIcon aria-hidden="true" className="ms-1 inline size-4 align-[-0.125em]" />
                </a>
              ) : (
                <Link href={gettingStartedHref(group.slug)} className="underline-offset-4 outline-none group-hover:underline after:absolute after:inset-0 after:rounded-2xl">
                  {group.title}
                </Link>
              )}
            </h2>
            {intro && <p className="mt-1.5 line-clamp-4 text-sm leading-[1.5] text-kb-muted wrap-anywhere">{intro}</p>}
            <p className="mt-auto flex items-center gap-1 pt-4 text-[0.8125rem] font-[650] text-link wrap-anywhere">
              {external ? (
                <>
                  {externalSite(group.externalUrl!)}
                  <ArrowUpRightIcon aria-hidden="true" className="size-3.5 flex-none" />
                </>
              ) : (
                <>
                  {guideCount(group.guideCount)}
                  <ChevronRightIcon aria-hidden="true" className="size-4 flex-none rtl:rotate-180" />
                </>
              )}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
