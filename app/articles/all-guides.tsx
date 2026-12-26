import Link from "next/link";
import { ChevronDownIcon, ChevronRightIcon, Squares2X2Icon } from "@heroicons/react/24/outline";
import TopicIcon from "@/components/TopicIcon";
import { keepHyphenatedWords, withLastWord } from "@/components/text-wrap";
import { browseFocus, browseStyles } from "../browse-styles";
import {
  guideCount,
  selectTopic,
  visibleTopics,
  type GuideGroups,
  type GuideLink,
  type SubtopicGroup,
  type TopicGroup,
} from "./guide-groups";
import { allGuidesHref } from "./guides-href";
import SelectionChange from "./selection-change";

/** The page's H1, in page.tsx. SelectionChange moves focus to it after returning to every guide. */
export const ALL_GUIDES_HEADING_ID = "all-guides-heading";
const chosenHeadingId = "chosen-topic-heading";

/**
 * The All guides page body: a sticky "Topics" sidebar (styled like the one on article pages)
 * beside every guide title, grouped under topic (H2) and subtopic (H3) headings, in two columns
 * where the list is wide enough. ?topic= narrows the list to one topic or subtopic. On phones the
 * sidebar is a disclosure at the top that names the current choice, so it is never stranded below
 * the whole list. Every choice is a plain link, so no client JavaScript is needed; with it,
 * SelectionChange announces each new choice and keeps keyboard focus on the page.
 */
