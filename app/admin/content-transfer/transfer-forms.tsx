"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button } from "@heroui/react";
import { ArrowDownTrayIcon, ArrowUpTrayIcon } from "@heroicons/react/20/solid";
import type { AdminTopic } from "@/lib/admin/articles";
import {
  transferMaxBytes,
  transferMaxMiB,
  type ExportScope,
  type TransferMode,
  type TransferResponse,
  type TransferSummary,
} from "@/lib/admin/content-transfer-types";
import AdminFeedback, { SignInAgain } from "../admin-feedback";
import AdminSelect from "../admin-select";
import { adminStyles } from "../admin-styles";

const transferEndpoint = "/api/admin/content-transfer";
const panel = "grid min-w-0 gap-4 rounded-xl border border-kb-line bg-background p-4 sm:p-5";
const importModes = [
  { value: "skip", label: "Skip existing content" },
  { value: "update", label: "Update existing content" },
] as const;
const exportScopes = [
  { value: "all", label: "All content" },
  { value: "topics", label: "Topics only" },
  { value: "topic", label: "Articles in a topic" },
] as const;

type Problem = { error: string; issues?: string[]; signInRequired?: boolean };
type ImportPhase = "preview" | "apply";
type ImportState =
  | { stage: "idle" }
  // An apply keeps its token, so Apply import stays in the page, and keeps focus, while it is pending.
  | { stage: "working"; phase: ImportPhase; token?: string }
  | { stage: "ready"; token: string; summary: TransferSummary }
  | { stage: "done"; summary: TransferSummary }
  | { stage: "error"; problem: Problem };

/** The preview's rows, in the table and in what the status region reads out. */
function summaryRows(summary: TransferSummary) {
  return [
    ["Topics", summary.topics],
    ["Articles", summary.articles],
    ["Redirects", summary.redirects],
    ["Synonym groups", summary.synonymGroups],
    ["Getting started groups", summary.gettingStartedGroups],
  ] as const;
}

async function readResult(response: Response): Promise<TransferResponse | null> {
  const payload: unknown = await response.json().catch(() => null);
  return payload && typeof payload === "object" ? payload as TransferResponse : null;
}

function transferProblem(response: Response, result: TransferResponse | null, message: string): Problem {
  if (result && "error" in result) return result;
  if (response.status === 413) {
    return { error: `The server rejected the upload size. If the file is under ${transferMaxMiB} MiB, check the reverse proxy limit.` };
  }
  if (response.status === 401 || response.status === 403) {
    return { error: "Sign in again to transfer knowledge base content." };
  }
  return { error: message };
}

function TransferError({ problem }: { problem: Problem }) {
  return (
    <Alert status="danger" role="alert">
      <Alert.Indicator />
      <Alert.Content className="min-w-0 wrap-anywhere">
        <Alert.Title>{problem.error}</Alert.Title>
        {problem.signInRequired && (
          <Alert.Description>
            <SignInAgain state={problem} retry="try again" keepsChanges={false} />
          </Alert.Description>
        )}
        {!!problem.issues?.length && (
          <Alert.Description>
            <ul className="mt-1.5 list-disc space-y-1 ps-5">
              {problem.issues.map((issue, index) => <li key={index}>{issue}</li>)}
            </ul>
          </Alert.Description>
        )}
      </Alert.Content>
    </Alert>
  );
}

