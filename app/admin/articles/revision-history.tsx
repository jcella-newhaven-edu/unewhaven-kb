"use client";

import { Disclosure } from "@heroui/react";
import { useState } from "react";
import type { AdminTopic, ArticleRevision } from "@/lib/admin/articles";
import { audienceName } from "@/lib/article-audience";
import SiteTime from "../site-time";
import { readArticleRevisionText } from "@/lib/admin/revision-actions";
import AdminFeedback, { SignInAgain } from "../admin-feedback";
import { relatedGuideTitles } from "./related-guides";
import RestoreArticleRevision from "./restore-revision";

type ComparisonVersion = Pick<
  ArticleRevision, "title" | "summary" | "slug" | "topicSlug" | "topicSlugs" | "published" | "keywords" | "relatedSlugs" | "audience"
> & {
  bodyText: string;
};
type RevisionText =
  | { status: "loading" }
  | { status: "error"; message: string; signInRequired?: boolean }
  | { status: "ready"; bodyText: string };


const revisionLabels = new Map([
  ["baseline", "Starting version"],
  ["draft", "Draft saved"],
  ["published", "Published"],
  ["restored", "Restored"],
]);

const comparisonValue = "rounded-md border border-kb-line bg-kb-panel px-2 py-1.5 text-sm whitespace-pre-wrap wrap-anywhere";

function RevisionComparison({ current, revision, topicsBySlug, guideTitles }: {
  current: ComparisonVersion;
  revision: ComparisonVersion & Pick<ArticleRevision, "bodyChanged" | "bodyTextChanged">;
  topicsBySlug: Map<string, string>;
  guideTitles: ReadonlyMap<string, string>;
}) {
  function topicName(slug: string) {
    return topicsBySlug.get(slug) ?? slug;
  }

  function otherTopics(version: ComparisonVersion) {
    return version.topicSlugs.filter((slug) => slug !== version.topicSlug).sort();
  }

  const currentTopics = otherTopics(current);
  const revisionTopics = otherTopics(revision);
  const richTextDiffers = revision.bodyChanged && !revision.bodyTextChanged;
  const changes = [
    { label: "Title", before: current.title, after: revision.title },
    { label: "Summary", before: current.summary, after: revision.summary },
    { label: "Article URL slug", before: current.slug, after: revision.slug },
    { label: "Primary topic", before: topicName(current.topicSlug), after: topicName(revision.topicSlug), changed: current.topicSlug !== revision.topicSlug },
    {
      label: "Additional topics",
      before: currentTopics.map(topicName).join(" · "),
      after: revisionTopics.map(topicName).join(" · "),
      changed: currentTopics.join("\0") !== revisionTopics.join("\0"),
    },
    { label: "Search keywords", before: current.keywords.join(", "), after: revision.keywords.join(", ") },
    {
      label: "Related guides",
      before: relatedGuideTitles(current.relatedSlugs, guideTitles),
      after: relatedGuideTitles(revision.relatedSlugs, guideTitles),
      changed: current.relatedSlugs.join("\0") !== revision.relatedSlugs.join("\0"),
    },
    { label: "Audience", before: audienceName(current.audience), after: audienceName(revision.audience) },
    { label: "Publication status", before: current.published ? "Published" : "Draft", after: revision.published ? "Published" : "Draft" },
    { label: "Body text", before: current.bodyText, after: revision.bodyText, scrollable: true },
  ].filter(({ before, after, changed }) => changed ?? (before !== after));

  if (!changes.length && !richTextDiffers) {
    return <p className="text-xs text-kb-muted">The text and article settings match the current saved version.</p>;
  }

  return (
    <div className="grid gap-3">
      {richTextDiffers && <p className="text-xs text-kb-muted">Formatting, links, or media differ from the current saved version.</p>}
      {changes.map(({ label, before, after, scrollable }) => {
        const valueClass = scrollable ? `${comparisonValue} max-h-48 overflow-y-auto focus-visible:outline-2 focus-visible:outline-focus` : comparisonValue;
        return (
          <div key={label} className="grid gap-1.5">
            <h5 className="text-sm font-semibold text-kb-heading">{label}</h5>
            <dl className="grid gap-1.5">
              <div>
                <dt className="mb-1 text-xs text-kb-muted">Current saved version</dt>
                <dd className={valueClass} tabIndex={scrollable ? 0 : undefined}>{before || "Empty"}</dd>
              </div>
              <div>
                <dt className="mb-1 text-xs text-kb-muted">This revision</dt>
                <dd className={valueClass} tabIndex={scrollable ? 0 : undefined}>{after || "Empty"}</dd>
              </div>
            </dl>
          </div>
        );
      })}
    </div>
  );
}

