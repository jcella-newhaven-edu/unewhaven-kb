// The editor for each role: student workers submit for review instead of publishing, and editors
// and administrators see submissions and can return them with a note.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminArticleForm from "@/app/admin/articles/editor";
import ArticleStatusChips from "@/app/admin/article-status";
import type { ArticleActionState } from "@/lib/admin/article-actions";
import type { ReviewRequest } from "@/lib/admin/review-request";
import type { AdminRole } from "@/lib/admin/roles";
import { axeViolations } from "./axe";

type Action = (previous: ArticleActionState, form: FormData) => Promise<ArticleActionState>;
const actions = vi.hoisted(() => ({
  createArticle: vi.fn<Action>(),
  updateArticle: vi.fn<Action>(),
  unpublishArticle: vi.fn<Action>(),
  discardWorkingDraft: vi.fn<Action>(),
  restoreArticleRevision: vi.fn<Action>(),
  trashArticle: vi.fn<Action>(),
  duplicateArticle: vi.fn<Action>(),
}));
const requestActions = vi.hoisted(() => ({
  withdrawReviewRequest: vi.fn<Action>(),
  returnReviewRequest: vi.fn<Action>(),
}));
const router = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
}));

vi.mock("@/lib/admin/article-actions", () => actions);
vi.mock("@/lib/admin/review-request-actions", () => requestActions);
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => router,
  usePathname: () => "/admin/articles/vpn",
  useSearchParams: () => new URLSearchParams(),
}));

type Article = NonNullable<ComponentProps<typeof AdminArticleForm>["article"]>;

const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Install GlobalProtect." }] }] };
const liveArticle: Article = {
  slug: "vpn",
  title: "Connect to the VPN",
  summary: "Use GlobalProtect off campus.",
  topicSlug: "it",
  topicSlugs: ["it"],
  updatedToken: "2026-12-01T15:30:00.000000Z",
  body,
  keywords: [],
  relatedSlugs: [],
  audience: "everyone",
  published: true,
  workingDraft: null,
  ownerId: "1",
  reviewDueOn: "2027-03-01",
  reviewToken: "1",
  reviewRequest: null,
  workingDraftMine: false,
};
const workingDraft = {
  ...liveArticle,
  title: "Connect to the VPN from home",
  bodyText: "Install GlobalProtect.",
  updated: new Date("2026-12-02T15:00:00Z"),
  updatedToken: "2026-12-02T15:00:00.000000Z",
};
const awaiting: ReviewRequest = {
  submittedAt: new Date("2026-12-02T15:00:00Z"),
  submitterName: "Sam Student",
  submittedByMe: false,
  token: "2026-12-02T15:00:00.000001Z",
  returnedAt: null,
  returnerName: null,
};

function renderForm(article: Article, role: AdminRole) {
  return render(
    <AdminArticleForm
      article={article}
      role={role}
      topics={[{ slug: "it", title: "IT Services", parentSlug: null }]}
      owners={[{ id: "1", name: "Pat Editor" }]}
    />,
  );
}

async function bodyEditor() {
  return screen.findByRole("textbox", { name: "Article body" });
}

function publication() {
  return screen.getByRole("region", { name: "Publication" });
}

beforeEach(() => {
  for (const action of [...Object.values(actions), ...Object.values(requestActions)]) action.mockReset();
});

