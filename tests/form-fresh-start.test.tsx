import { act, render, screen, waitFor, within } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import userEvent from "@testing-library/user-event";
import { Activity, type ComponentProps, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AlertForm from "@/app/admin/alerts/alert-form";
import AdminArticleForm from "@/app/admin/articles/editor";
import GroupForm from "@/app/admin/getting-started/group-form";
import SynonymForm from "@/app/admin/search-synonyms/synonym-form";
import TopicForm from "@/app/admin/topics/editor";
import type { ArticleActionState } from "@/lib/admin/article-actions";
import type { TopicActionState } from "@/lib/admin/topic-actions";

// Next.js (with Cache Components) keeps recently visited pages mounted inside a hidden React
// <Activity> and shows them again, state and all, on a later visit. These tests hide and show a form
// the same way.

type TopicAction = (previous: TopicActionState, form: FormData) => Promise<TopicActionState>;
type ArticleAction = (previous: ArticleActionState, form: FormData) => Promise<ArticleActionState>;
const topicActions = vi.hoisted(() => ({ createTopic: vi.fn<TopicAction>(), updateTopic: vi.fn<TopicAction>() }));
const articleActions = vi.hoisted(() => ({
  createArticle: vi.fn<ArticleAction>(),
  updateArticle: vi.fn<ArticleAction>(),
  unpublishArticle: vi.fn<ArticleAction>(),
  discardWorkingDraft: vi.fn<ArticleAction>(),
  restoreArticleRevision: vi.fn<ArticleAction>(),
  trashArticle: vi.fn<ArticleAction>(),
  duplicateArticle: vi.fn<ArticleAction>(),
}));
const router = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
}));

vi.mock("@/lib/admin/topic-actions", () => topicActions);
vi.mock("@/lib/admin/article-actions", () => articleActions);
vi.mock("@/lib/admin/alert-actions", () => ({ createSiteAlert: vi.fn(), updateSiteAlert: vi.fn() }));
vi.mock("@/lib/admin/synonym-actions", () => ({ createSynonymGroup: vi.fn(), updateSynonymGroup: vi.fn() }));
vi.mock("@/lib/admin/getting-started-actions", () => ({ createGettingStartedGroup: vi.fn(), updateGettingStartedGroup: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => router,
  usePathname: () => "/admin/topics/new",
  useSearchParams: () => new URLSearchParams(),
}));

function Page({ shown, children }: { shown: boolean; children: ReactNode }) {
  return <Activity mode={shown ? "visible" : "hidden"}>{children}</Activity>;
}

/** Hides the page, as leaving it does, then shows it again, as coming back to it does. */
async function leaveAndReturn(rerender: (ui: ReactNode) => void, form: () => ReactNode) {
  rerender(<Page shown={false}>{form()}</Page>);
  // TipTap destroys a hidden editor after a moment.
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  rerender(<Page shown>{form()}</Page>);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
}

function unloadIsBlocked() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

async function discard(user: ReturnType<typeof userEvent.setup>, cancel: HTMLElement) {
  await user.click(cancel);
  await user.click(await screen.findByRole("button", { name: "Discard changes" }));
  expect(router.push).toHaveBeenCalledOnce();
}

function field(name: string) {
  return screen.getByRole<HTMLInputElement>("textbox", { name: new RegExp(`^${name}`) });
}

beforeEach(() => {
  router.push.mockReset();
  for (const action of [...Object.values(topicActions), ...Object.values(articleActions)]) action.mockReset();
  history.replaceState(null, "", "/admin/topics/new");
});

