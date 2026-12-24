import { buildNumber, commitUrl, formatBuildTime, getBuildInfo, type BuildInfo } from "@/lib/build-info";

// The version line at the end of every signed-in admin page.
export function AdminBuildInfo({ info = getBuildInfo() }: { info?: BuildInfo }) {
  const { version, time, commit } = info;
  return (
    <p className="mt-12 border-t border-kb-line pt-3 text-xs text-kb-muted tabular-nums wrap-anywhere">
      {version && <>Version {version} · </>}
      {time ? (
        <>
          Build {buildNumber(time)} · Built <time dateTime={time.toISOString()}>{formatBuildTime(time)}</time>
          {commit && (
            <>
              {" · "}Commit{" "}
              <a
                href={commitUrl(commit)}
                className="rounded-sm font-mono text-link hover:underline hover:underline-offset-[0.15em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {commit}
              </a>
            </>
          )}
        </>
      ) : (
        "Development server (next dev)"
      )}
    </p>
  );
}