describe("the editor for a student worker", () => {
  it("submits for review instead of publishing, and hides what only editors can do", async () => {
    const user = userEvent.setup();
    const { container } = renderForm({ ...liveArticle, workingDraft, workingDraftMine: true }, "student_worker");
    await bodyEditor();

    expect(screen.queryByRole("button", { name: "Review and publish" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Unpublish" })).toBeNull();
    expect(within(publication()).getByRole("button", { name: "Discard working draft" })).toBeTruthy();
    expect(publication().textContent).toContain("Student workers can’t publish.");
    const bar = screen.getByRole("group", { name: "Save and submit for review" });
    expect(within(bar).getAllByRole("button").map((button) => button.textContent)).toEqual(["Save working draft", "Submit for review"]);

    // The review schedule is shown, not editable.
    const schedule = screen.getByRole("region", { name: "Review schedule" });
    expect(within(schedule).queryByRole("button", { name: /Review owner/ })).toBeNull();
    expect(schedule.textContent).toContain("Pat Editor");
    expect(schedule.textContent).toContain("Mar 1, 2027");
    expect(schedule.textContent).toContain("Only editors and administrators can change the review schedule.");
    expect(container.querySelector("[name=ownerId], [name=reviewDueOn]")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(publication()).getByRole("button", { name: "Submit for review" }));
    const dialog = await screen.findByRole("dialog", { name: "Submit for review" });
    expect(dialog.textContent).toContain("An editor or administrator checks the version shown below");
    expect(within(dialog).queryByRole("button", { name: /Publish/ })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Return with note" })).toBeNull();
    expect(await axeViolations(dialog)).toEqual([]);
    actions.updateArticle.mockResolvedValue({ error: "Stop here." });
    await user.click(within(dialog).getByRole("button", { name: "Submit for review" }));
    await waitFor(() => expect(actions.updateArticle).toHaveBeenCalledOnce());
    expect(actions.updateArticle.mock.lastCall![1].get("intent")).toBe("submit-review");
  });

  it("can't discard a working draft that isn't theirs alone", async () => {
    renderForm({ ...liveArticle, workingDraft, workingDraftMine: false }, "student_worker");
    await bodyEditor();
    expect(screen.queryByRole("button", { name: "Discard working draft" })).toBeNull();
  });

  it("says the changes are awaiting review and lets the submitter withdraw them", async () => {
    const user = userEvent.setup();
    const { container } = renderForm(
      { ...liveArticle, workingDraft, workingDraftMine: true, reviewRequest: { ...awaiting, submittedByMe: true } },
      "student_worker",
    );
    await bodyEditor();

    const banner = screen.getByRole("region", { name: /^Submitted for review by Sam Student on Dec 2, 2026/ });
    expect(banner.textContent).toContain("Changes you save are included in the review.");
    expect(await axeViolations(container)).toEqual([]);
    // 44px tall on phones and tablets (the site's touch: variant).
    expect(within(banner).getByRole("button", { name: "Withdraw submission" }).className.split(/\s+/)).toContain("touch:min-h-11");
    await user.click(within(banner).getByRole("button", { name: "Withdraw submission" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Withdraw this submission?" });
    expect((dialog.querySelector("input[name=requestToken]") as HTMLInputElement).value).toBe(awaiting.token);
    requestActions.withdrawReviewRequest.mockResolvedValue({ error: "Stop here." });
    await user.click(within(dialog).getByRole("button", { name: "Withdraw submission" }));
    await waitFor(() => expect(requestActions.withdrawReviewRequest).toHaveBeenCalledOnce());
    expect(requestActions.withdrawReviewRequest.mock.lastCall![1].get("slug")).toBe("vpn");
  });

  it("offers Withdraw only to the student worker who submitted", async () => {
    renderForm({ ...liveArticle, workingDraft, reviewRequest: awaiting }, "student_worker");
    await bodyEditor();
    expect(screen.getByRole("region", { name: /^Submitted for review by Sam Student/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Withdraw submission" })).toBeNull();
  });

  it("shows the reviewer's note after changes are returned", async () => {
    const { container } = renderForm({
      ...liveArticle,
      workingDraft,
      reviewRequest: {
        ...awaiting,
        submittedByMe: true,
        returnedAt: new Date("2026-12-03T14:00:00Z"),
        returnerName: "Pat Editor",
        returnNote: "Add a screenshot of step 2.\nThen submit again.",
      },
    }, "student_worker");
    await bodyEditor();

    const banner = screen.getByRole("region", { name: /^Returned by Pat Editor on Dec 3, 2026/ });
    expect(banner.querySelector("blockquote")?.textContent).toBe("Add a screenshot of step 2.\nThen submit again.");
    expect(banner.textContent).toContain("then submit for review again.");
    expect(screen.queryByRole("button", { name: "Withdraw submission" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("submits a new article for review", async () => {
    render(
      <AdminArticleForm role="student_worker" topics={[{ slug: "it", title: "IT Services", parentSlug: null }]} owners={[]} />,
    );
    await bodyEditor();
    expect(within(publication()).getByRole("button", { name: "Submit for review" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Review owner/ })).toBeNull();
  });
});

describe("the editor for editors and administrators", () => {
  it("shows who submitted changes, and returns them with a note from the review dialog", async () => {
    const user = userEvent.setup();
    renderForm({ ...liveArticle, workingDraft, reviewRequest: awaiting }, "editor");
    await bodyEditor();

    const banner = screen.getByRole("region", { name: /^Submitted for review by Sam Student on Dec 2, 2026/ });
    expect(banner.textContent).toContain("publish them or return them with a note");
    expect(within(publication()).getByRole("button", { name: "Unpublish" })).toBeTruthy();

    await user.click(within(publication()).getByRole("button", { name: "Review and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Review and publish" });
    expect(within(dialog).getByRole("button", { name: "Publish changes" })).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Return with note" }));

    const returning = await screen.findByRole("dialog", { name: "Return with note" });
    const note = within(returning).getByRole("textbox", { name: "Note" });
    expect(note.getAttribute("maxlength")).toBe("500");
    expect(returning.textContent).toContain("Sam Student sees your note in the editor");
    expect(within(returning).queryByRole("button", { name: /Publish/ })).toBeNull();
    // Nothing to send until there is a note, so the press that opened this view can't send one.
    const send = within(returning).getByRole("button", { name: "Return with note" });
    expect(send.hasAttribute("disabled") || send.getAttribute("aria-disabled") === "true").toBe(true);
    expect(requestActions.returnReviewRequest).not.toHaveBeenCalled();
    expect(await axeViolations(returning)).toEqual([]);

    requestActions.returnReviewRequest.mockResolvedValue({ error: "This submission changed or was withdrawn. Reload the page before trying again." });
    await user.type(note, "Add a screenshot of step 2.");
    expect(returning.textContent).toContain("(473 left)");
    await user.click(within(returning).getByRole("button", { name: "Return with note" }));
    await waitFor(() => expect(requestActions.returnReviewRequest).toHaveBeenCalledOnce());
    const sent = requestActions.returnReviewRequest.mock.lastCall![1];
    expect(Object.fromEntries(sent)).toEqual({ slug: "vpn", requestToken: awaiting.token, note: "Add a screenshot of step 2." });
    expect(actions.updateArticle).not.toHaveBeenCalled();
    expect(await within(returning).findByText(/This submission changed or was withdrawn/)).toBeTruthy();

    // Back to review leaves the note unsent.
    await user.click(within(returning).getByRole("button", { name: "Back to review" }));
    expect(await screen.findByRole("dialog", { name: "Review and publish" })).toBeTruthy();
  });

  it("offers Return with note only while changes await review", async () => {
    const user = userEvent.setup();
    renderForm({
      ...liveArticle,
      workingDraft,
      reviewRequest: { ...awaiting, returnedAt: new Date("2026-12-03T14:00:00Z"), returnerName: "Pat Editor", returnNote: "Fix it." },
    }, "admin");
    await bodyEditor();
    expect(screen.getByRole("region", { name: /^Returned by Pat Editor/ }).textContent)
      .toContain("The note stays here until Sam Student submits them again.");
    await user.click(within(publication()).getByRole("button", { name: "Review and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Review and publish" });
    expect(within(dialog).queryByRole("button", { name: "Return with note" })).toBeNull();
  });
});

describe("the dashboard's status chips", () => {
  it("name a submission's state in text", async () => {
    const { container, rerender } = render(<ArticleStatusChips published={false} reviewState={null} submission="awaiting" />);
    expect(container.textContent).toBe("DraftAwaiting review");
    rerender(<ArticleStatusChips published reviewState={null} submission="returned" />);
    expect(container.textContent).toBe("PublishedReturned with a note");
    expect(await axeViolations(container)).toEqual([]);
  });
});
