import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act, type ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArticleRevisions from "@/app/admin/articles/revision-history";
import type { ArticleActionState } from "@/lib/admin/article-actions";
import type { ArticleRevision } from "@/lib/admin/articles";
import type { RevisionTextResult } from "@/lib/admin/revision-actions";
import type { ArticleAudience } from "@/lib/article-audience";

type ArticleAction = (previous: ArticleActionState, form: FormData) => Promise<ArticleActionState>;
const readArticleRevisionText = vi.hoisted(() => vi.fn<(slug: unknown, id: unknown) => Promise<RevisionTextResult>>());
const restoreArticleRevision = vi.hoisted(() => vi.fn<ArticleAction>());

vi.mock("@/lib/admin/revision-actions", () => ({ readArticleRevisionText }));
// The restore button inside each revision imports the article actions.
vi.mock("@/lib/admin/article-actions", () => ({ restoreArticleRevision }));

const current = {
  title: "Connect to the VPN",
  summary: "Use GlobalProtect off campus.",
  slug: "vpn",
  topicSlug: "it",
  topicSlugs: ["it", "remote"],
  published: true,
  bodyText: "Open GlobalProtect and sign in.",
  keywords: [] as string[],
  relatedSlugs: [] as string[],
  audience: "everyone" as ArticleAudience,
};