function ImportSummary({ summary, applied }: { summary: TransferSummary; applied: boolean }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="grid min-w-0 gap-3 rounded-lg border border-kb-line bg-kb-panel p-3.5 sm:p-4">
      <h3 id={headingId} className="text-sm font-semibold text-kb-heading">
        {applied ? "Import complete" : "Import preview"}
      </h3>
      <table aria-labelledby={headingId} className="w-full text-sm">
        <thead className="border-b border-kb-line text-kb-muted">
          <tr>
            <th scope="col" className="pb-2 text-start font-medium">Content</th>
            <th scope="col" className="pb-2 ps-3 text-end font-medium">New</th>
            <th scope="col" className="pb-2 ps-3 text-end font-medium">Updated</th>
            <th scope="col" className="pb-2 ps-3 text-end font-medium">Skipped</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-kb-line text-kb-heading">
          {summaryRows(summary).map(([label, count]) => (
            <tr key={label}>
              <th scope="row" className="py-2 text-start font-semibold">{label}</th>
              <td className="py-2 ps-3 text-end tabular-nums">{count.created}</td>
              <td className="py-2 ps-3 text-end tabular-nums">{count.updated}</td>
              <td className="py-2 ps-3 text-end tabular-nums">{count.skipped}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="grid gap-2 border-t border-kb-line pt-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-kb-muted">{applied ? "Published articles imported" : "Articles to publish"}</dt>
          <dd className="font-semibold text-kb-heading">{summary.publishedArticles}</dd>
        </div>
        <div>
          <dt className="text-kb-muted">Uploaded images</dt>
          <dd className="font-semibold text-kb-heading">{summary.images.created} new, {summary.images.reused} reused</dd>
        </div>
      </dl>
      {/* Part of the summary, which the status region below reads out, so it doesn't interrupt. */}
      {summary.templateText.articles > 0 && (
        <AdminFeedback status="warning" role="status">{templateTextNotice(summary, applied)}</AdminFeedback>
      )}
    </section>
  );
}

/**
 * The articles the import publishes, or published, whose body still has template placeholder text.
 * Imports don't refuse them, as the editor refuses publishing them, so this says which they are.
 */
function templateTextNotice({ templateText }: TransferSummary, applied: boolean) {
  const { articles, slugs } = templateText;
  if (!articles) return null;
  const which = articles === 1 ? "1 article" : `${articles.toLocaleString("en-US")} articles`;
  const more = articles > slugs.length ? `, and ${(articles - slugs.length).toLocaleString("en-US")} more` : "";
  const named = `${slugs.map((slug) => `“${slug}”`).join(", ")}${more}`;
  return applied
    ? `${which} published by this import still ${articles === 1 ? "has" : "have"} template text, such as “Step one.”: ${named}. Replace it in the editor.`
    : `${which} to publish still ${articles === 1 ? "has" : "have"} template text, such as “Step one.”: ${named}. `
      + "The import publishes them as they are. Replace the text in the editor afterwards, or unpublish them in the file first.";
}

// What the status region reads out, since the summary itself mounts with its content and a live
// region announces only changes made after it is in the page.
function summaryAnnouncement(summary: TransferSummary, applied: boolean) {
  const counts = summaryRows(summary)
    .map(([label, { created, updated, skipped }]) => `${label}: ${created} new, ${updated} updated, ${skipped} skipped.`);
  return [applied ? "Import complete." : "Import preview ready.", ...counts, templateTextNotice(summary, applied) ?? ""]
    .join(" ").trim();
}

function ImportForm() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<TransferMode>("skip");
  const [state, setState] = useState<ImportState>({ stage: "idle" });
  const fieldId = useId();
  const previewButton = useRef<HTMLButtonElement>(null);
  const applyEnded = useRef(false);
  const busy = state.stage === "working";
  const ready = state.stage === "ready";
  const previewing = state.stage === "working" && state.phase === "preview";
  const applying = state.stage === "working" && state.phase === "apply";

  // Apply import leaves the page when the import ends, so focus moves to Preview import, the next
  // step if it failed, unless the user has moved it elsewhere meanwhile.
  useEffect(() => {
    if (!applyEnded.current || state.stage === "working") return;
    applyEnded.current = false;
    if (!document.activeElement || document.activeElement === document.body) previewButton.current?.focus();
  }, [state]);

  function chooseFile(next: File | null) {
    setFile(next);
    setState(next && next.size > transferMaxBytes
      ? { stage: "error", problem: { error: `Choose a JSON file of ${transferMaxMiB} MiB or less.` } }
      : { stage: "idle" });
  }

  async function runImport(phase: ImportPhase, token?: string) {
    if (!file || file.size > transferMaxBytes || busy) return;
    setState({ stage: "working", phase, token });
    applyEnded.current = phase === "apply";
    try {
      const headers = new Headers({ "Content-Type": "application/json" });
      if (token) headers.set("X-KB-Transfer-Preview", token);
      const response = await fetch(`${transferEndpoint}?${new URLSearchParams({ phase, mode })}`, {
        method: "POST",
        headers,
        body: file,
      });
      const result = await readResult(response);
      const message = phase === "preview" ? "Could not preview this import." : "Could not apply this import. Preview it again.";
      if (!response.ok || !result || !("summary" in result)) {
        setState({ stage: "error", problem: transferProblem(response, result, message) });
      } else if (phase === "apply") {
        setState({ stage: "done", summary: result.summary });
        router.refresh();
      } else if (result.token) {
        setState({ stage: "ready", token: result.token, summary: result.summary });
      } else {
        setState({ stage: "error", problem: { error: message } });
      }
    } catch {
      const error = phase === "preview"
        ? "Could not preview this import. Check your connection and try again."
        : "The import result is unavailable. Preview the file again to check what is already saved.";
      setState({ stage: "error", problem: { error } });
    }
  }

  return (
    <section className={panel} aria-labelledby="import-content-heading">
      <header className="grid gap-1.5">
        <h2 id="import-content-heading" className="text-xl font-semibold tracking-tight text-kb-heading">Import content</h2>
        <p className="text-sm text-kb-muted">Choose a knowledge base JSON file and preview the changes before saving.</p>
      </header>

      <form className="grid gap-4" aria-busy={busy} onSubmit={(event) => {
        event.preventDefault();
        void runImport("preview");
      }}>
        <div className={adminStyles.field}>
          <label htmlFor={fieldId}>Import file</label>
          <input
            id={fieldId}
            type="file"
            accept=".json,application/json"
            aria-describedby={`${fieldId}-help`}
            disabled={busy}
            className={adminStyles.fileInput}
            onChange={(event) => chooseFile(event.currentTarget.files?.[0] ?? null)}
          />
          <p id={`${fieldId}-help`} className={adminStyles.hint}>JSON files up to {transferMaxMiB} MiB.</p>
        </div>
        <AdminSelect
          label="If a slug already exists"
          options={importModes}
          value={mode}
          isDisabled={busy}
          onChange={(value) => {
            setMode(value as TransferMode);
            chooseFile(file);
          }}
          description={mode === "skip"
            ? "Only new slugs are added."
            : "Matching slugs replace the stored content, topic assignments, and publication status. Content that already matches is skipped."}
        />

        {state.stage === "error" && <TransferError problem={state.problem} />}
        {(ready || state.stage === "done") && <ImportSummary summary={state.summary} applied={state.stage === "done"} />}
        <p role="status" className="sr-only">
          {(ready || state.stage === "done") && summaryAnnouncement(state.summary, state.stage === "done")}
        </p>

        <div className={adminStyles.formActions}>
          {/* Pending buttons stay enabled, so they keep focus; isPending already ignores presses. */}
          <Button
            ref={previewButton}
            type="submit"
            variant={ready || applying ? "secondary" : "primary"}
            isPending={previewing}
            isDisabled={!file || file.size > transferMaxBytes || applying}
          >
            <ArrowUpTrayIcon aria-hidden="true" className="size-4 shrink-0" />
            {previewing ? "Previewing…" : "Preview import"}
          </Button>
          {(ready || applying) && (
            <Button type="button" variant="primary" isPending={applying} onPress={() => void runImport("apply", state.token)}>
              Apply import
            </Button>
          )}
          {/* In the page before the import starts, so screen readers announce the change. */}
          <p role="status" className="text-sm text-kb-muted">{applying ? "Applying import…" : ""}</p>
        </div>
      </form>
    </section>
  );
}

function ExportForm({ topics }: { topics: AdminTopic[] }) {
  const [scope, setScope] = useState<ExportScope>("all");
  const [topic, setTopic] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [started, setStarted] = useState(false);
  const titles = new Map(topics.map(({ slug, title }) => [slug, title]));

  function resetNotice() {
    setProblem(undefined);
    setStarted(false);
  }

  async function download() {
    if (pending || (scope === "topic" && !topic)) return;
    resetNotice();
    setPending(true);
    const query = new URLSearchParams({ scope });
    if (scope === "topic") query.set("topic", topic);
    try {
      const response = await fetch(`${transferEndpoint}?${query}`, { cache: "no-store" });
      if (!response.ok) {
        setProblem(transferProblem(response, await readResult(response), "Could not export this content."));
        return;
      }
      const filename = /filename="([^"]+)"/i.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename ?? "unewhaven-kb-export.json";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStarted(true);
    } catch {
      setProblem({ error: "Could not download the export. Check your connection and try again." });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={panel} aria-labelledby="export-content-heading">
      <header className="grid gap-1.5">
        <h2 id="export-content-heading" className="text-xl font-semibold tracking-tight text-kb-heading">Export content</h2>
        <p className="text-sm text-kb-muted">Download a JSON file with drafts, published articles, and their referenced uploads.</p>
      </header>
      <form className="grid gap-4" aria-busy={pending} onSubmit={(event) => {
        event.preventDefault();
        void download();
      }}>
        <AdminSelect
          label="Content to export"
          options={exportScopes.map((option) => option.value === "topic" ? { ...option, disabled: !topics.length } : option)}
          value={scope}
          isDisabled={pending}
          onChange={(value) => {
            setScope(value as ExportScope);
            resetNotice();
          }}
          description={scope === "all"
            ? "Every topic and article, with the search synonym groups and getting started groups."
            : undefined}
        />
        {scope === "topic" && (
          <AdminSelect
            label="Topic"
            options={topics.map(({ slug, title, parentSlug }) => ({
              value: slug,
              label: parentSlug ? `${titles.get(parentSlug) ?? parentSlug} / ${title}` : title,
            }))}
            value={topic}
            placeholder="Choose a topic"
            isDisabled={pending}
            onChange={(value) => {
              setTopic(value);
              resetNotice();
            }}
            description="The export includes topics needed by the selected articles."
          />
        )}
        {problem && <TransferError problem={problem} />}
        <div className={adminStyles.formActions}>
          <Button type="submit" variant="secondary" isPending={pending} isDisabled={scope === "topic" && !topic}>
            <ArrowDownTrayIcon aria-hidden="true" className="size-4 shrink-0" />
            {pending ? "Preparing export…" : "Export JSON"}
          </Button>
          {/* In the page before the download starts, so screen readers announce the change. */}
          <p role="status" className="text-sm text-kb-muted">{started ? "Download started." : ""}</p>
        </div>
      </form>
    </section>
  );
}

export default function TransferForms({ topics }: { topics: AdminTopic[] }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <ImportForm />
      <ExportForm topics={topics} />
    </div>
  );
}
