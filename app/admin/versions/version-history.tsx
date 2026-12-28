import { Chip } from "@heroui/react";
import { ArrowUpRightIcon } from "@heroicons/react/20/solid";
import { ChangelogGroups } from "@/components/ChangelogNotes";
import { formatReleaseDate, RELEASES_URL, versionAnchor } from "@/lib/build-label";
import { UNRELEASED, type ChangelogRelease } from "@/lib/changelog";
import { ScrollToHash } from "./scroll-to-hash";

// Lists every version in the changelog, newest first, with an anchor per version (#v0.1.0) that
// the version dialog links to. Unreleased changes come first when there are any.
export function VersionHistory({ releases, currentVersion }: { releases: ChangelogRelease[]; currentVersion: string }) {
  const shown = releases.filter((release) => release.version !== UNRELEASED || release.groups.length > 0);
  return (
    // One column that never grows past the page: a long address or code name in the notes wraps
    // instead of pushing the page sideways on a phone.
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-4">
      <p className="text-sm text-kb-muted">What changed in each version of the knowledge base, from CHANGELOG.md.</p>
      {shown.map((release) => {
        const unreleased = release.version === UNRELEASED;
        const current = release.version === currentVersion;
        const headingId = `${versionAnchor(release.version)}-heading`;
        return (
          <section
            key={release.version}
            id={versionAnchor(release.version)}
            aria-labelledby={headingId}
            className={`grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border bg-kb-panel p-4 wrap-anywhere sm:p-5 ${unreleased ? "border-dashed border-kb-line" : current ? "border-accent" : "border-kb-line"}`}
          >
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 id={headingId} className="m-0 text-lg font-[680] tracking-[-0.02em] text-kb-heading">
                {unreleased ? "Not released yet" : `Version ${release.version}`}
              </h2>
              {release.date && (
                <p className="text-sm text-kb-muted">
                  Released <time dateTime={release.date}>{formatReleaseDate(release.date)}</time>
                </p>
              )}
              {current && (
                <Chip color="accent" variant="soft" size="sm">
                  <Chip.Label>This build</Chip.Label>
                </Chip>
              )}
            </div>
            {unreleased && <p className="text-sm text-kb-muted">Changes made since the last release. They are in builds of the latest code, and will be in the next version.</p>}
            <ChangelogGroups groups={release.groups} headingLevel={3} />
          </section>
        );
      })}
      <p className="text-sm">
        <a
          href={RELEASES_URL}
          className="inline-flex items-center gap-1 rounded-sm font-semibold text-link hover:underline hover:underline-offset-[0.15em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          All releases on GitHub <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
        </a>
      </p>
      <ScrollToHash />
    </div>
  );
}
