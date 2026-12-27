import type { Instrumentation } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { log, withoutQuery, type LogFields } from "@/lib/log";

// Next.js calls this once when a server starts. It starts image upkeep: images uploaded before
// 0.7.0 move from the database to the image store, and unused images and stray files are removed
// (lib/admin/image-cleanup.ts). It runs in the background, because Next.js waits for register()
// before serving requests, and a slow or unreachable database must not keep the site down. Images
// still in the database are served from it until they are moved.
//
// Only the Node.js server does this, and never during `next build`, which has no database.
export async function register() {
  // The check wraps the import, as the Next.js docs show, so the Edge build leaves the import out.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (!process.env.DATABASE_URL || process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return;
    // If register() throws, Next.js serves nothing, not even /api/health. Image upkeep is never
    // worth that, so a failure here is logged and the server starts without it.
    try {
      const { runImageMaintenance } = await import("@/lib/admin/image-cleanup");
      void runImageMaintenance({ startup: true });
    } catch (error) {
      log("error", "Image upkeep couldn't start.", { error });
    }
  }
}

// Next.js calls this for errors in pages, route handlers, server actions and proxy.ts, after
// which the browser sees only the error page and its digest. Log one JSON line per error with
// the digest, which the error page shows as "Reference: <digest>", so a report can be matched.
//
// Only the request path (without its query string, which holds searches), method and route are
// logged; never the headers, cookies or body.
function requestErrorFields(
  error: unknown,
  request: Parameters<Instrumentation.onRequestError>[1],
  context: Parameters<Instrumentation.onRequestError>[2],
): LogFields {
  const digest =
    typeof error === "object" && error !== null && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;
  return {
    digest,
    method: request.method,
    path: withoutQuery(request.path),
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
    revalidateReason: context.revalidateReason,
    error: error instanceof Error ? error : { name: typeof error },
  };
}

export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  log("error", "Request failed.", requestErrorFields(error, request, context));
};
