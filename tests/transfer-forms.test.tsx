import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import TransferForms from "@/app/admin/content-transfer/transfer-forms";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("import preview", () => {
  it("counts the file's redirects, synonym groups and getting started groups alongside topics and articles", async () => {
    const none = { created: 0, updated: 0, skipped: 0 };
    const summary = {
      topics: none,
      articles: { created: 1, updated: 0, skipped: 0 },
      images: { created: 0, reused: 0 },
      redirects: { created: 2, updated: 1, skipped: 3 },
      synonymGroups: { created: 4, updated: 0, skipped: 1 },
      gettingStartedGroups: { created: 1, updated: 2, skipped: 0 },
      publishedArticles: 1,
      templateText: { articles: 0, slugs: [] },
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ summary, token: "0".repeat(64) })));
    const user = userEvent.setup();
    render(<TransferForms topics={[]} />);

    await user.upload(screen.getByLabelText("Import file"), new File(["{}"], "export.json", { type: "application/json" }));
    await user.click(screen.getByRole("button", { name: "Preview import" }));

    const counts = async (label: string) => within((await screen.findByRole("rowheader", { name: label })).closest("tr")!)
      .getAllByRole("cell").map((cell) => cell.textContent);
    expect(await counts("Redirects")).toEqual(["2", "1", "3"]);
    expect(await counts("Synonym groups")).toEqual(["4", "0", "1"]);
    expect(await counts("Getting started groups")).toEqual(["1", "2", "0"]);
  });

  it("keeps the summary's heading a heading and announces the counts in a status region", async () => {
    const summary = {
      topics: { created: 0, updated: 1, skipped: 0 },
      articles: { created: 3, updated: 1, skipped: 2 },
      images: { created: 0, reused: 0 },
      redirects: { created: 0, updated: 0, skipped: 0 },
      synonymGroups: { created: 0, updated: 0, skipped: 2 },
      gettingStartedGroups: { created: 1, updated: 0, skipped: 0 },
      publishedArticles: 4,
      templateText: { articles: 0, slugs: [] },
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ summary, token: "0".repeat(64) })));
    const user = userEvent.setup();
    render(<TransferForms topics={[]} />);
    // In the page before the result arrives, so screen readers announce the change.
    const status = screen.getAllByRole("status").find((element) => element.classList.contains("sr-only"))!;
    expect(status.textContent).toBe("");

    await user.upload(screen.getByLabelText("Import file"), new File(["{}"], "export.json", { type: "application/json" }));
    await user.click(screen.getByRole("button", { name: "Preview import" }));

    const heading = await screen.findByRole("heading", { level: 3, name: "Import preview" });
    expect(heading.hasAttribute("role")).toBe(false);
    expect(screen.getByRole("table", { name: "Import preview" })).toBeTruthy();
    expect(status.textContent).toBe(
      "Import preview ready. Topics: 0 new, 1 updated, 0 skipped. Articles: 3 new, 1 updated, 2 skipped. "
      + "Redirects: 0 new, 0 updated, 0 skipped. Synonym groups: 0 new, 0 updated, 2 skipped. "
      + "Getting started groups: 1 new, 0 updated, 0 skipped.",
    );
  });
});

describe("template text in an import", () => {
  const none = { created: 0, updated: 0, skipped: 0 };
  const summary = {
    topics: none,
    articles: { created: 3, updated: 0, skipped: 0 },
    images: { created: 0, reused: 0 },
    redirects: none,
    synonymGroups: none,
    gettingStartedGroups: none,
    publishedArticles: 3,
    templateText: { articles: 2, slugs: ["vpn-setup", "printing"] },
  };

  it("names the articles to publish that still have it, without refusing the import", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ summary, token: "0".repeat(64) })));
    const user = userEvent.setup();
    render(<TransferForms topics={[]} />);
    const status = screen.getAllByRole("status").find((element) => element.classList.contains("sr-only"))!;

    await user.upload(screen.getByLabelText("Import file"), new File(["{}"], "export.json", { type: "application/json" }));
    await user.click(screen.getByRole("button", { name: "Preview import" }));

    const preview = await screen.findByRole("region", { name: "Import preview" });
    const notice = "2 articles to publish still have template text, such as “Step one.”: “vpn-setup”, “printing”. "
      + "The import publishes them as they are. Replace the text in the editor afterwards, or unpublish them in the file first.";
    expect(within(preview).getByText(notice)).toBeTruthy();
    expect(status.textContent).toContain(notice);
    expect(screen.getByRole("button", { name: "Apply import" })).toBeTruthy();
  });
});