describe("a form Next.js kept hidden", () => {
  it.each([
    ["a new topic", () => <TopicForm parentTopics={[]} />, "Title"],
    ["a new alert", () => <AlertForm />, "Message"],
    ["a new synonym group", () => <SynonymForm initialText="" />, "Terms"],
    ["a new getting started group", () => <GroupForm options={[]} />, "Title"],
  ])("starts %s fresh after its changes were discarded", async (_name, form, name) => {
    const user = userEvent.setup();
    const { rerender } = render(<Page shown>{form()}</Page>);
    await user.type(field(name), "Printers");
    await discard(user, screen.getByRole("link", { name: "Cancel" }));

    await leaveAndReturn(rerender, form);

    expect(field(name).value).toBe("");
    expect(unloadIsBlocked()).toBe(false);
  });

  it("keeps changes that weren't discarded, such as after a browser Back the page couldn't stop", async () => {
    const user = userEvent.setup();
    const form = () => <TopicForm parentTopics={[]} />;
    const { rerender } = render(<Page shown>{form()}</Page>);
    await user.type(field("Title"), "Printers");

    await leaveAndReturn(rerender, form);

    expect(field("Title").value).toBe("Printers");
    expect(unloadIsBlocked()).toBe(true);
  });

  it("keeps a form whose save was refused while its page was hidden, with its errors", async () => {
    // Leaving during a save, with a browser Back the page couldn't stop, isn't a discard.
    let refuse = () => {};
    topicActions.createTopic.mockReturnValue(new Promise((resolve) => {
      refuse = () => resolve({ fieldErrors: { slug: "That URL is already used." } });
    }));
    const user = userEvent.setup();
    const form = () => <TopicForm parentTopics={[]} />;
    const { rerender } = render(<Page shown>{form()}</Page>);
    await user.type(field("Title"), "Printers");
    await user.click(screen.getByRole("button", { name: "Create topic" }));
    await screen.findByRole("button", { name: "Saving…" });

    rerender(<Page shown={false}>{form()}</Page>);
    await act(async () => refuse());
    rerender(<Page shown>{form()}</Page>);

    expect(field("Title").value).toBe("Printers");
    expect(await screen.findByText("That URL is already used.")).toBeTruthy();
    expect(unloadIsBlocked()).toBe(true);
  });

  it("keeps a form whose save was refused, with its errors", async () => {
    topicActions.createTopic.mockResolvedValue({ fieldErrors: { slug: "That URL is already used." } });
    const user = userEvent.setup();
    const form = () => <TopicForm parentTopics={[]} />;
    const { rerender } = render(<Page shown>{form()}</Page>);
    await user.type(field("Title"), "Printers");
    await user.click(screen.getByRole("button", { name: "Create topic" }));
    await screen.findByText("That URL is already used.");

    await leaveAndReturn(rerender, form);

    expect(field("Title").value).toBe("Printers");
    expect(screen.getByText("That URL is already used.")).toBeTruthy();
    expect(unloadIsBlocked()).toBe(true);
  });
});

describe("the article editor Next.js kept hidden", () => {
  type Article = NonNullable<ComponentProps<typeof AdminArticleForm>["article"]>;
  const article: Article = {
    slug: "vpn",
    title: "Connect to the VPN",
    summary: "Use GlobalProtect off campus.",
    topicSlug: "it",
    topicSlugs: ["it"],
    updatedToken: "2026-12-01T15:30:00.000000Z",
    body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Old" }] }] },
    keywords: [],
    relatedSlugs: [],
    audience: "everyone",
    published: false,
    workingDraft: null,
    ownerId: null,
    reviewDueOn: null,
    reviewToken: "1",
  };
  function form(saved?: Article) {
    return function articleForm() {
      return (
        <AdminArticleForm
          article={saved}
          role="editor"
          topics={[{ slug: "it", title: "IT Services", parentSlug: null }]}
          owners={[]}
        />
      );
    };
  }

  async function editor() {
    const body = await screen.findByRole("textbox", { name: "Article body" });
    return (body as HTMLElement & { editor: Editor }).editor;
  }

  function sentBody() {
    const input = document.querySelector<HTMLInputElement>("input[name=body]");
    return input && JSON.parse(input.value);
  }

  beforeEach(() => {
    history.replaceState(null, "", "/admin/articles/vpn");
  });

  it("shows the body it will send when it comes back with changes", async () => {
    const { rerender } = render(<Page shown>{form(article)()}</Page>);
    const before = await editor();
    act(() => { before.commands.setContent("<p>New</p>"); });
    expect(sentBody()).toEqual(before.getJSON());

    await leaveAndReturn(rerender, form(article));

    const after = await editor();
    expect(after).not.toBe(before);
    expect(after.getText()).toBe("New");
    expect(sentBody()).toEqual(after.getJSON());
    expect(unloadIsBlocked()).toBe(true);
    // Undo can't take the new editor back to the body it was made with.
    expect(after.can().undo()).toBe(false);

    // The saved body still counts as unchanged in the new editor.
    act(() => { after.commands.setContent(article.body); });
    await waitFor(() => expect(unloadIsBlocked()).toBe(false));
  });

  it.each([
    ["an article", article],
    ["a new article", undefined],
  ])("starts %s fresh after its changes were discarded", async (_name, saved) => {
    const user = userEvent.setup();
    const { rerender } = render(<Page shown>{form(saved)()}</Page>);
    const before = await editor();
    act(() => { before.commands.setContent("<p>Discarded</p>"); });
    await user.type(screen.getByRole("textbox", { name: "Title" }), " again");
    await discard(user, within(screen.getByRole("region", { name: "Publication" })).getByRole("link", { name: "Cancel" }));

    await leaveAndReturn(rerender, form(saved));

    const after = await editor();
    expect(after.getText()).toBe(saved ? "Old" : "");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Title" }).value).toBe(saved ? article.title : "");
    // An existing article sends its body only once it's edited; a new one sends the empty body.
    if (saved) expect(sentBody()).toBeNull();
    else expect(sentBody()).toEqual(after.getJSON());
    expect(unloadIsBlocked()).toBe(false);
  });
});
