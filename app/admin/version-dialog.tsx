"use client";

import { useContext, useState } from "react";
import { Button, Link, Modal, Tooltip } from "@heroui/react";
import { InformationCircleIcon } from "@heroicons/react/24/outline";
import { ChangelogGroups, linkClass } from "@/components/ChangelogNotes";
import type { ChangelogRelease } from "@/lib/changelog";
import {
  buildLabel,
  changelogUrl,
  commitUrl,
  formatBuildTime,
  formatReleaseDate,
  shortCommit,
  VERSION_HISTORY_PATH,
  versionAnchor,
  type BuildInfo,
} from "@/lib/build-label";
import { AdminMenuRail } from "./admin-menu";
import { adminStyles } from "./admin-styles";
import { IconTooltip, ReopenAfterScroll } from "./icon-tooltip";

// The dialog's links that stand on their own (the commit, the release notes, Earlier versions) are
// 44px tall on phones and touch screens. HeroUI's Link is already inline-flex and centred.
const touchLink = "touch:min-h-11";

// Plain values that can be passed from the server; the time is an ISO string.
export type VersionDetails = {
  version: string;
  number: number | null;
  time: string | null;
  commit: string | null;
};

// The version line at the end of the admin menu on every signed-in admin page: a tooltip with the
// build details, and a dialog with what changed in this version. Its text lines up with the
// signed-in name above it. In the menu's icon rail it's an information icon, named by the version
// for screen readers, and its tooltip opens beside the rail and starts with the version. Like the
// rail's other tooltips, it opens again after a scroll while the button keeps keyboard focus.
export function VersionControl({
  details,
  release,
  unreleased,
}: {
  details: VersionDetails;
  // This version's changelog entry, or null if the changelog has none.
  release: ChangelogRelease | null;
  // Changes not in a released version yet, or null when there are none.
  unreleased: ChangelogRelease | null;
}) {
  const [isOpen, setOpen] = useState(false);
  const { collapsed, rail } = useContext(AdminMenuRail);
  const info: BuildInfo = { ...details, time: details.time ? new Date(details.time) : null };
  const { version, number, time, commit } = info;
  const label = buildLabel(info);

  return (
    <div data-menu-version="" className={`mx-1.5 px-1.5 lg:mx-3 lg:px-0 ${collapsed ? "lg:flex lg:justify-center" : ""}`}>
      <Tooltip delay={300}>
        <Button
          variant="ghost"
          size="sm"
          aria-haspopup="dialog"
          onPress={() => setOpen(true)}
          className={`-ms-1.5 h-auto min-h-0 max-w-full px-1.5 py-1 text-xs font-normal text-kb-muted tabular-nums hover:text-kb-heading touch:min-h-11 ${collapsed ? "lg:ms-0 lg:size-9 lg:min-w-9 lg:px-0 pointer-coarse:lg:size-11" : ""}`}
        >
          {collapsed && <InformationCircleIcon aria-hidden="true" className="hidden size-5 shrink-0 lg:block" />}
          <span className={`truncate ${collapsed ? "lg:sr-only" : ""}`}>{label}</span>
        </Button>
        {/* The rail scrolls on its own in a short window, and the version line is last in it, so
            the scroll that brings it into view from Tab would close its tooltip for good. */}
        <ReopenAfterScroll />
        <Tooltip.Content placement={rail ? "end" : "top start"} className="max-w-xs text-xs">
          {rail && <p className="mb-1 font-semibold tabular-nums">{label}</p>}
          {time ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 tabular-nums">
              {number !== null && (<><dt>Build</dt><dd>{number}</dd></>)}
              <dt>Built</dt>
              <dd>{formatBuildTime(time)}</dd>
              {commit && (<><dt>Commit</dt><dd className="font-mono">{shortCommit(commit)}</dd></>)}
            </dl>
          ) : (
            <p>Development server (next dev)</p>
          )}
          <p className="mt-1 opacity-80">Click for what&apos;s new</p>
        </Tooltip.Content>
      </Tooltip>

      <Modal.Backdrop isOpen={isOpen} onOpenChange={setOpen}>
        <Modal.Container scroll="inside" size="lg">
          <Modal.Dialog className="border border-kb-line bg-background">
            <Modal.Header className="border-b border-kb-line">
              <Modal.Heading className={adminStyles.dialogHeading}>What&apos;s new in {version}</Modal.Heading>
              <IconTooltip label="Close">
                <Modal.CloseTrigger aria-label="Close what's new" />
              </IconTooltip>
            </Modal.Header>
            <Modal.Body className="grid min-w-0 gap-6">
              {unreleased && (
                <section aria-labelledby="version-unreleased" className="grid gap-3 rounded-lg border border-dashed border-kb-line p-3.5">
                  <div className="grid gap-0.5">
                    <h3 id="version-unreleased" className="m-0 text-md font-semibold text-kb-heading">Not released yet</h3>
                    <p className="text-xs text-kb-muted">In this build, but not yet in a released version.</p>
                  </div>
                  <ChangelogGroups groups={unreleased.groups} headingLevel={4} />
                </section>
              )}

              <section aria-labelledby="version-current" className="grid gap-3">
                <div className="grid gap-0.5">
                  <h3 id="version-current" className="m-0 text-md font-semibold text-kb-heading">Version {version}</h3>
                  {release?.date && (
                    <p className="text-xs text-kb-muted">
                      Released <time dateTime={release.date}>{formatReleaseDate(release.date)}</time>
                    </p>
                  )}
                </div>
                {release ? (
                  <ChangelogGroups groups={release.groups} headingLevel={4} />
                ) : (
                  <p className="text-sm text-kb-muted">CHANGELOG.md has no notes for this version.</p>
                )}
              </section>

              <section aria-labelledby="version-build" className="grid gap-2 border-t border-kb-line pt-4">
                <h3 id="version-build" className="m-0 text-md font-semibold text-kb-heading">Build details</h3>
                {time ? (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm [&_dd]:min-w-0 [&_dd]:wrap-anywhere [&_dd]:text-kb-heading [&_dt]:text-kb-muted">
                    <dt>Build</dt>
                    <dd className="tabular-nums">{number ?? "Not known"}</dd>
                    <dt>Built</dt>
                    <dd><time dateTime={time.toISOString()}>{formatBuildTime(time)}</time></dd>
                    <dt>Commit</dt>
                    <dd>
                      {commit
                        ? <Link href={commitUrl(commit)} className={`${linkClass} ${touchLink} font-mono`}>{commit}</Link>
                        : "Not known"}
                    </dd>
                    <dt>Release</dt>
                    <dd><Link href={changelogUrl(commit)} className={`${linkClass} ${touchLink}`}>v{version} notes on GitHub</Link></dd>
                  </dl>
                ) : (
                  <p className="text-sm text-kb-muted">Development server (next dev). Builds show their build number, time and commit here.</p>
                )}
              </section>
            </Modal.Body>
            <Modal.Footer className="flex-wrap justify-between border-t border-kb-line">
              <Link
                href={`${VERSION_HISTORY_PATH}#${versionAnchor(version)}`}
                className={`${linkClass} ${touchLink} text-sm`}
                onPress={() => setOpen(false)}
              >
                Earlier versions
              </Link>
              <Button slot="close" variant="secondary">Close</Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
}