describe("an expired session", () => {
  const expired = (error: string) => Response.json({ error, signInRequired: true }, { status: 403 });

  function expectSignInLink(alert: HTMLElement) {
    const link = within(alert).getByRole<HTMLAnchorElement>("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe("/api/admin/auth/login");
    expect(link.target).toBe("_blank");
    expect(alert.textContent).toContain("in a new tab, then try again.");
    expect(alert.textContent).not.toContain("Your changes are still here.");
  }

  it("offers a new-tab sign-in when an export fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(expired("Sign in with an administrator account to export content.")));
    const user = userEvent.setup();
    render(<TransferForms topics={[]} />);

    await user.click(screen.getByRole("button", { name: "Export JSON" }));

    const alert = (await screen.findByText("Sign in with an administrator account to export content.")).closest<HTMLElement>("[role=alert]")!;
    expectSignInLink(alert);
  });

  it("offers a new-tab sign-in when an import preview fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(expired("Sign in with an administrator account to import content.")));
    const user = userEvent.setup();
    render(<TransferForms topics={[]} />);

    await user.upload(screen.getByLabelText("Import file"), new File(["{}"], "export.json", { type: "application/json" }));
    await user.click(screen.getByRole("button", { name: "Preview import" }));

    const alert = (await screen.findByText("Sign in with an administrator account to import content.")).closest<HTMLElement>("[role=alert]")!;
    expectSignInLink(alert);
  });

  it("doesn't offer sign-in for other errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "Choose an export scope." }, { status: 400 })));
    const user = userEvent.setup();
    render(<TransferForms topics={[]} />);

    await user.click(screen.getByRole("button", { name: "Export JSON" }));

    expect(await screen.findByText("Choose an export scope.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in again" })).toBeNull();
  });
});

describe("focus and status while a transfer runs", () => {
  const none = { created: 0, updated: 0, skipped: 0 };
  const summary = {
    topics: none,
    articles: { created: 1, updated: 0, skipped: 0 },
    images: { created: 0, reused: 0 },
    redirects: none,
    synonymGroups: none,
    gettingStartedGroups: none,
    publishedArticles: 1,
    templateText: { articles: 0, slugs: [] },
  };

  /** A fetch response the test sends when it chooses. */
  function deferredResponse() {
    let send!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => { send = resolve; });
    return { response, send };
  }

  it("keeps focus on Preview import and Apply import while they run, then moves it to Preview import", async () => {
    const preview = deferredResponse();
    const apply = deferredResponse();
    vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(preview.response).mockReturnValueOnce(apply.response));
    const user = userEvent.setup();
    render(<TransferForms topics={[]} />);
    // In the page, empty, before the import starts, so screen readers announce the change.
    const applying = screen.getAllByRole("status").find((element) => !element.classList.contains("sr-only") && element.closest("form")?.querySelector("input[type=file]"))!;
    expect(applying.textContent).toBe("");

    await user.upload(screen.getByLabelText("Import file"), new File(["{}"], "export.json", { type: "application/json" }));
    await user.click(screen.getByRole("button", { name: "Preview import" }));
    const previewButton = screen.getByRole("button", { name: "Previewing…" });
    // A disabled button loses focus in browsers (not in jsdom), so a pending one isn't disabled.
    expect(previewButton.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(previewButton);
    preview.send(Response.json({ summary, token: "0".repeat(64) }));

    const applyButton = await screen.findByRole("button", { name: "Apply import" });
    expect(document.activeElement).toBe(previewButton);
    await user.click(applyButton);
    expect(screen.getByRole("button", { name: "Apply import" })).toBe(applyButton);
    expect(applyButton.getAttribute("aria-disabled")).toBe("true");
    expect(applyButton.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(applyButton);
    expect(applying.textContent).toBe("Applying import…");

    apply.send(Response.json({ summary }));
    expect(await screen.findByRole("heading", { level: 3, name: "Import complete" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Apply import" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Preview import" }));
    expect(applying.textContent).toBe("");
  });

  it("keeps focus on Export JSON while the export is prepared, and announces the download", async () => {
    const exported = deferredResponse();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(exported.response));
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: vi.fn(() => "blob:export"), revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const user = userEvent.setup();
    render(<TransferForms topics={[]} />);
    const status = screen.getAllByRole("status").find((element) => element.closest("form")?.querySelector("input[type=file]") === null)!;
    expect(status.textContent).toBe("");

    const button = screen.getByRole("button", { name: "Export JSON" });
    await user.click(button);
    expect(screen.getByRole("button", { name: "Preparing export…" })).toBe(button);
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(button);

    exported.send(new Response("{}", { headers: { "Content-Disposition": 'attachment; filename="kb.json"' } }));
    await waitFor(() => expect(status.textContent).toBe("Download started."));
    expect(document.activeElement).toBe(button);
  });
});
