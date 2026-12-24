import type { Metadata } from "next";
import { getBuildInfo, getChangelog } from "@/lib/build-info";
import { AdminGate, AdminHeader, AdminPage } from "../shell";
import { VersionHistory } from "./version-history";

export const metadata: Metadata = { title: "Version history" };

// Every version in CHANGELOG.md, newest first. Any signed-in editor or administrator can view it.
export default function AdminVersions() {
  return (
    <AdminPage>
      <AdminGate render={(session) => (
        <>
          <AdminHeader title="Version history" session={session} section="versions" />
          <VersionHistory releases={getChangelog()} currentVersion={getBuildInfo().version} />
        </>
      )} />
    </AdminPage>
  );
}