export default function AllGuides({ groups, selectedSlug }: { groups: GuideGroups; selectedSlug?: string }) {
  if (groups.total === 0) return <p className={browseStyles.status}>No guides published yet.</p>;

  const selection = selectTopic(groups.topics, selectedSlug);
  const topics = visibleTopics(groups.topics, selection);
  // The chosen topic as shown, with its empty subtopics left out.
  const chosen = selection.kind === "topic" || selection.kind === "subtopic"
    ? topics.find((topic) => topic.slug === selection.topic.slug)!
    : undefined;
  const subtopic = selection.kind === "subtopic" ? selection.subtopic : undefined;
  const current = subtopic ?? chosen;
  const currentLabel = current?.title ?? "All guides";
  const currentCount = subtopic ? subtopic.guides.length : chosen ? chosen.allGuides.length : groups.total;
  const nav = { topics, total: groups.total, currentSlug: current?.slug, parentSlug: subtopic ? chosen?.slug : undefined };
  const announcement = current
    ? `Showing ${current.title}${subtopic && chosen ? ` in ${chosen.title}` : ""}: ${guideCount(currentCount)}`
    : selection.kind === "unknown"
      ? `There’s no topic called “${shorten(selection.slug)}”, so every guide is shown: ${guideCount(currentCount)}`
      : `Showing all guides: ${guideCount(currentCount)}`;

  return (
    <>
      <SelectionChange message={announcement} focusId={current ? chosenHeadingId : ALL_GUIDES_HEADING_ID} />
      <div className="mt-7 grid items-start gap-x-10 max-[49.375rem]:mt-5 min-[49.375rem]:grid-cols-[15.5rem_minmax(0,1fr)] max-[66.875rem]:gap-x-7 max-[66.875rem]:min-[49.375rem]:grid-cols-[13rem_minmax(0,1fr)]">
        {/* Wide screens. Only the chosen topic shows its subtopics, so the list stays short enough to fit beside the guides. */}
        {/* ps-1 (offset by -ms-1) leaves room inside the scroll box for the links' focus outline. */}
        <div className="sticky top-[calc(var(--kb-header-height)+1.5rem)] -ms-1 max-h-[calc(100dvh-var(--kb-header-height)-3rem)] overflow-y-auto border-e border-kb-line ps-1 pe-3 pb-4 scrollbar-thin max-[49.375rem]:hidden">
          <nav aria-labelledby="all-guides-topics">
            <h2 id="all-guides-topics" className="mb-2 ps-2.5 text-sm leading-[1.4] font-[720] text-kb-heading">Topics</h2>
            <TopicNavList {...nav} openTopic={chosen?.slug ?? null} />
          </nav>
        </div>

        {/* Phones: the same list, opened on purpose, so it shows every subtopic. The key remounts it,
            closed, after each choice; otherwise a client-side navigation keeps it open over the list. */}
        <details key={selectedSlug ?? ""} className="group/picker mb-6 rounded-xl border border-kb-line bg-background open:bg-kb-panel/40 min-[49.375rem]:hidden">
          <summary className={`flex min-h-13 cursor-pointer list-none items-center gap-3 rounded-xl px-3.75 py-2 group-open/picker:rounded-b-none hover:bg-kb-hover [&::-webkit-details-marker]:hidden ${browseFocus}`}>
            <span className="grid min-w-0 flex-1">
              <span className="text-xs leading-[1.4] font-[650] text-kb-muted">Showing</span>
              <span className="text-[0.9375rem] leading-[1.35] font-[680] text-kb-heading wrap-anywhere">
                {withLastWord(currentLabel, <span className="font-normal text-kb-muted"> ({currentCount})</span>)}
              </span>
            </span>
            <span className="text-[0.8125rem] font-[650] text-link group-open/picker:hidden">Change</span>
            <span className="hidden text-[0.8125rem] font-[650] text-link group-open/picker:inline">Close</span>
            <ChevronDownIcon aria-hidden="true" className="size-4 flex-none text-kb-muted group-open/picker:rotate-180" />
          </summary>
          <nav aria-label="Choose a topic" className="border-t border-kb-line p-2">
            <TopicNavList {...nav} />
          </nav>
        </details>

        <div className="@container/guides min-w-0">
          {selection.kind === "unknown" && (
            <p role="status" className="mb-6 rounded-xl border border-kb-line bg-kb-panel px-4 py-3 text-sm leading-normal text-kb-muted wrap-anywhere">
              There’s no topic called “{shorten(selection.slug)}”, so every guide is shown.
            </p>
          )}
          {chosen ? (
            <ChosenTopic topic={chosen} subtopic={subtopic} />
          ) : (
            <div className="grid gap-9 max-[33.125rem]:gap-7">
              {topics.map((topic) => <TopicSection key={topic.slug} topic={topic} />)}
              {groups.otherGuides.length > 0 && <OtherGuides guides={groups.otherGuides} />}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

const shorten = (text: string) => (text.length > 80 ? `${text.slice(0, 80)}…` : text);

const navLink = [
  "flex min-h-9 items-center gap-2 rounded-md px-2.5 py-1.5 text-[0.8125rem] leading-[1.35] text-kb-heading no-underline hover:bg-kb-hover",
  "max-[49.375rem]:min-h-11 max-[49.375rem]:text-[0.9375rem] pointer-coarse:min-h-11",
  "aria-[current=page]:bg-kb-highlight aria-[current=page]:font-[700] aria-[current=page]:shadow-[inset_3px_0_0_var(--link)]",
  browseFocus,
].join(" ");
const navCount = "ms-auto ps-2 text-xs tabular-nums text-kb-muted max-[49.375rem]:text-[0.8125rem]";

/**
 * openTopic: the one topic whose subtopics are listed (null for none); left out, every topic's are.
 * The link to the page as shown is aria-current="page"; with a subtopic chosen, its topic is "true".
 */
function TopicNavList({ topics, total, currentSlug, parentSlug, openTopic }: {
  topics: TopicGroup[];
  total: number;
  currentSlug?: string;
  parentSlug?: string;
  openTopic?: string | null;
}) {
  const ariaCurrent = (slug?: string) =>
    slug === currentSlug ? ("page" as const) : slug && slug === parentSlug ? ("true" as const) : undefined;
  return (
    <ul role="list" className="grid gap-0.5">
      <li className="mb-1.5 border-b border-kb-line pb-1.5">
        <Link href={allGuidesHref()} aria-current={ariaCurrent(undefined)} className={`${navLink} font-[650]`}>
          <Squares2X2Icon aria-hidden="true" className="size-4 flex-none text-link" />
          <span className="min-w-0 wrap-anywhere">All guides</span>
          <Count n={total} className={navCount} />
        </Link>
      </li>
      {topics.map((topic) => (
        <li key={topic.slug}>
          <Link href={allGuidesHref(topic.slug)} aria-current={ariaCurrent(topic.slug)} className={`${navLink} font-[620]`}>
            <TopicIcon icon={topic.icon} className="size-4 flex-none text-link" />
            <span className="min-w-0 wrap-anywhere">{keepHyphenatedWords(topic.title)}</span>
            <Count n={topic.allGuides.length} className={navCount} />
          </Link>
          {topic.subtopics.length > 0 && (openTopic === undefined || openTopic === topic.slug) && (
            <ul role="list" aria-label={`${topic.title} subtopics`} className="ms-[1.15rem] mt-0.5 mb-1 grid gap-0.5 border-s border-kb-line ps-1.5">
              {topic.subtopics.map((s) => (
                <li key={s.slug}>
                  <Link
                    href={allGuidesHref(s.slug)}
                    aria-current={ariaCurrent(s.slug)}
                    className={`${navLink} text-kb-muted aria-[current=page]:text-kb-heading`}
                  >
                    <span className="min-w-0 wrap-anywhere">{keepHyphenatedWords(s.title)}</span>
                    <Count n={s.guides.length} className={navCount} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

/** A bare number on screen; screen readers hear "17 guides" rather than "17". */
function Count({ n, className }: { n: number; className: string }) {
  return (
    <span className={className}>
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{guideCount(n)}</span>
    </span>
  );
}

function GroupIcon({ icon }: { icon: string }) {
  return (
    <span aria-hidden="true" className="grid size-8 flex-none place-items-center rounded-[0.5625rem] bg-kb-highlight text-link">
      <TopicIcon icon={icon} className="size-4.5" />
    </span>
  );
}

const sectionClass = "not-first:border-t not-first:border-kb-line not-first:pt-7 max-[33.125rem]:not-first:pt-6";
const sectionHeading = "text-xl leading-[1.2] font-[720] tracking-[-0.035em] text-kb-heading wrap-anywhere";

function TopicSection({ topic }: { topic: TopicGroup }) {
  const headingId = `guides-in-${topic.slug}`;
  return (
    <section aria-labelledby={headingId} className={sectionClass}>
      {/* The title and count wrap inside their own box, so the link always stays at the end of the first row. */}
      <div className="mb-3 flex items-center gap-x-3">
        <GroupIcon icon={topic.icon} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <h2 id={headingId} className={sectionHeading}>{topic.title}</h2>
          <p className="text-[0.8125rem] whitespace-nowrap text-kb-muted">{guideCount(topic.allGuides.length)}</p>
        </div>
        {/* 44px tall on touch screens, with negative margins so the row stays 32px tall. Small phones show just the chevron. */}
        <Link
          href={allGuidesHref(topic.slug)}
          className={`inline-flex flex-none min-h-8 items-center gap-1 rounded-sm text-[0.8125rem] font-[650] whitespace-nowrap text-link underline-offset-4 hover:underline max-[49.375rem]:min-h-11 pointer-coarse:min-h-11 max-[49.375rem]:-my-1.5 pointer-coarse:-my-1.5 max-[33.125rem]:-me-2.5 max-[33.125rem]:size-11 max-[33.125rem]:justify-center max-[33.125rem]:rounded-lg ${browseFocus}`}
        >
          <span className="max-[33.125rem]:sr-only">Only this topic</span>
          <span className="sr-only">: {topic.title}</span>
          <ChevronRightIcon aria-hidden="true" className="size-3.5 flex-none max-[33.125rem]:size-5 rtl:rotate-180" />
        </Link>
      </div>
      <TopicGuides topic={topic} linkSubtopics />
    </section>
  );
}

// Not "guides-in-other", which a topic with the slug "other" would also get.
const otherGuidesHeadingId = "other-guides-heading";

function OtherGuides({ guides }: { guides: GuideLink[] }) {
  return (
    <section aria-labelledby={otherGuidesHeadingId} className={sectionClass}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <GroupIcon icon="book-open" />
        <h2 id={otherGuidesHeadingId} className={sectionHeading}>Other guides</h2>
        <p className="text-[0.8125rem] text-kb-muted">{guideCount(guides.length)}</p>
      </div>
      <GuideColumns guides={guides} />
    </section>
  );
}

/** linkSubtopics: in the full list each subtopic heading links to that subtopic alone. */
function TopicGuides({ topic, linkSubtopics = false }: { topic: TopicGroup; linkSubtopics?: boolean }) {
  return (
    <div className="grid gap-5 max-[49.375rem]:gap-2.5 pointer-coarse:gap-2.5">
      {topic.ownGuides.length > 0 && <GuideColumns guides={topic.ownGuides} />}
      {topic.subtopics.map((s) => (
        <div key={s.slug}>
          {/* Inline, so the count follows the last word of a long title wherever it wraps. */}
          <h3 className="mb-1.5 border-b border-kb-line pb-1.5 text-[0.9375rem] leading-[1.35] font-[700] text-kb-heading wrap-anywhere max-[49.375rem]:mb-0.5 max-[49.375rem]:py-2.5 pointer-coarse:mb-0.5 pointer-coarse:py-2.5">
            {linkSubtopics ? (
              <Link
                href={allGuidesHref(s.slug)}
                className={`rounded-sm text-kb-heading no-underline underline-offset-4 hover:text-link hover:underline max-[49.375rem]:py-3 pointer-coarse:py-3 ${browseFocus}`}
              >
                {keepHyphenatedWords(s.title)}
              </Link>
            ) : (
              keepHyphenatedWords(s.title)
            )}
            <Count n={s.guides.length} className="ms-2 text-[0.8125rem] font-normal whitespace-nowrap text-kb-muted" />
          </h3>
          <GuideColumns guides={s.guides} />
        </div>
      ))}
    </div>
  );
}

function GuideColumns({ guides }: { guides: GuideLink[] }) {
  if (guides.length === 0) return <p className="py-1.5 text-sm text-kb-muted">No guides published here yet.</p>;
  return (
    // Columns run top to bottom, so A to Z reads down the first column, then the second.
    <ul role="list" className="gap-x-10 @min-[36rem]/guides:columns-2">
      {guides.map((guide) => (
        <li key={guide.slug} className="break-inside-avoid">
          <Link
            href={guide.href}
            className={`flex min-h-8 items-center rounded-sm py-1 text-[0.9375rem] leading-[1.4] font-[560] text-pretty text-link underline-offset-4 wrap-anywhere hover:underline max-[49.375rem]:min-h-11 max-[49.375rem]:py-2 pointer-coarse:min-h-11 pointer-coarse:py-2 ${browseFocus}`}
          >
            {/* One flex item, so the no-wrap spans stay inline. */}
            <span>{keepHyphenatedWords(guide.title)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// The breadcrumb above the page heading links back to All guides and, from a subtopic, its topic.
// Phones get a tighter heading block: the picker above already names the choice and its count.
function ChosenTopic({ topic, subtopic }: { topic: TopicGroup; subtopic?: SubtopicGroup }) {
  const shown = subtopic ?? topic;
  const count = subtopic ? subtopic.guides.length : topic.allGuides.length;

  return (
    <section aria-labelledby={chosenHeadingId}>
      <div className="mb-5 flex items-start gap-3.5 border-b border-kb-line pb-5 max-[49.375rem]:mb-3 max-[49.375rem]:gap-3 max-[49.375rem]:pb-4">
        <span aria-hidden="true" className="mt-0.5 grid size-10 flex-none place-items-center rounded-[0.625rem] bg-kb-highlight text-link max-[49.375rem]:mt-0 max-[49.375rem]:size-8 max-[49.375rem]:rounded-[0.5625rem]">
          <TopicIcon icon={shown.icon} className="size-5 max-[49.375rem]:size-4.5" />
        </span>
        <div className="min-w-0">
          <h2 id={chosenHeadingId} tabIndex={-1} className={`rounded-sm text-2xl leading-[1.18] font-[720] tracking-[-0.045em] text-kb-heading wrap-anywhere max-[49.375rem]:py-1 max-[49.375rem]:text-xl max-[49.375rem]:leading-[1.2] max-[49.375rem]:tracking-[-0.035em] ${browseFocus}`}>
            {shown.title}
          </h2>
          {shown.description && <p className="mt-1 max-w-[40rem] text-sm leading-[1.5] text-kb-muted wrap-anywhere max-[49.375rem]:mt-0.5">{shown.description}</p>}
          <p className="mt-1 text-[0.8125rem] leading-[1.45] text-kb-muted max-[49.375rem]:hidden">
            {guideCount(count)}
            {!subtopic && topic.subtopics.length > 0 && ` · ${topic.subtopics.length} ${topic.subtopics.length === 1 ? "subtopic" : "subtopics"}`}
            {subtopic && ` in ${topic.title}`}
          </p>
        </div>
      </div>

      {subtopic ? <GuideColumns guides={subtopic.guides} /> : <TopicGuides topic={topic} />}
      {!subtopic && topic.allGuides.length === 0 && <GuideColumns guides={[]} />}
    </section>
  );
}
