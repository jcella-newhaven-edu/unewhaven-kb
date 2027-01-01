import { getBuildInfo, getChangelog } from "@/lib/build-info";
import { unreleasedChanges } from "@/lib/changelog";
import { VersionControl } from "./version-dialog";

// The single version line at the end of the admin menu on every signed-in admin page. Reads the
// values inlined at build time on the server and passes the dialog only this version's notes and any unreleased ones.
export function AdminVersion() {
  const { version, number, time, commit } = getBuildInfo();
  const changelog = getChangelog();
  return (
    <VersionControl
      details={{ version, number, time: time?.toISOString() ?? null, commit }}
      release={changelog.find((entry) => entry.version === version) ?? null}
      unreleased={unreleasedChanges(changelog)}
    />
  );
}
