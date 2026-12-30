import { createHash } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { getAdminSession, isAdminOrigin } from "@/lib/admin/auth";
import { exportContentTransfer } from "@/lib/admin/content-transfer-export";
import { parseContentTransfer } from "@/lib/admin/content-transfer-format";
import { planContentTransfer } from "@/lib/admin/content-transfer-import";
import { transferMaxBytes, transferMaxMiB, type TransferResponse } from "@/lib/admin/content-transfer-types";
import { isArticleSlug } from "@/lib/admin/validation";
import { GETTING_STARTED_TAG } from "@/lib/data/getting-started";
import { SEARCH_SYNONYMS_TAG } from "@/lib/data/search-synonyms";
import { log } from "@/lib/log";
import { readBoundedBody } from "@/lib/request-body";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

function json(payload: TransferResponse, status = 200) {
  return Response.json(payload, { status, headers: privateHeaders });
}

// Import and export are for administrators only: an import can rewrite topics, redirects and
// publication status across the site, and an export holds every draft.
const adminOnly = (action: "import" | "export") => json({ error: `Only administrators can ${action} content.` }, 403);

// The export page downloads with fetch(). Refuse <img> and other embedded loads, which a page could
// use to make a signed-in administrator's browser start large exports, and requests from other sites.
function isPageDownload(request: Request) {
  const dest = request.headers.get("sec-fetch-dest");
  const site = request.headers.get("sec-fetch-site");
  return (dest === null || dest === "empty" || dest === "document")
    && (site === null || site === "same-origin" || site === "none");
}

export async function GET(request: Request) {
  if (!isPageDownload(request)) {
    return json({ error: "Download the export from the Import / Export page." }, 403);
  }
  const session = await getAdminSession();
  if (!session) {
    return json({ error: "Sign in with an administrator account to export content.", signInRequired: true }, 403);
  }
  if (session.role !== "admin") return adminOnly("export");

  const query = new URL(request.url).searchParams;
  const scope = query.get("scope") ?? "all";
  const topic = query.get("topic") ?? "";
  if (scope !== "all" && scope !== "topics" && scope !== "topic") {
    return json({ error: "Choose an export scope." }, 400);
  }
  if (scope === "topic" && !isArticleSlug(topic)) {
    return json({ error: "Choose a topic to export." }, 400);
  }

  try {
    const result = await exportContentTransfer(scope, topic, session.id);
    if ("error" in result) return json(result, 422);
    return new Response(result.json, {
      headers: {
        ...privateHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="unewhaven-kb-export.json"',
      },
    });
  } catch (error) {
    log("error", "Knowledge base export failed.", { error });
    return json({ error: "The export could not be created. Try again." }, 500);
  }
}

export async function POST(request: Request) {
  const signIn = "Sign in with an administrator account to import content.";
  if (!isAdminOrigin(request)) return json({ error: signIn }, 403);
  const session = await getAdminSession();
  if (!session) return json({ error: signIn, signInRequired: true }, 403);
  if (session.role !== "admin") return adminOnly("import");

  const query = new URL(request.url).searchParams;
  const phase = query.get("phase");
  const mode = query.get("mode") ?? "skip";
  if ((phase !== "preview" && phase !== "apply") || (mode !== "skip" && mode !== "update")) {
    return json({ error: "Choose an import mode and preview the file." }, 400);
  }
  const token = phase === "apply" ? request.headers.get("x-kb-transfer-preview") ?? "" : undefined;
  if (token !== undefined && !/^[a-f0-9]{64}$/.test(token)) {
    return json({ error: "Preview the file before applying it." }, 400);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json({ error: "Choose a JSON import file." }, 415);
  }

  let raw: string;
  let digest: string;
  try {
    const bytes = await readBoundedBody(request, transferMaxBytes);
    if (!bytes) return json({ error: `Choose a JSON file of ${transferMaxMiB} MiB or less.` }, 413);
    raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    digest = createHash("sha256").update(bytes).digest("hex");
  } catch {
    return json({ error: "The import file could not be read as UTF-8 JSON." }, 400);
  }

  const parsed = parseContentTransfer(raw);
  if ("issues" in parsed) {
    return json({ error: "Fix the issues in the import file.", issues: parsed.issues }, 422);
  }

  let result: TransferResponse;
  try {
    result = await planContentTransfer(parsed.data, mode, session.id, digest, token);
  } catch (error) {
    log("error", "Knowledge base import failed.", { error });
    return json({ error: "The import could not be completed. Preview the file again." }, 500);
  }
  if ("error" in result) return json(result, phase === "apply" ? 409 : 422);
  const { topics, articles, redirects, synonymGroups, gettingStartedGroups } = result.summary;
  const changed = (counts: { created: number; updated: number }) => counts.created + counts.updated > 0;
  if (phase === "apply" && [topics, articles, redirects, synonymGroups, gettingStartedGroups].some(changed)) {
    if (changed(synonymGroups)) revalidateTag(SEARCH_SYNONYMS_TAG, { expire: 0 });
    if (changed(gettingStartedGroups)) revalidateTag(GETTING_STARTED_TAG, { expire: 0 });
    revalidateTag("topics", { expire: 0 });
    revalidateTag("articles", { expire: 0 });
    revalidatePath("/", "layout");
    revalidatePath("/api/search");
  }
  return json(result);
}
