import type { NextRequest } from "next/server";
import { startAdminSignIn } from "@/lib/admin/auth";

// Sign-in only starts from a top-level navigation, so an <img> or fetch in a page can't start one.
function isTopLevelNavigation(request: NextRequest) {
  const dest = request.headers.get("sec-fetch-dest");
  const mode = request.headers.get("sec-fetch-mode");
  return (dest === null || dest === "document") && (mode === null || mode === "navigate");
}

export async function GET(request: NextRequest) {
  if (!isTopLevelNavigation(request)) {
    return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  return startAdminSignIn();
}
