import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AlertForm from "@/app/admin/alerts/alert-form";
import AdminArticleForm from "@/app/admin/articles/editor";
import GroupForm from "@/app/admin/getting-started/group-form";
import SynonymForm from "@/app/admin/search-synonyms/synonym-form";
import TopicForm from "@/app/admin/topics/editor";

type State = { error?: string; fieldErrors?: Record<string, string> };
type Action = (previous: State, form: FormData) => Promise<State>;
const actions = vi.hoisted(() => ({
  createTopic: vi.fn<Action>(),
  updateTopic: vi.fn<Action>(),
  createSiteAlert: vi.fn<Action>(),
  updateSiteAlert: vi.fn<Action>(),
  createSynonymGroup: vi.fn<Action>(),
  updateSynonymGroup: vi.fn<Action>(),
  createGettingStartedGroup: vi.fn<Action>(),
  updateGettingStartedGroup: vi.fn<Action>(),
  createArticle: vi.fn<Action>(),
  updateArticle: vi.fn<Action>(),
}));

vi.mock("@/lib/admin/topic-actions", () => ({ createTopic: actions.createTopic, updateTopic: actions.updateTopic }));
vi.mock("@/lib/admin/alert-actions", () => ({ createSiteAlert: actions.createSiteAlert, updateSiteAlert: actions.updateSiteAlert }));
vi.mock("@/lib/admin/synonym-actions", () => ({
  createSynonymGroup: actions.createSynonymGroup,
  updateSynonymGroup: actions.updateSynonymGroup,
}));
vi.mock("@/lib/admin/getting-started-actions", () => ({
  createGettingStartedGroup: actions.createGettingStartedGroup,
  updateGettingStartedGroup: actions.updateGettingStartedGroup,
}));
vi.mock("@/lib/admin/article-actions", () => ({
  createArticle: actions.createArticle,
  updateArticle: actions.updateArticle,
  unpublishArticle: vi.fn(),
  discardWorkingDraft: vi.fn(),
  restoreArticleRevision: vi.fn(),
  trashArticle: vi.fn(),
  duplicateArticle: vi.fn(),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
}));

const article = () => (
  <AdminArticleForm role="editor" topics={[{ slug: "it", title: "IT Services", parentSlug: null }]} owners={[]} />
);

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset();
});

describe("a save the server refuses", () => {
  it.each<[string, () => ReactNode, keyof typeof actions, string, string, string]>([
    ["topic", () => <TopicForm parentTopics={[]} />, "createTopic", "Create topic", "title", "Title"],
    ["alert", () => <AlertForm />, "createSiteAlert", "Post alert", "linkUrl", "Link address (optional)"],
    ["synonym group", () => <SynonymForm initialText="" />, "createSynonymGroup", "Add group", "terms", "Terms"],
    ["getting started group", () => <GroupForm options={[]} />, "createGettingStartedGroup", "Add group", "title", "Title"],
    ["article", article, "createArticle", "Save draft", "title", "Title"],
  ])("moves focus from the %s form's submit button to the first field it marks", async (_name, form, action, submit, fieldName, label) => {
    actions[action].mockResolvedValue({ fieldErrors: { [fieldName]: "Fix this." } });
    const user = userEvent.setup();
    render(form());
    if (action === "createArticle") await screen.findByRole("textbox", { name: "Article body" });

    const button = screen.getAllByRole("button", { name: submit })[0];
    button.focus();
    await user.keyboard("{Enter}");

    const field = screen.getByRole("textbox", { name: label });
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(field.getAttribute("aria-invalid")).toBe("true");
  });

  it("moves focus to the article's Primary topic, a HeroUI Select, when it's the first field marked", async () => {
    actions.createArticle.mockResolvedValue({ fieldErrors: { topicSlug: "Choose an existing topic.", reviewDueOn: "Choose a date." } });
    const user = userEvent.setup();
    render(article());
    await screen.findByRole("textbox", { name: "Article body" });

    screen.getAllByRole("button", { name: "Save draft" })[0].focus();
    await user.keyboard("{Enter}");

    const topic = await screen.findByText("Choose an existing topic.");
    const trigger = topic.closest("[data-invalid]")!.querySelector("button")!;
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("keeps focus on a pending submit button while saving, and there after an error that isn't about a field", async () => {
    let refuse = () => {};
    actions.createTopic.mockReturnValue(new Promise((resolve) => { refuse = () => resolve({ error: "Something went wrong." }); }));
    const user = userEvent.setup();
    render(<TopicForm parentTopics={[]} />);

    screen.getByRole("button", { name: "Create topic" }).focus();
    await user.keyboard("{Enter}");
    const pending = await screen.findByRole("button", { name: "Saving…" });
    expect(pending.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(pending);

    refuse();
    await screen.findByText("Something went wrong.");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Create topic" }));
  });

  it("moves focus to the article's error when the Save button it was on was disabled with the fields", async () => {
    let refuse = () => {};
    actions.createArticle.mockReturnValue(new Promise((resolve) => { refuse = () => resolve({ error: "Something went wrong." }); }));
    const user = userEvent.setup();
    render(article());
    await screen.findByRole("textbox", { name: "Article body" });
    const publication = screen.getByRole("region", { name: "Publication" });

    within(publication).getByRole("button", { name: "Save draft" }).focus();
    await user.keyboard("{Enter}");
    await within(publication).findByRole("button", { name: "Saving…" });
    // The card's Save button is in the fieldset that's disabled while saving, so the browser
    // drops focus to the page, which jsdom doesn't do on its own.
    (document.activeElement as HTMLElement).blur();

    refuse();
    const message = await within(publication).findByRole("alert");
    expect(message.textContent).toContain("Something went wrong.");
    await waitFor(() => expect(document.activeElement).toBe(message));
  });
});
