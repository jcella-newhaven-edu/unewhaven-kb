import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminArticleForm from "@/app/admin/articles/editor";
import type { ArticleActionState } from "@/lib/admin/actions";

type ArticleAction = (previous: ArticleActionState, form: FormData) => Promise<ArticleActionState>;
const actions = vi.hoisted(() => ({
  createArticle: vi.fn<ArticleAction>(),
  updateArticle: vi.fn<ArticleAction>(),
  unpublishArticle: vi.fn<ArticleAction>(),
  discardWorkingDraft: vi.fn<ArticleAction>(),
  restoreArticleRevision: vi.fn<ArticleAction>(),
  deleteArticle: vi.fn<ArticleAction>(),
}));
const router = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
}));

vi.mock("@/lib/admin/actions", () => actions);
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => router,
  usePathname: () => "/admin/articles/vpn",
  useSearchParams: () => new URLSearchParams(),
}));

const offline = "Couldn’t reach the server. Your changes are still here — try again.";
type Article = NonNullable<ComponentProps<typeof AdminArticleForm>["article"]>;

const vpnArticle: Article = {
  slug: "vpn",
  title: "Connect to the VPN",
  summary: "Use GlobalProtect off campus.",
  topicSlug: "it",
  topicSlugs: ["it"],
  updatedToken: "2026-12-01T15:30:00.000000Z",
  body: {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Before you start" }] },
      { type: "paragraph", content: [{ type: "text", text: "Install GlobalProtect." }] },
    ],
  },
  bodyText: "Before you start\nInstall GlobalProtect.",
  published: false,
  workingDraft: null,
  ownerId: null,
  reviewDueOn: null,
  reviewToken: "1",
};

function renderForm(article?: Article) {
  return render(
    <AdminArticleForm
      article={article}
      topics={[{ slug: "it", title: "IT Services", parentSlug: null }]}
      owners={[{ id: "1", name: "Pat Editor" }]}
    />,
  );
}

async function bodyEditor() {
  // TipTap mounts after the first render.
  return screen.findByRole("textbox", { name: "Article body" });
}

function unloadIsBlocked() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset();
});

describe("AdminArticleForm", () => {
  it("mounts the body editor with the saved content", async () => {
    renderForm(vpnArticle);

    const body = await bodyEditor();
    expect(within(body).getByRole("heading", { level: 2, name: "Before you start" })).toBeTruthy();
    expect(within(body).getByText("Install GlobalProtect.")).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Title" }).value).toBe("Connect to the VPN");
    expect(screen.getByRole("button", { name: "Save draft" })).toBeTruthy();
    expect(unloadIsBlocked()).toBe(false);
  });

  it("falls back to the plain body text when there's no rich body", async () => {
    renderForm({ ...vpnArticle, body: { type: "doc", content: [] }, bodyText: "Line one\n\nLine two" });

    const body = await bodyEditor();
    expect([...body.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["Line one", "Line two"]);
  });

  it("keeps the edited title when a save can't reach the server", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    actions.updateArticle.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    renderForm(vpnArticle);
    await bodyEditor();

    const title = screen.getByRole<HTMLInputElement>("textbox", { name: "Title" });
    await user.clear(title);
    await user.type(title, "Connect to the campus VPN");
    expect(unloadIsBlocked()).toBe(true);
    await user.click(screen.getByRole("button", { name: "Save draft" }));

    expect((await screen.findByText(offline)).closest("[role=alert]")).not.toBeNull();
    expect(actions.updateArticle).toHaveBeenCalledOnce();
    const submitted = actions.updateArticle.mock.calls[0][1];
    expect(submitted.get("title")).toBe("Connect to the campus VPN");
    expect(submitted.get("originalSlug")).toBe("vpn");
    expect(submitted.get("intent")).toBe("working-draft");
    expect(title.value).toBe("Connect to the campus VPN");
    expect(within(await bodyEditor()).getByText("Install GlobalProtect.")).toBeTruthy();
    // The edits are still unsaved, so leaving still asks first.
    expect(unloadIsBlocked()).toBe(true);
  });

  it("shows field errors from a new article's save", async () => {
    actions.createArticle.mockResolvedValue({ fieldErrors: { title: "Enter a title." } });
    const user = userEvent.setup();
    renderForm();
    await bodyEditor();

    await user.click(screen.getByRole("button", { name: "Save draft" }));

    expect(await screen.findByText("Review the highlighted fields.")).toBeTruthy();
    expect(screen.getByText("Enter a title.")).toBeTruthy();
    expect(actions.createArticle).toHaveBeenCalledOnce();
    expect(JSON.parse(String(actions.createArticle.mock.calls[0][1].get("body")))).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });
});