function RevisionDetails({ current, revision, text, topicsBySlug, guideTitles, onRetry }: {
  current: ComparisonVersion;
  revision: ArticleRevision;
  text: RevisionText | undefined;
  topicsBySlug: Map<string, string>;
  guideTitles: ReadonlyMap<string, string>;
  onRetry: () => void;
}) {
  if (!revision.bodyTextChanged) {
    return <RevisionComparison current={current} revision={{ ...revision, bodyText: current.bodyText }} topicsBySlug={topicsBySlug} guideTitles={guideTitles} />;
  }
  if (text?.status === "ready") {
    return <RevisionComparison current={current} revision={{ ...revision, bodyText: text.bodyText }} topicsBySlug={topicsBySlug} guideTitles={guideTitles} />;
  }
  if (text?.status === "error") {
    return (
      <div className="grid gap-2">
        <AdminFeedback status="danger">
          {text.message}
          <SignInAgain state={text} retry="try again" keepsChanges={false} />
        </AdminFeedback>
        <button type="button" onClick={onRetry} className="justify-self-start rounded-md px-1.5 py-1 text-xs font-semibold text-kb-heading underline hover:bg-kb-hover">
          Try again
        </button>
      </div>
    );
  }
  return <p className="text-xs text-kb-muted" role="status">Loading this revision…</p>;
}

export default function ArticleRevisions({
  current, revisions, hasOlder, limit, topics, guideTitles = new Map(), version, showAttribution,
}: {
  current: ComparisonVersion;
  revisions: ArticleRevision[];
  hasOlder: boolean;
  limit: number;
  topics: AdminTopic[];
  /** Titles of the articles revisions name as related guides, by slug. */
  guideTitles?: ReadonlyMap<string, string>;
  version: { slug: string; updatedToken: string; draftToken: string; published: boolean };
  showAttribution: boolean;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<string, RevisionText>>({});
  const topicsBySlug = new Map(topics.map(({ slug, title }) => [slug, title]));

  // Merging a draft save rewrites a revision under the same id and moves its time forward.
  function textKey(revision: ArticleRevision) {
    return `${revision.id}@${revision.createdAt.toISOString()}`;
  }

  async function loadText(revision: ArticleRevision) {
    const { id } = revision;
    const key = textKey(revision);
    setTexts((loaded) => ({ ...loaded, [key]: { status: "loading" } }));
    let next: RevisionText;
    try {
      const result = await readArticleRevisionText(version.slug, id);
      next = "bodyText" in result
        ? { status: "ready", bodyText: result.bodyText }
        : { status: "error", message: result.error, signInRequired: result.signInRequired };
    } catch {
      next = { status: "error", message: "Couldn’t reach the server. Try again." };
    }
    setTexts((loaded) => ({ ...loaded, [key]: next }));
  }

  function openRevision(revision: ArticleRevision) {
    setExpanded(revision.id);
    const text = texts[textKey(revision)];
    if (revision.bodyTextChanged && (!text || text.status === "error")) void loadText(revision);
  }

  if (!revisions.length) {
    return <p className="mt-4 border-t border-kb-line pt-3 text-xs text-kb-muted">No saved revisions yet.</p>;
  }

  return (
    <Disclosure
      className="mt-4 min-w-0 border-t border-kb-line pt-2"
      isExpanded={historyOpen}
      onExpandedChange={(open) => {
        setHistoryOpen(open);
        if (!open) setExpanded(null);
      }}
    >
      <Disclosure.Heading level={3}>
        <Disclosure.Trigger type="button" className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-start text-sm font-semibold text-kb-heading hover:bg-kb-hover">
          Revision history
          <Disclosure.Indicator aria-hidden="true" />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        {historyOpen && (
          <div className="grid gap-2 pt-2">
            {revisions.map((revision) => (
              <Disclosure
                key={revision.id}
                isExpanded={expanded === revision.id}
                onExpandedChange={(open) => {
                  if (open) openRevision(revision);
                  else setExpanded(null);
                }}
                className="min-w-0 rounded-lg border border-kb-line bg-background"
              >
                <Disclosure.Heading level={4}>
                  <Disclosure.Trigger type="button" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-semibold text-kb-heading hover:bg-kb-hover">
                    <span className="min-w-0">
                      {revisionLabels.get(revision.kind) ?? "Revision"} · <SiteTime date={revision.createdAt} seconds />
                    </span>
                    <Disclosure.Indicator aria-hidden="true" />
                  </Disclosure.Trigger>
                </Disclosure.Heading>
                <Disclosure.Content>
                  {expanded === revision.id && (
                    <Disclosure.Body className="grid gap-3">
                      {showAttribution && <p className="text-xs text-kb-muted">{revision.editorName ? `Edited by ${revision.editorName}` : "Editor not recorded"}</p>}
                      <RevisionDetails
                        current={current}
                        revision={revision}
                        text={texts[textKey(revision)]}
                        topicsBySlug={topicsBySlug}
                        guideTitles={guideTitles}
                        onRetry={() => void loadText(revision)}
                      />
                      <RestoreArticleRevision {...version} revisionId={revision.id} />
                    </Disclosure.Body>
                  )}
                </Disclosure.Content>
              </Disclosure>
            ))}
            {hasOlder && (
              <p className="px-1.5 text-xs text-kb-muted">
                Showing the {limit} most recent revisions. Older revisions are kept but not listed here.
              </p>
            )}
          </div>
        )}
      </Disclosure.Content>
    </Disclosure>
  );
}