function revision(overrides: Partial<ArticleRevision> = {}): ArticleRevision {
  return {
    id: "7",
    kind: "draft",
    createdAt: new Date("2026-12-01T15:30:00Z"),
    editorName: "Pat Editor",
    slug: current.slug,
    title: current.title,
    summary: current.summary,
    topicSlug: current.topicSlug,
    topicSlugs: current.topicSlugs,
    published: current.published,
    keywords: current.keywords,
    relatedSlugs: current.relatedSlugs,
    audience: current.audience,
    bodyChanged: true,
    bodyTextChanged: true,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
  return { promise, resolve, reject };
}

function props(overrides: Partial<ComponentProps<typeof ArticleRevisions>> = {}): ComponentProps<typeof ArticleRevisions> {
  return {
    current,
    revisions: [revision()],
    hasOlder: false,
    limit: 50,
    topics: [
      { slug: "it", title: "IT Services", parentSlug: null },
      { slug: "remote", title: "Remote Work", parentSlug: null },
      { slug: "network", title: "Network", parentSlug: "it" },
    ],
    version: { slug: "vpn", updatedToken: "u1", draftToken: "", published: true },
    showAttribution: true,
    ...overrides,
  };
}

const draftLabel = /Draft saved · Dec 1, 2026, 10:30:00 AM EST/;

async function openHistory(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Revision history" }));
}

function bodyComparison() {
  const heading = screen.queryByRole("heading", { name: "Body text", level: 5 });
  return heading ? [...heading.parentElement!.querySelectorAll("dd")].map((dd) => dd.textContent) : null;
}

beforeEach(() => {
  readArticleRevisionText.mockReset();
  restoreArticleRevision.mockReset();
});

async function openRestoreDialog(user: ReturnType<typeof userEvent.setup>, version: ComponentProps<typeof ArticleRevisions>["version"]) {
  readArticleRevisionText.mockResolvedValue({ bodyText: current.bodyText });
  render(<ArticleRevisions {...props({ version })} />);
  await openHistory(user);
  await user.click(screen.getByRole("button", { name: draftLabel }));
  await user.click(await screen.findByRole("button", { name: /^Restore/ }));
  return screen.findByRole("alertdialog");
}

describe("ArticleRevisions", () => {
  it("says when there are no revisions", () => {
    render(<ArticleRevisions {...props({ revisions: [] })} />);
    expect(screen.getByText("No saved revisions yet.")).toBeTruthy();
  });

  it("lists revisions without loading any body text", async () => {
    const user = userEvent.setup();
    render(<ArticleRevisions {...props({
      revisions: [revision(), revision({ id: "6", kind: "published", createdAt: new Date("2026-11-30T09:05:00Z") }), revision({ id: "5", kind: "baseline" })],
      hasOlder: true,
    })} />);
    await openHistory(user);

    const triggers = screen.getAllByRole("button", { expanded: false }).map((button) => button.textContent);
    expect(triggers).toEqual([
      expect.stringMatching(draftLabel),
      expect.stringMatching(/^Published · Nov 30, 2026, 4:05:00 AM EST/),
      expect.stringMatching(/^Starting version · /),
    ]);
    expect(screen.getByText("Showing the 50 most recent revisions. Older revisions are kept but not listed here.")).toBeTruthy();
    expect(screen.queryByText(current.bodyText)).toBeNull();
    expect(readArticleRevisionText).not.toHaveBeenCalled();
  });

  it("loads an opened revision's text once and compares it", async () => {
    const user = userEvent.setup();
    const text = deferred<RevisionTextResult>();
    readArticleRevisionText.mockReturnValueOnce(text.promise);
    render(<ArticleRevisions {...props()} />);
    await openHistory(user);

    await user.click(screen.getByRole("button", { name: draftLabel }));
    expect(readArticleRevisionText).toHaveBeenCalledExactlyOnceWith("vpn", "7");
    expect(screen.getByRole("status").textContent).toBe("Loading this revision…");
    expect(screen.getByText("Edited by Pat Editor")).toBeTruthy();

    await act(async () => text.resolve({ bodyText: "Install Cisco AnyConnect." }));
    expect(screen.queryByText("Loading this revision…")).toBeNull();
    expect(bodyComparison()).toEqual(["Open GlobalProtect and sign in.", "Install Cisco AnyConnect."]);

    // Closing and reopening uses the text already loaded.
    await user.click(screen.getByRole("button", { name: draftLabel }));
    await user.click(screen.getByRole("button", { name: draftLabel }));
    expect(bodyComparison()).toEqual(["Open GlobalProtect and sign in.", "Install Cisco AnyConnect."]);
    expect(readArticleRevisionText).toHaveBeenCalledOnce();
  });

  it("shows the server's error and loads again on retry", async () => {
    const user = userEvent.setup();
    readArticleRevisionText
      .mockResolvedValueOnce({ error: "This revision is no longer available. Reload the page." })
      .mockResolvedValueOnce({ bodyText: "Install Cisco AnyConnect." });
    render(<ArticleRevisions {...props()} />);
    await openHistory(user);

    await user.click(screen.getByRole("button", { name: draftLabel }));
    expect((await screen.findByRole("alert")).textContent).toContain("This revision is no longer available. Reload the page.");

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Body text" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(readArticleRevisionText).toHaveBeenCalledTimes(2);
  });

  it("offers a new-tab sign-in when loading a revision finds the session expired", async () => {
    const user = userEvent.setup();
    readArticleRevisionText
      .mockResolvedValueOnce({ error: "Sign in with an editorial account to view revisions.", signInRequired: true })
      .mockResolvedValueOnce({ bodyText: "Install Cisco AnyConnect." });
    render(<ArticleRevisions {...props()} />);
    await openHistory(user);

    await user.click(screen.getByRole("button", { name: draftLabel }));
    const alert = await screen.findByRole("alert");
    const link = within(alert).getByRole<HTMLAnchorElement>("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe("/api/admin/auth/login");
    expect(link.target).toBe("_blank");
    expect(alert.textContent).toContain("in a new tab, then try again.");

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Body text" })).toBeTruthy();
  });

  it("doesn't offer sign-in for other revision errors", async () => {
    const user = userEvent.setup();
    readArticleRevisionText.mockResolvedValueOnce({ error: "This revision is no longer available. Reload the page." });
    render(<ArticleRevisions {...props()} />);
    await openHistory(user);

    await user.click(screen.getByRole("button", { name: draftLabel }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).queryByRole("link")).toBeNull();
  });

  it("shows a connection error when the action can't be reached, and retries on reopen", async () => {
    const user = userEvent.setup();
    readArticleRevisionText
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ bodyText: "Install Cisco AnyConnect." });
    render(<ArticleRevisions {...props()} />);
    await openHistory(user);

    await user.click(screen.getByRole("button", { name: draftLabel }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t reach the server. Try again.");

    await user.click(screen.getByRole("button", { name: draftLabel }));
    await user.click(screen.getByRole("button", { name: draftLabel }));
    expect(await screen.findByRole("heading", { name: "Body text" })).toBeTruthy();
    expect(readArticleRevisionText).toHaveBeenCalledTimes(2);
  });

  it("compares settings without fetching when the body text is unchanged", async () => {
    const user = userEvent.setup();
    render(<ArticleRevisions {...props({
      revisions: [revision({ bodyTextChanged: false, title: "VPN access", topicSlugs: ["it", "network"], editorName: null })],
    })} />);
    await openHistory(user);

    await user.click(screen.getByRole("button", { name: draftLabel }));

    expect(readArticleRevisionText).not.toHaveBeenCalled();
    expect(screen.getAllByRole("heading", { level: 5 }).map((heading) => heading.textContent)).toEqual(["Title", "Additional topics"]);
    const additional = screen.getByRole("heading", { name: "Additional topics" }).parentElement!;
    // A subtopic is named with its parent, as in the editor.
    expect([...within(additional).getAllByRole("definition")].map((dd) => dd.textContent)).toEqual(["Remote Work", "IT Services / Network"]);
    expect(screen.getByText("Formatting, links, or media differ from the current saved version.")).toBeTruthy();
    expect(screen.getByText("Editor not recorded")).toBeTruthy();
  });

  it("tells apart subtopics with the same title under different parents", async () => {
    const user = userEvent.setup();
    render(<ArticleRevisions {...props({
      current: { ...current, topicSlug: "student-email", topicSlugs: ["student-email"] },
      revisions: [revision({ bodyTextChanged: false, topicSlug: "staff-email", topicSlugs: ["staff-email"] })],
      topics: [
        { slug: "students", title: "Students", parentSlug: null },
        { slug: "staff", title: "Faculty and staff", parentSlug: null },
        { slug: "student-email", title: "Email", parentSlug: "students" },
        { slug: "staff-email", title: "Email", parentSlug: "staff" },
      ],
    })} />);
    await openHistory(user);

    await user.click(screen.getByRole("button", { name: draftLabel }));

    const primary = screen.getByRole("heading", { name: "Primary topic" }).parentElement!;
    expect([...within(primary).getAllByRole("definition")].map((dd) => dd.textContent)).toEqual(["Students / Email", "Faculty and staff / Email"]);
  });

  it("compares related guides by title, in order", async () => {
    const user = userEvent.setup();
    render(<ArticleRevisions {...props({
      current: { ...current, relatedSlugs: ["duo", "wifi"] },
      revisions: [revision({ bodyTextChanged: false, relatedSlugs: ["wifi", "duo", "gone"] })],
      guideTitles: new Map([["duo", "Set up Duo"], ["wifi", "Connect to campus Wi-Fi"]]),
    })} />);
    await openHistory(user);
    await user.click(screen.getByRole("button", { name: draftLabel }));

    const related = screen.getByRole("heading", { name: "Related guides", level: 5 }).parentElement!;
    // A guide since deleted is named by its slug.
    expect([...within(related).getAllByRole("definition")].map((dd) => dd.textContent))
      .toEqual(["Set up Duo · Connect to campus Wi-Fi", "Connect to campus Wi-Fi · Set up Duo · gone"]);
  });

  it("compares the audience by name", async () => {
    const user = userEvent.setup();
    render(<ArticleRevisions {...props({
      current: { ...current, audience: "students" },
      revisions: [revision({ bodyTextChanged: false, audience: "everyone" })],
    })} />);
    await openHistory(user);
    await user.click(screen.getByRole("button", { name: draftLabel }));

    const audience = screen.getByRole("heading", { name: "Audience", level: 5 }).parentElement!;
    expect([...within(audience).getAllByRole("definition")].map((dd) => dd.textContent)).toEqual(["Students", "Everyone"]);
  });

  it("refetches the text when a merged save moves the revision's time", async () => {
    const user = userEvent.setup();
    readArticleRevisionText
      .mockResolvedValueOnce({ bodyText: "First draft." })
      .mockResolvedValueOnce({ bodyText: "Merged draft." });
    const { rerender } = render(<ArticleRevisions {...props()} />);
    await openHistory(user);
    await user.click(screen.getByRole("button", { name: draftLabel }));
    expect(await screen.findByText("First draft.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: draftLabel }));

    // Same revision id, rewritten by a later draft save.
    rerender(<ArticleRevisions {...props({ revisions: [revision({ createdAt: new Date("2026-12-01T15:45:00Z") })] })} />);
    await user.click(screen.getByRole("button", { name: /Draft saved · Dec 1, 2026, 10:45:00 AM EST/ }));

    expect(await screen.findByText("Merged draft.")).toBeTruthy();
    expect(screen.queryByText("First draft.")).toBeNull();
    expect(readArticleRevisionText).toHaveBeenCalledTimes(2);
    expect(readArticleRevisionText).toHaveBeenLastCalledWith("vpn", "7");
  });

  it("hides attribution when it isn't shown to this editor", async () => {
    const user = userEvent.setup();
    readArticleRevisionText.mockResolvedValue({ bodyText: current.bodyText });
    render(<ArticleRevisions {...props({ showAttribution: false })} />);
    await openHistory(user);
    await user.click(screen.getByRole("button", { name: draftLabel }));

    expect(await screen.findByText("The text and article settings match the current saved version.")).toBeTruthy();
    expect(screen.queryByText(/Edited by|Editor not recorded/)).toBeNull();
  });

  it.each([
    ["a live article", { published: true, draftToken: "" }],
    ["a private article with a working draft", { published: false, draftToken: "2026-12-01T15:30:00.000000Z" }],
  ])("restores into a working draft for %s", async (_name, state) => {
    const user = userEvent.setup();
    const dialog = await openRestoreDialog(user, { slug: "vpn", updatedToken: "u1", ...state });

    // The open dialog hides the rest of the page from the accessibility tree.
    // 44px tall on phones and touch screens.
    expect(screen.getByRole("button", { name: "Restore as working draft", hidden: true }).className.split(/\s+/)).toContain("touch:h-11");
    expect(dialog.textContent).toContain("The revision opens as a private working draft.");
  });

  it("says a private article without a working draft is replaced directly", async () => {
    const user = userEvent.setup();
    const dialog = await openRestoreDialog(user, { slug: "vpn", updatedToken: "u1", draftToken: "", published: false });

    expect(screen.queryByRole("button", { name: "Restore as working draft", hidden: true })).toBeNull();
    expect(dialog.textContent).toContain("The revision replaces this private draft");
    expect(dialog.textContent).not.toContain("working draft");
  });

  it("offers a new-tab sign-in when the session expired", async () => {
    const expired = { error: "Sign in with an editorial account to change articles.", signInRequired: true };
    restoreArticleRevision.mockResolvedValue(expired);
    const user = userEvent.setup();
    const dialog = await openRestoreDialog(user, { slug: "vpn", updatedToken: "u1", draftToken: "", published: true });

    await user.click(within(dialog).getByRole("button", { name: "Restore revision" }));

    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toContain("Sign in with an editorial account to change articles.");
    const link = within(alert).getByRole<HTMLAnchorElement>("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe("/api/admin/auth/login");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener");
    expect(alert.textContent).toContain("in a new tab, then restore again.");
    expect(restoreArticleRevision.mock.calls[0][1].get("revisionId")).toBe("7");
  });
});

