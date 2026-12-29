"use client";

import { useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Chip, Tag, TagGroup } from "@heroui/react";
import { AcademicCapIcon, AdjustmentsHorizontalIcon, BriefcaseIcon, Squares2X2Icon, UserGroupIcon } from "@heroicons/react/20/solid";
import TopicIcon from "@/components/TopicIcon";
import type { AudienceFilter } from "@/lib/article-audience";
import { guideCount } from "@/lib/browse-links";
import { SidebarPicker } from "../browse-sidebar";
import { browseStyles, sidebarLink } from "../browse-styles";
import { markSearchSubmitted, SearchResultsLink } from "./search-focus";

/** An Audience choice as the page offers it: its count and the address that chooses it. */
export type AudienceChoice = { value: AudienceFilter; label: string; count: number; href: string };

/** A Topic choice: a top-level topic, or null for All topics. */
export type TopicChoice = { slug: string | null; title: string; icon: string | null; count: number; href: string };

export type RefineProps = {
  audiences: AudienceChoice[];
  selectedAudience: AudienceFilter;
  topics: TopicChoice[];
  selectedTopic: string | null;
  /** Whether the counts are of only the first results: the search found more than it lists. */
  countsCapped: boolean;
  /** Under the counts when they are capped: "Counts are of the first 50 matches." */
  cappedNote: string;
};

// The rows are the Topics page's "Choose a topic" rows (sidebarLink).
const row = sidebarLink();
const groupHeading = "mb-1 ps-2.5 text-xs leading-snug font-bold tracking-wide text-kb-muted uppercase";

const audienceIcons = { all: UserGroupIcon, students: AcademicCapIcon, "faculty-staff": BriefcaseIcon } as const;

/** A bare number on screen; screen readers hear ", 17 guides" after the choice's name. */
function Count({ n }: { n: number }) {
  return (
    <span className={browseStyles.sidebarCount}>
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">, {guideCount(n)}</span>
    </span>
  );
}

const noSubscribe = () => () => {};

/**
 * Whether the page has hydrated: false while server-rendered and while hydrating, true after.
 * The TagGroup below works only with scripts, so until then the same choices are links.
 */
function useHydrated() {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}

/**
 * The Audience filter as HeroUI's TagGroup with single selection: a short, fixed set of choices
 * that arrow keys move through and Enter or Space chooses, with the chosen one announced as
 * selected. Choosing one is a new search at its address (the page re-renders with it), and the new
 * result count takes focus, as after the search form.
 *
 * A TagGroup does nothing without scripts, so the server renders the choices as links to the same
 * addresses, looking the same, with the chosen one marked aria-current: they work without
 * JavaScript and on a slow phone before the page hydrates, when the TagGroup takes their place.
 */
function AudienceChoices({ idPrefix, audiences, selected }: { idPrefix: string; audiences: AudienceChoice[]; selected: AudienceFilter }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const headingId = `${idPrefix}-audience-heading`;
  const content = (value: AudienceFilter, label: string, count: number) => {
    const Icon = audienceIcons[value];
    return (
      <>
        <Icon aria-hidden="true" className="size-4 flex-none text-link" />
        <span className="min-w-0 wrap-anywhere">{label}</span>
        <Count n={count} />
      </>
    );
  };

  if (!hydrated) {
    return (
      <nav aria-labelledby={headingId}>
        <h3 id={headingId} className={groupHeading}>Audience</h3>
        <ul role="list" className="grid gap-0.5">
          {audiences.map(({ value, label, count, href }) => (
            <li key={value}>
              <SearchResultsLink
                href={href}
                aria-current={value === selected ? "page" : undefined}
                className={row}
              >
                {content(value, label, count)}
              </SearchResultsLink>
            </li>
          ))}
        </ul>
      </nav>
    );
  }

  return (
    <div>
      <h3 id={headingId} className={groupHeading}>Audience</h3>
      <TagGroup
        aria-labelledby={headingId}
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={[selected]}
        onSelectionChange={(keys) => {
          if (keys === "all") return;
          const choice = audiences.find(({ value }) => keys.has(value));
          if (!choice || choice.value === selected) return;
          markSearchSubmitted();
          router.push(choice.href);
        }}
      >
        <TagGroup.List className="flex-col flex-nowrap gap-0.5">
          {audiences.map(({ value, label, count }) => (
            <Tag
              key={value}
              id={value}
              // The row's name, said in full: "Students, 12 guides". Typing its first letters still finds it.
              textValue={`${label}, ${guideCount(count)}`}
              className={`${row} bg-transparent`}
            >
              {content(value, label, count)}
            </Tag>
          ))}
        </TagGroup.List>
      </TagGroup>
    </div>
  );
}

