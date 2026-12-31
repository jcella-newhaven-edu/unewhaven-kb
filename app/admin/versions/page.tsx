import type { Metadata } from "next";
import { getBuildInfo, getChangelog } from "@/lib/build-info";
import { AdminGate, AdminHeader, AdminPage } from "../shell";
import { VersionHistory } from "./version-history";

export const metadata: Metadata = { title: "Version history" };

// Every version in CHANGELOG.md, newest first. Any signed-in admin role (administrator, editor or
// student worker) can view it.
export default function AdminVersions() {
  return (
    <AdminPage>
      <AdminGate section="versions" render={() => (
        <>
          <AdminHeader title="Version history" />
          <VersionHistory releases={getChangelog()} currentVersion={getBuildInfo().version} />
        </>
      )} />
    </AdminPage>
  );
}
