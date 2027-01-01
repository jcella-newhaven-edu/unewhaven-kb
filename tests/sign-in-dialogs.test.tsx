import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MoveToTrash } from "@/app/admin/articles/move-to-trash";
import DiscardDraft from "@/app/admin/articles/discard-draft";
import MarkReviewed from "@/app/admin/articles/mark-reviewed";
import PublishReview from "@/app/admin/articles/publish-review";
import UnpublishArticle from "@/app/admin/articles/unpublish";
import DeleteGettingStartedGroup from "@/app/admin/getting-started/delete-group";
import DeleteSynonymGroup from "@/app/admin/search-synonyms/delete-group";
import { DeleteTopic } from "@/app/admin/topics/delete";

type Action = (previous: object, form: FormData) => Promise<object>;
const actions = vi.hoisted(() => ({
  trashArticle: vi.fn<Action>(),
  unpublishArticle: vi.fn<Action>(),
  discardWorkingDraft: vi.fn<Action>(),
  markArticleReviewed: vi.fn<Action>(),
  deleteTopic: vi.fn<Action>(),
  deleteSynonymGroup: vi.fn<Action>(),
  deleteGettingStartedGroup: vi.fn<Action>(),
}));

vi.mock("@/lib/admin/article-actions", () => ({
  trashArticle: actions.trashArticle,
  unpublishArticle: actions.unpublishArticle,
  discardWorkingDraft: actions.discardWorkingDraft,
}));
vi.mock("@/lib/admin/review-actions", () => ({ markArticleReviewed: actions.markArticleReviewed }));
vi.mock("@/lib/admin/topic-actions", () => ({ deleteTopic: actions.deleteTopic }));
vi.mock("@/lib/admin/synonym-actions", () => ({ deleteSynonymGroup: actions.deleteSynonymGroup }));
vi.mock("@/lib/admin/getting-started-actions", () => ({ deleteGettingStartedGroup: actions.deleteGettingStartedGroup }));

const expired = { error: "Sign in with an editorial account to change articles.", signInRequired: true };
const refused = { error: "Someone else changed this article. Reload it and try again." };
const article = { slug: "vpn", title: "Connect to the VPN", updatedToken: "1" };

// Mark reviewed has no button of its own: a row's More actions menu opens it.
function MarkReviewedOpener() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open Mark reviewed</button>
      <MarkReviewed {...article} reviewToken="1" returnQuery="" isOpen={open} onOpenChange={setOpen} />
    </>
  );
}

const dialogs: [string, keyof typeof actions, () => ReactElement, string, string, string][] = [
  ["Move to trash", "trashArticle", () => <MoveToTrash {...article} />, "Move to trash", "Move to trash", "try again"],
  [
    "Unpublish",
    "unpublishArticle",
    () => <UnpublishArticle {...article} draftToken="" hasUnsavedChanges={false} disabled={false} />,
    "Unpublish",
    "Unpublish article",
    "unpublish again",
  ],
  [
    "Discard working draft",
    "discardWorkingDraft",
    () => <DiscardDraft {...article} published draftToken="2" hasUnsavedChanges={false} disabled={false} />,
    "Discard working draft",
    "Discard working draft",
    "discard the draft again",
  ],
  [
    "Mark reviewed",
    "markArticleReviewed",
    () => <MarkReviewedOpener />,
    "Open Mark reviewed",
    "Mark reviewed",
    "mark it reviewed again",
  ],
  [
    "Delete topic",
    "deleteTopic",
    () => <DeleteTopic slug="it" title="IT Services" updatedToken="1" />,
    "Delete topic",
    "Delete topic",
    "delete again",
  ],
  [
    "Delete synonym group",
    "deleteSynonymGroup",
    () => <DeleteSynonymGroup id="1" label="vpn, virtual private network" />,
    "Delete: vpn, virtual private network",
    "Delete group",
    "delete again",
  ],
  [
    "Delete getting started group",
    "deleteGettingStartedGroup",
    () => <DeleteGettingStartedGroup id="new-students" label="New students" isPage={false} />,
    "Delete: New students",
    "Delete group",
    "delete again",
  ],
];

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset();
});

async function submitDialog(trigger: string, submit: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: trigger }));
  // The confirmations are alert dialogs; Mark reviewed is a plain dialog.
  const dialog = await waitFor(() => screen.queryByRole("alertdialog") ?? screen.getByRole("dialog"));
  await user.click(within(dialog).getByRole("button", { name: submit }));
  return dialog;
}

describe.each(dialogs)("the %s dialog", (_name, action, dialog, trigger, submit, retry) => {
  it("offers a new-tab sign-in when the session expired", async () => {
    actions[action].mockResolvedValue(expired);
    render(dialog());

    const opened = await submitDialog(trigger, submit);

    const alert = (await within(opened).findByText(expired.error)).closest<HTMLElement>("[role=alert]")!;
    // The bordered AdminFeedback panel every admin error uses.
    expect(alert.className).toContain("border-kb-line");
    const link = within(alert).getByRole<HTMLAnchorElement>("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe("/api/admin/auth/login");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener");
    expect(alert.textContent).toContain(`in a new tab, then ${retry}.`);
    expect(actions[action]).toHaveBeenCalledOnce();
  });

  it("doesn't offer sign-in for other errors", async () => {
    actions[action].mockResolvedValue(refused);
    render(dialog());

    const opened = await submitDialog(trigger, submit);

    expect(await within(opened).findByText(refused.error)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in again" })).toBeNull();
  });
});

describe("the Review and publish dialog", () => {
  const current = { title: "Connect to the VPN", summary: "", slug: "vpn", topicSlug: "it", topicSlugs: ["it"], keywords: [], relatedSlugs: [], audience: "everyone" as const };

  function renderReview(error: string, signInRequired: boolean) {
    return render(
      <PublishReview
        formId="article-form"
        current={current}
        body={{ type: "doc", content: [{ type: "paragraph" }] }}
        changesLiveBody={false}
        topicOptions={[{ value: "it", label: "IT Services" }]}
        disabled={false}
        saving={false}
        error={error}
        signInRequired={signInRequired}
      />,
    );
  }

  it("offers a new-tab sign-in when the session expired, keeping the edits", async () => {
    const user = userEvent.setup();
    renderReview(expired.error, true);
    await user.click(screen.getByRole("button", { name: "Review and publish" }));

    const dialog = await screen.findByRole("dialog");
    const alert = within(dialog).getByText(expired.error).closest<HTMLElement>("[role=alert]")!;
    const link = within(alert).getByRole<HTMLAnchorElement>("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe("/api/admin/auth/login");
    expect(link.target).toBe("_blank");
    expect(alert.textContent).toContain("in a new tab, then publish again. Your changes are still here.");
  });

  it("doesn't offer sign-in for other errors", async () => {
    const user = userEvent.setup();
    renderReview(refused.error, false);
    await user.click(screen.getByRole("button", { name: "Review and publish" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(refused.error)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in again" })).toBeNull();
  });
});