/**
 * The Topic filter as a list of links, like the Topics page's: one per topic with results, each an
 * address of its own that works without scripts, opens in a new tab and is announced as a link,
 * with the current one marked aria-current. A TagGroup's grid can't hold links.
 */
function TopicChoices({ idPrefix, topics, selected }: { idPrefix: string; topics: TopicChoice[]; selected: string | null }) {
  const headingId = `${idPrefix}-topic-heading`;
  return (
    <nav aria-labelledby={headingId}>
      <h3 id={headingId} className={groupHeading}>Topic</h3>
      <ul role="list" className="grid gap-0.5">
        {topics.map(({ slug, title, icon, count, href }) => (
          <li key={slug ?? ""} className={slug === null ? "mb-1 border-b border-kb-line pb-1" : undefined}>
            <SearchResultsLink
              href={href}
              aria-current={slug === selected ? "page" : undefined}
              className={row}
            >
              {slug === null
                ? <Squares2X2Icon aria-hidden="true" className="size-4 flex-none text-link" />
                : <TopicIcon icon={icon} drawing="micro" className="size-4 flex-none text-link" />}
              <span className="min-w-0 wrap-anywhere">{title}</span>
              <Count n={count} />
            </SearchResultsLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function RefineChoices({ idPrefix, ...props }: RefineProps & { idPrefix: string }) {
  return (
    <div className="grid gap-5">
      <AudienceChoices idPrefix={idPrefix} audiences={props.audiences} selected={props.selectedAudience} />
      <TopicChoices idPrefix={idPrefix} topics={props.topics} selected={props.selectedTopic} />
      {props.countsCapped && <p className="ps-2.5 text-xs leading-normal text-kb-muted">{props.cappedNote}</p>}
    </div>
  );
}

/** The "Refine results" column beside the results, from the tablet width (BrowseSidebarLayout's rail). */
export function RefineColumn(props: RefineProps) {
  return (
    <section aria-labelledby="refine-heading">
      <h2 id="refine-heading" className={browseStyles.sidebarHeading}>Refine results</h2>
      <RefineChoices idPrefix="refine" {...props} />
    </section>
  );
}

/**
 * Narrower, the same choices in the layout's picker above the results, closed until opened, so the
 * results start near the top of a phone's screen. Its button says how many filters are on and which.
 */
export function FiltersDisclosure({ activeCount, summary, ...props }: RefineProps & { activeCount: number; summary: string }) {
  return (
    <SidebarPicker
      headingLevel={2}
      trigger={
        <>
          <AdjustmentsHorizontalIcon aria-hidden="true" className="size-5 flex-none text-link" />
          <span className="grid min-w-0 flex-1">
            <span className="flex items-center gap-2 text-md leading-snug font-bold text-kb-heading">
              Filters
              {/* The spaces between the parts are for the button's name; the layout drops them on screen. */}
              {activeCount > 0 && (
                <>
                  <span className="sr-only">,</span>{" "}
                  <Chip size="sm" className="rounded-full bg-kb-highlight px-2 text-xs font-bold text-kb-heading">{`${activeCount} active`}</Chip>
                </>
              )}
            </span>
            <span className="sr-only">.</span>{" "}
            <span className="text-sm leading-snug text-kb-muted wrap-anywhere">{summary}</span>
          </span>
        </>
      }
    >
      <div className="pt-1">
        <RefineChoices idPrefix="filters" {...props} />
      </div>
    </SidebarPicker>
  );
}
