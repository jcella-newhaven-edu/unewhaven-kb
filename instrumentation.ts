import type { Instrumentation } from "next";
import { log, withoutQuery, type LogFields } from "@/lib/log";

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
