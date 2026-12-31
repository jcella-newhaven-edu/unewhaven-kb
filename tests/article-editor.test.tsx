import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { JSONContent } from "@tiptap/core";
import type { Editor } from "@tiptap/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminArticleForm from "@/app/admin/articles/editor";
import { articleProse } from "@/components/article-prose";
import ArticleBody from "@/components/ArticleBody";
import type { ArticleActionState } from "@/lib/admin/article-actions";
import type { AdminRole } from "@/lib/admin/roles";
import { axeViolations } from "./axe";
import { expectTooltipThroughScroll } from "./tooltip-through-scroll";

type ArticleAction = (previous: ArticleActionState, form: FormData) => Promise<ArticleActionState>;
const actions = vi.hoisted(() => ({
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

vi.mock("@/lib/admin/article-actions", () => actions);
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
  keywords: [],
  relatedSlugs: [],
  audience: "everyone",
  published: false,
  workingDraft: null,
  ownerId: null,
  reviewDueOn: null,
  reviewToken: "1",
};

const relatedOptions = [
  { slug: "vpn", title: "Connect to the VPN", published: true, trashed: false },
  { slug: "duo", title: "Set up Duo", published: true, trashed: false },
  { slug: "wifi", title: "Connect to campus Wi-Fi", published: false, trashed: false },
];

function renderForm(article?: Article, saved?: string, role: AdminRole = "editor") {
  return render(
    <AdminArticleForm
      article={article}
      role={role}
      topics={[{ slug: "it", title: "IT Services", parentSlug: null }]}
      owners={[{ id: "1", name: "Pat Editor" }]}
      relatedOptions={relatedOptions}
      saved={saved}
    />,
  );
}

function withBody(content: NonNullable<Article["body"]["content"]>): Article {
  return { ...vpnArticle, body: { type: "doc", content } };
}

function submittedForm() {
  return actions.updateArticle.mock.lastCall![1];
}

async function bodyEditor() {
  // TipTap mounts after the first render.
  return screen.findByRole("textbox", { name: "Article body" });
}

// The Publication card's buttons. The same actions also sit in a bar at the bottom.
function publication() {
  return screen.getByRole("region", { name: "Publication" });
}

function saveButton(name = "Save draft") {
  return within(publication()).getByRole("button", { name });
}

function actionBar() {
  return screen.getByRole("group", { name: "Save and publish" });
}

function ownerTrigger() {
  return screen.getByRole("button", { name: /Review owner/ });
}

async function chooseOwner(user: ReturnType<typeof userEvent.setup>, current: string, next: string) {
  const trigger = ownerTrigger();
  expect(trigger.textContent).toContain(current);
  await user.click(trigger);
  await user.click(await screen.findByRole("option", { name: next }));
  expect(ownerTrigger().textContent).toContain(next);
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
    expect(saveButton()).toBeTruthy();
    expect(unloadIsBlocked()).toBe(false);
  });

  it("opens an empty body when the article has no content", async () => {
    renderForm({ ...vpnArticle, body: { type: "doc", content: [] } });

    const body = await bodyEditor();
    expect([...body.querySelectorAll("p")].map((p) => p.textContent)).toEqual([""]);
  });

  it("puts Publication first and repeats Save and Review and publish in a bottom bar", async () => {
    renderForm({ ...vpnArticle, published: true });
    await bodyEditor();

    const aside = screen.getByRole("complementary");
    expect(aside.querySelector("section")).toBe(publication());
    const bar = actionBar();
    // The bar comes after the fields, so it never covers the last one once scrolled to the end.
    expect(aside.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar.className).toContain("sticky");
    expect(within(bar).getAllByRole("button").map((button) => button.textContent)).toEqual(["Save working draft", "Review and publish"]);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("lets every card scroll with the page, so none covers another", async () => {
    renderForm({ ...vpnArticle, published: true });
    await bodyEditor();

    const aside = screen.getByRole("complementary");
    // A sticky Publication card covered the cards scrolling under it, and a scroll area of the
    // aside's own clipped them.
    expect(aside.className).not.toMatch(/overflow|max-h-|sticky|self-stretch/);
    for (const element of aside.querySelectorAll("*")) expect(String(element.className)).not.toMatch(/(^|:)sticky\b/);
  });

  it("hides the bottom bar in a 58rem form only while the card's Save button is wholly on screen", async () => {
    // Other components watch elements too: keep each watched element's callback and options.
    const watched = new Map<Element, { callback: IntersectionObserverCallback; init?: IntersectionObserverInit }>();
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private callback: IntersectionObserverCallback, private init?: IntersectionObserverInit) {}
      observe(element: Element) { watched.set(element, { callback: this.callback, init: this.init }); }
      unobserve() {}
      disconnect() {}
      takeRecords() { return []; }
    });
    // jsdom doesn't resolve calc(): stand in for the header's height plus 1rem.
    document.documentElement.style.scrollPaddingTop = "90px";
    renderForm({ ...vpnArticle, published: true });
    await bodyEditor();

    const save = watched.get(saveButton("Save working draft"))!;
    // The part of the window under the sticky site header doesn't count.
    expect(save.init?.rootMargin).toBe("-90px 0px 0px 0px");
    const report = (ratio: number) => save.callback([{ intersectionRatio: ratio } as IntersectionObserverEntry], {} as IntersectionObserver);
    const bar = actionBar();
    const condition = "@min-[58rem]/editor:data-card-save-in-view:not-focus-within:hidden";
    expect(bar.className.split(/\s+/).filter((name) => name.endsWith("hidden"))).toEqual([condition]);
    // The card starts at the top of the page.
    expect(bar.hasAttribute("data-card-save-in-view")).toBe(true);

    act(() => report(0.5));
    expect(bar.hasAttribute("data-card-save-in-view")).toBe(false);
    act(() => report(1));
    expect(bar.hasAttribute("data-card-save-in-view")).toBe(true);
    act(() => report(0));
    expect(bar.hasAttribute("data-card-save-in-view")).toBe(false);

    // Fields that get focus keep clear of the bar at every size.
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(css).toMatch(/^html:has\(\[data-kb-sticky-actions\]\) \{\s*scroll-padding-bottom: 6rem;/m);
    document.documentElement.style.scrollPaddingTop = "";
    vi.unstubAllGlobals();
  });

  it("saves from the bottom bar the same way, keeping both Save buttons in step", async () => {
    let finish!: (state: ArticleActionState) => void;
    actions.updateArticle.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const user = userEvent.setup();
    renderForm(vpnArticle);
    await bodyEditor();

    await user.type(screen.getByRole("textbox", { name: "Title" }), " off campus");
    await user.click(within(actionBar()).getByRole("button", { name: "Save draft" }));

    await waitFor(() => expect(actions.updateArticle).toHaveBeenCalledOnce());
    expect(submittedForm().get("intent")).toBe("working-draft");
    expect(submittedForm().get("title")).toBe("Connect to the VPN off campus");
    for (const region of [publication(), actionBar()]) {
      const save = await within(region).findByRole("button", { name: /Saving/ });
      expect(save.hasAttribute("disabled") || save.getAttribute("aria-disabled") === "true").toBe(true);
      const review = within(region).getByRole("button", { name: "Review and publish" });
      expect(review.hasAttribute("disabled") || review.getAttribute("aria-disabled") === "true").toBe(true);
    }

    await act(async () => finish({ error: "Stop here." }));
    expect(await within(actionBar()).findByText("Not saved. The reason is in the Publication section.")).toBeTruthy();
    expect(within(publication()).getByText("Stop here.")).toBeTruthy();
    expect(within(actionBar()).getByRole<HTMLButtonElement>("button", { name: "Save draft" }).disabled).toBe(false);
  });

  it("opens the one review dialog from the bottom bar and returns focus there", async () => {
    const user = userEvent.setup();
    renderForm(vpnArticle);
    await bodyEditor();

    // Kept from before the dialog opens: the dialog hides the rest of the page from role queries.
    const bar = actionBar();
    const open = within(bar).getByRole("button", { name: "Review and publish" });
    expect(open.getAttribute("aria-haspopup")).toBe("dialog");
    // The card starts on screen, which would hide the bar in a 58rem form once focus leaves it.
    expect(bar.hasAttribute("data-card-save-in-view")).toBe(true);
    await user.click(open);
    const dialog = await screen.findByRole("dialog", { name: "Review and publish" });
    // Focus is in the dialog now, so the bar stays shown for focus to come back to.
    expect(bar.hasAttribute("data-card-save-in-view")).toBe(false);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(within(dialog).getByRole("button", { name: "Publish article" }).getAttribute("type")).toBe("submit");
    // The preview fills the dialog's width instead of its own content's, so nothing is cut off on phones.
    expect(dialog.querySelector("article")!.className.split(" ")).toContain("w-full");
    // Titled in the card headings' style, never lighter than the subheadings inside.
    expect(within(dialog).getByRole("heading", { name: "Review and publish" }).className).toContain("font-bold");

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(open));
    expect(bar.hasAttribute("data-card-save-in-view")).toBe(true);
  });

  it("shows template text the server refused to publish in the review dialog, and marks the body", async () => {
    const message = "Replace the template text before publishing: “Step one.” under “Steps”.";
    const pending = Promise.withResolvers<ArticleActionState>();
    actions.updateArticle.mockReturnValue(pending.promise);
    const user = userEvent.setup();
    renderForm(vpnArticle);
    const body = await bodyEditor();

    await user.click(within(actionBar()).getByRole("button", { name: "Review and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Review and publish" });
    await user.click(within(dialog).getByRole("button", { name: "Publish article" }));
    expect(submittedForm().get("intent")).toBe("apply");
    // Pending rather than disabled while it publishes, so focus stays on it instead of falling to
    // the page behind the dialog when the server refuses.
    const publish = await within(dialog).findByRole("button", { name: /Publishing/ });
    expect(publish.hasAttribute("disabled")).toBe(false);
    expect(publish.getAttribute("aria-disabled")).toBe("true");
    await act(async () => pending.resolve({ error: message, fieldErrors: { body: message } }));
    // Said in the dialog the author published from, not only by the body behind it.
    expect((await within(dialog).findByRole("alert")).textContent).toContain(message);
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Publish article" }));

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(body.getAttribute("aria-invalid")).toBe("true");
    const described = body.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)?.textContent);
    expect(described).toContain(message);
    expect(within(publication()).getByRole("alert").textContent).toContain(message);
  });

  it("wraps a long title and saves a draft on Enter in it, as the one-line field did", async () => {
    actions.updateArticle.mockResolvedValue({});
    const user = userEvent.setup();
    renderForm(vpnArticle);
    await bodyEditor();

    const title = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Title" });
    expect(title.tagName).toBe("TEXTAREA");
    expect(title.maxLength).toBe(160);
    await user.type(title, " off campus{Enter}");
    expect(title.value).toBe("Connect to the VPN off campus");
    await waitFor(() => expect(actions.updateArticle).toHaveBeenCalledOnce());
    expect(submittedForm().get("title")).toBe("Connect to the VPN off campus");
    expect(submittedForm().get("intent")).toBe("working-draft");

    const summary = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Summary" });
    expect(summary.className).toContain("field-sizing-content");
    expect(summary.maxLength).toBe(500);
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
    await user.click(saveButton());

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

  it("shows Move to trash only when given, and warns there that unsaved edits will be lost", async () => {
    const user = userEvent.setup();
    const { unmount } = renderForm(vpnArticle);
    await bodyEditor();
    expect(screen.queryByRole("button", { name: "Move to trash" })).toBeNull();
    unmount();

    render(
      <AdminArticleForm
        article={{ ...vpnArticle, published: true, workingDraft: { ...vpnArticle, bodyText: "", updated: new Date("2026-12-01T15:30:00Z"), updatedToken: "draft-token" } }}
        role="admin"
        topics={[{ slug: "it", title: "IT Services", parentSlug: null }]}
        owners={[{ id: "1", name: "Pat Editor" }]}
        canTrash
      />,
    );
    await bodyEditor();
    await user.type(screen.getByRole("textbox", { name: "Title" }), " now");
    await user.click(screen.getByRole("button", { name: "Move to trash" }));
    const dialog = await waitFor(() => screen.getByRole("alertdialog"));
    expect(dialog.textContent).toContain("Your unsaved edits in this editor will be lost.");
    expect((dialog.querySelector("input[name=draftToken]") as HTMLInputElement).value).toBe("draft-token");
  });

  it("shows field errors from a new article's save", async () => {
    actions.createArticle.mockResolvedValue({ fieldErrors: { title: "Enter a title." } });
    const user = userEvent.setup();
    renderForm();
    await bodyEditor();

    await user.click(saveButton());

    expect(await screen.findByText("Review the highlighted fields.")).toBeTruthy();
    expect(screen.getByText("Enter a title.")).toBeTruthy();
    expect(actions.createArticle).toHaveBeenCalledOnce();
    expect(JSON.parse(String(actions.createArticle.mock.calls[0][1].get("body")))).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });

  it.each([
    ["a private article", false],
    ["a live article", true],
  ])("doesn't count focusing the body of %s ending in a list as a change", async (_name, published) => {
    const user = userEvent.setup();
    renderForm({
      ...withBody([
        { type: "paragraph", content: [{ type: "text", text: "Steps:" }] },
        { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Open GlobalProtect." }] }] }] },
      ]),
      published,
    }, "1");

    await user.click(within(await bodyEditor()).getByText("Open GlobalProtect."));

    expect(unloadIsBlocked()).toBe(false);
    expect(within(publication()).getByText("Article saved.")).toBeTruthy();
    await user.click(within(publication()).getByRole("button", { name: "Review and publish" }));
    expect(await screen.findByRole("heading", { name: "Article preview" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Proposed article preview" })).toBeNull();
  });

  it("leaves the review settings out of a content-only save", async () => {
    actions.updateArticle.mockResolvedValue({ error: "Stop here." });
    const user = userEvent.setup();
    renderForm({ ...vpnArticle, ownerId: "1", reviewDueOn: "2027-01-15" });
    await bodyEditor();

    await user.type(screen.getByRole("textbox", { name: "Title" }), " off campus");
    await user.click(saveButton());
    await screen.findByText("Stop here.");

    const submitted = submittedForm();
    expect(submitted.get("title")).toBe("Connect to the VPN off campus");
    expect(submitted.has("ownerId")).toBe(false);
    expect(submitted.has("reviewDueOn")).toBe(false);
    expect(submitted.has("reviewToken")).toBe(false);
  });

  it("edits search keywords in Article settings, as a change that is saved with the article", async () => {
    actions.updateArticle.mockResolvedValue({ error: "Stop here." });
    const user = userEvent.setup();
    const { container } = renderForm({ ...vpnArticle, keywords: ["GlobalProtect"] });
    await bodyEditor();

    const field = screen.getByRole("textbox", { name: "Search keywords" });
    expect((field as HTMLTextAreaElement).value).toBe("GlobalProtect");
    // Readers never see them, and the hint counts them against the limit.
    expect(field.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(field.getAttribute("aria-describedby")!.split(" ")[0])?.textContent)
      .toMatch(/Not shown to readers\. Up to 20, each up to 40 characters \(1 of 20\)\./);
    await user.type(field, ", remote access{Enter}VPN client");
    expect(document.getElementById(field.getAttribute("aria-describedby")!.split(" ")[0])?.textContent).toMatch(/\(3 of 20\)/);
    // Enter adds a line, which separates keywords too, instead of saving the draft.
    expect(actions.updateArticle).not.toHaveBeenCalled();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(saveButton());
    await screen.findByText("Stop here.");
    expect(submittedForm().get("keywords")).toBe("GlobalProtect, remote access\nVPN client");
  });

  it("shows changed search keywords in the publication review of a live article", async () => {
    const user = userEvent.setup();
    renderForm({ ...vpnArticle, published: true, keywords: ["GlobalProtect"] });
    await bodyEditor();

    await user.type(screen.getByRole("textbox", { name: "Search keywords" }), ", Duo");
    await user.click(within(actionBar()).getByRole("button", { name: "Review and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Review and publish" });
    const row = within(dialog).getByText("Search keywords (not shown to readers)").closest("div")!;
    expect(row.textContent).toContain("GlobalProtect");
    expect(row.textContent).toContain("GlobalProtect, Duo");
  });

  it("chooses the audience in Article settings, Everyone by default, saying it's only a label", async () => {
    actions.updateArticle.mockResolvedValue({ error: "Stop here." });
    const user = userEvent.setup();
    const { container } = renderForm(vpnArticle);
    await bodyEditor();

    const group = screen.getByRole("radiogroup", { name: "Audience" });
    const radios = within(group).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((radio) => [radio.value, (radio.labels?.[0]?.textContent ?? "")])).toEqual([
      ["everyone", "Everyone"], ["students", "Students only"], ["faculty_staff", "Faculty and staff only"],
    ]);
    expect(within(group).getByRole("radio", { name: "Everyone" })).toHaveProperty("checked", true);
    const hint = document.getElementById(group.getAttribute("aria-describedby")!.split(" ")[0]);
    expect(hint?.textContent).toMatch(/only a label: the guide stays public, and everyone can still find and read it/);
    expect(unloadIsBlocked()).toBe(false);

    await user.click(within(group).getByRole("radio", { name: "Students only" }));
    expect(unloadIsBlocked()).toBe(true);
    expect(await axeViolations(container)).toEqual([]);

    // The draft preview shows the label readers will see.
    await user.click(within(publication()).getByRole("button", { name: "Preview" }));
    const preview = await screen.findByRole("dialog", { name: "Draft preview" });
    expect(within(preview).getByText("For students")).toBeTruthy();
    await user.click(within(preview).getByRole("button", { name: "Close draft preview" }));

    await user.click(saveButton());
    await screen.findByText("Stop here.");
    expect(submittedForm().get("audience")).toBe("students");
  });

  it("starts from the working draft's audience and shows a changed one in the publication review", async () => {
    const user = userEvent.setup();
    renderForm({ ...vpnArticle, published: true, audience: "everyone" });
    await bodyEditor();
    await user.click(screen.getByRole("radio", { name: "Faculty and staff only" }));
    await user.click(within(actionBar()).getByRole("button", { name: "Review and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Review and publish" });
    const row = within(dialog).getByText("Audience").closest("div")!;
    expect(row.textContent).toContain("Live versionEveryone");
    expect(row.textContent).toContain("After publishingFaculty and staff");
  });

  it("leaves the audience out of the review when it matches the live version", async () => {
    const user = userEvent.setup();
    renderForm({ ...vpnArticle, published: true, audience: "students" });
    await bodyEditor();
    expect(screen.getByRole("radio", { name: "Students only" })).toHaveProperty("checked", true);
    await user.type(screen.getByRole("textbox", { name: "Search keywords" }), "Duo");
    await user.click(within(actionBar()).getByRole("button", { name: "Review and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Review and publish" });
    expect(within(dialog).queryByText("Audience")).toBeNull();
  });

  it("shows an audience the server refused", async () => {
    actions.updateArticle.mockResolvedValue({ fieldErrors: { audience: "Choose Everyone, Students only, or Faculty and staff only." } });
    const user = userEvent.setup();
    renderForm(vpnArticle);
    await bodyEditor();
    await user.click(screen.getByRole("radio", { name: "Students only" }));
    await user.click(saveButton());
    const error = await screen.findByText("Choose Everyone, Students only, or Faculty and staff only.");
    expect(screen.getByRole("radiogroup", { name: "Audience" }).getAttribute("aria-describedby")).toContain(error.closest("[id]")!.id);
  });

  it("picks related guides in Article settings, as a change that is saved with the article", async () => {
    actions.updateArticle.mockResolvedValue({ error: "Stop here." });
    const user = userEvent.setup();
    const { container } = renderForm({ ...vpnArticle, relatedSlugs: ["duo"] });
    await bodyEditor();

    const settings = screen.getByRole("group", { name: "Related guides" });
    expect(within(settings).getByText("Set up Duo")).toBeTruthy();
    // The article itself is never offered.
    await user.type(within(settings).getByRole("combobox", { name: "Add a related guide" }), "connect");
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual(["Connect to campus Wi-FiDraft"]);
    await user.click(screen.getByRole("option", { name: /Connect to campus Wi-Fi/ }));
    expect(within(settings).getByText("Draft: listed once it’s published")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(saveButton());
    await screen.findByText("Stop here.");
    expect(JSON.parse(String(submittedForm().get("relatedSlugs")))).toEqual(["duo", "wifi"]);
  });

  it("shows changed related guides, in order, in the publication review", async () => {
    const user = userEvent.setup();
    renderForm({ ...vpnArticle, published: true, relatedSlugs: ["duo", "wifi"] });
    await bodyEditor();

    await user.click(screen.getByRole("button", { name: "Move “Connect to campus Wi-Fi” up" }));
    await user.click(within(actionBar()).getByRole("button", { name: "Review and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Review and publish" });
    const row = within(dialog).getByText("Related guides").closest("div")!;
    expect(row.textContent).toContain("Set up Duo · Connect to campus Wi-Fi");
    expect(row.textContent).toContain("Connect to campus Wi-Fi · Set up Duo");
  });

  it("shows no related guides row in the review when they match the live version", async () => {
    const user = userEvent.setup();
    renderForm({ ...vpnArticle, published: true, relatedSlugs: ["duo"] });
    await bodyEditor();
    await user.type(screen.getByRole("textbox", { name: "Search keywords" }), "Duo");
    await user.click(within(actionBar()).getByRole("button", { name: "Review and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Review and publish" });
    expect(within(dialog).queryByText("Related guides")).toBeNull();
  });

  it("sends a changed review date with its token, and can undo it after someone else changes the review", async () => {
    actions.updateArticle.mockResolvedValueOnce({
      error: "Someone else changed the review settings. Your edits are still here.",
      fieldErrors: { reviewToken: "Undo your review changes to save your other edits." },
    }).mockResolvedValueOnce({ error: "Stop here." });
    const user = userEvent.setup();
    renderForm({ ...vpnArticle, ownerId: "1", reviewDueOn: "2027-01-15" });
    await bodyEditor();

    await user.type(screen.getByRole("textbox", { name: "Title" }), " off campus");
    const dueDate = screen.getByLabelText<HTMLInputElement>("Review due date");
    // A four-digit year at most, as the server and Mark reviewed accept.
    expect(dueDate.max).toBe("9999-12-31");
    fireEvent.change(dueDate, { target: { value: "2027-03-01" } });
    await chooseOwner(user, "Pat Editor", "Unassigned");
    await user.click(saveButton());

    expect(await screen.findByText("Undo your review changes to save your other edits.")).toBeTruthy();
    let submitted = submittedForm();
    expect(submitted.get("reviewDueOn")).toBe("2027-03-01");
    expect(submitted.get("reviewToken")).toBe("1");
    expect(submitted.get("ownerId")).toBe("");
    expect(screen.queryByText(/reload/i)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Undo review changes" }));
    expect(dueDate.value).toBe("2027-01-15");
    expect(ownerTrigger().textContent).toContain("Pat Editor");
    expect(screen.queryByRole("button", { name: "Undo review changes" })).toBeNull();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Title" }).value).toBe("Connect to the VPN off campus");

    await user.click(saveButton());
    await screen.findByText("Stop here.");
    submitted = submittedForm();
    expect(submitted.get("title")).toBe("Connect to the VPN off campus");
    expect(submitted.has("reviewDueOn")).toBe(false);
    expect(submitted.has("ownerId")).toBe(false);
    expect(submitted.has("reviewToken")).toBe(false);
  });

  it("sends a changed review owner with its token", async () => {
    actions.updateArticle.mockResolvedValue({ error: "Stop here." });
    const user = userEvent.setup();
    renderForm({ ...vpnArticle, reviewDueOn: "2027-01-15" });
    await bodyEditor();

    await chooseOwner(user, "Unassigned", "Pat Editor");
    expect(unloadIsBlocked()).toBe(true);
    await user.click(saveButton());
    await screen.findByText("Stop here.");

    const submitted = submittedForm();
    expect(submitted.get("ownerId")).toBe("1");
    expect(submitted.get("reviewToken")).toBe("1");
    expect(submitted.has("reviewDueOn")).toBe(false);
  });

  it("shows the review owner and when the article was last reviewed, and by whom when given, in Review schedule", async () => {
    const { container, unmount } = renderForm({
      ...vpnArticle,
      ownerId: "1",
      // 10 PM in New York on Dec 20, already Dec 21 in UTC: the site's date is the 20th.
      lastReviewedAt: new Date("2026-12-21T03:00:00Z"),
      lastReviewerName: "Alex Admin",
    }, undefined, "admin");
    await bodyEditor();
    const schedule = () => screen.getByRole("region", { name: "Review schedule" });
    expect(ownerTrigger().textContent).toContain("Pat Editor");
    const detail = within(schedule()).getByText("Last reviewed").parentElement!;
    expect(detail.querySelector("dd")?.textContent).toBe("Dec 20, 2026 by Alex Admin");
    expect(detail.querySelector("time")?.getAttribute("dateTime")).toBe("2026-12-21T03:00:00.000Z");
    expect(await axeViolations(container)).toEqual([]);
    unmount();

    // Editors aren't given the reviewer's name, so only the date shows.
    const editorView = renderForm({ ...vpnArticle, lastReviewedAt: new Date("2026-12-21T03:00:00Z"), lastReviewerName: null });
    await bodyEditor();
    expect(within(schedule()).getByText("Last reviewed").parentElement!.querySelector("dd")?.textContent).toBe("Dec 20, 2026");
    editorView.unmount();

    renderForm({ ...vpnArticle, lastReviewedAt: null, lastReviewerName: null });
    await bodyEditor();
    expect(within(schedule()).getByText("Last reviewed").parentElement!.querySelector("dd")?.textContent).toBe("Not reviewed yet");
  });

  it("shows the last review to student workers alongside the owner and due date they can't change", async () => {
    renderForm({ ...vpnArticle, ownerId: "1", reviewDueOn: "2027-03-01", lastReviewedAt: null, lastReviewerName: null }, undefined, "student_worker");
    await bodyEditor();
    const schedule = screen.getByRole("region", { name: "Review schedule" });
    expect([...schedule.querySelectorAll("dt")].map((term) => term.textContent)).toEqual(["Review owner", "Review due date", "Last reviewed"]);
    expect([...schedule.querySelectorAll("dd")].map((value) => value.textContent)).toEqual(["Pat Editor", "Mar 1, 2027", "Not reviewed yet"]);
  });

  it("leaves Last reviewed out of a new article, which has no reviews", async () => {
    renderForm();
    await bodyEditor();
    expect(within(screen.getByRole("region", { name: "Review schedule" })).queryByText("Last reviewed")).toBeNull();
  });

  it("counts typing at the end of a body ending in a list as a change and sends it", async () => {
    actions.updateArticle.mockResolvedValue({ error: "Stop here." });
    const user = userEvent.setup();
    renderForm(withBody([
      { type: "paragraph", content: [{ type: "text", text: "Steps:" }] },
      { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Open GlobalProtect." }] }] }] },
    ]));
    const body = await bodyEditor();

    const editor = (body as HTMLElement & { editor: Editor }).editor;
    act(() => { editor.chain().focus("end").insertContent("Done.").run(); });

    await waitFor(() => expect(unloadIsBlocked()).toBe(true));
    await user.click(saveButton());
    await screen.findByText("Stop here.");
    expect(String(submittedForm().get("body"))).toContain('"text":"Done."');
  });

  it("offers a new-tab sign-in when the session expired, keeping the edits", async () => {
    const expired = { error: "Sign in with an editorial account to change articles.", signInRequired: true };
    actions.updateArticle.mockResolvedValue(expired);
    const user = userEvent.setup();
    renderForm(vpnArticle);
    await bodyEditor();

    await user.type(screen.getByRole("textbox", { name: "Title" }), " off campus");
    await user.click(saveButton());

    const alert = (await screen.findByText(expired.error)).closest<HTMLElement>("[role=alert]")!;
    const link = within(alert).getByRole<HTMLAnchorElement>("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe("/api/admin/auth/login");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener");
    expect(alert.textContent).toContain("in a new tab, then save again. Your changes are still here.");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Title" }).value).toBe("Connect to the VPN off campus");
    expect(unloadIsBlocked()).toBe(true);
  });

  it("doesn't offer sign-in for other errors", async () => {
    actions.updateArticle.mockResolvedValue({ error: "The article could not be saved. Try again." });
    const user = userEvent.setup();
    renderForm(vpnArticle);
    await bodyEditor();

    await user.click(saveButton());

    expect(await screen.findByText("The article could not be saved. Try again.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in again" })).toBeNull();
  });

  it("drops pasted links the server wouldn't accept", async () => {
    const user = userEvent.setup();
    renderForm(vpnArticle);
    const body = await bodyEditor();
    await user.click(within(body).getByText("Install GlobalProtect."));

    const html = '<p>Call <a href="tel:+12039327000">the Help Desk</a>, use <a href="ftp://files.example.edu/x">FTP</a>,'
      + ' see <a href="page.aspx">the old page</a> or <a href="https://www.newhaven.edu/it">IT</a>.</p>';
    const editor = (body as HTMLElement & { editor: Editor }).editor;
    // Runs ProseMirror's paste handling, as a clipboard paste would. jsdom has no ClipboardEvent.
    act(() => { editor.view.pasteHTML(html, new Event("paste") as ClipboardEvent); });

    await waitFor(() => expect(body.textContent).toContain("Call the Help Desk, use FTP, see the old page or IT."));
    expect([...body.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["https://www.newhaven.edu/it"]);
    expect(editor.commands.setLink({ href: "tel:+12039327000" })).toBe(false);
  });

  it("drops pasted links to bare domains, which would be relative", async () => {
    const user = userEvent.setup();
    renderForm(vpnArticle);
    const body = await bodyEditor();
    await user.click(within(body).getByText("Install GlobalProtect."));

    const html = '<p>See <a href="www.newhaven.edu">the site</a>, <a href="help@newhaven.edu">email us</a>'
      + ' or <a href="mailto:help@newhaven.edu">write</a>.</p>';
    const editor = (body as HTMLElement & { editor: Editor }).editor;
    act(() => { editor.view.pasteHTML(html, new Event("paste") as ClipboardEvent); });

    await waitFor(() => expect(body.textContent).toContain("See the site, email us or write."));
    expect([...body.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["mailto:help@newhaven.edu"]);
  });

  it("doesn't set the editor's options again on every keystroke", async () => {
    const user = userEvent.setup();
    renderForm(withBody([{ type: "paragraph" }]));
    const body = await bodyEditor();
    const editor = (body as HTMLElement & { editor: Editor }).editor;
    await user.click(body);
    const setProps = vi.spyOn(editor.view, "setProps");

    await user.keyboard("VPN");

    // Each keystroke re-renders the form; TipTap re-applies its options only when one changed.
    await waitFor(() => expect(body.textContent).toBe("VPN"));
    expect(setProps).not.toHaveBeenCalled();
    // The paste handler is the one the editor started with, and still works.
    expect(editor.view.someProp("handlePaste")).toBeTypeOf("function");
  });

  it("links typed and pasted email addresses and domains", async () => {
    const user = userEvent.setup();
    renderForm(withBody([{ type: "paragraph" }]));
    const body = await bodyEditor();
    const editor = (body as HTMLElement & { editor: Editor }).editor;

    await user.click(body);
    await user.keyboard("Email help@newhaven.edu or see www.newhaven.edu/it and localhost ");
    act(() => { editor.view.pasteText("Or ask it@newhaven.edu, not tel:+12039327000.", new Event("paste") as ClipboardEvent); });

    await waitFor(() => expect([...body.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["help@newhaven.edu", "mailto:help@newhaven.edu"],
      ["www.newhaven.edu/it", "http://www.newhaven.edu/it"],
      ["it@newhaven.edu", "mailto:it@newhaven.edu"],
    ]));
  });

  it("asks for alt text when a screenshot is pasted, then uploads it", async () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:http://localhost/preview");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const fetch = vi.fn().mockResolvedValue(Response.json({ src: "/api/article-images/0b5f2a7c-1d2e-4f30-9a8b-112233445566" }));
    vi.stubGlobal("fetch", fetch);
    const user = userEvent.setup();
    renderForm(vpnArticle);
    const body = await bodyEditor();
    const editor = (body as HTMLElement & { editor: Editor }).editor;
    act(() => { editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1 + "Install ".length); });

    // jsdom has no ClipboardEvent, so call the editor's paste handling with a stand-in.
    const paste = (types: string[]) => {
      const event = { clipboardData: { types, files: [new File([new Uint8Array(64)], "image.png", { type: "image/png" })], getData: () => "" } } as unknown as ClipboardEvent;
      let handled = false;
      act(() => { handled = !!editor.view.someProp("handlePaste", (handle) => handle(editor.view, event, editor.state.doc.slice(0, 0))); });
      return handled;
    };
    // A copied web page or document is pasted as HTML, as before.
    expect(paste(["text/html", "Files"])).toBe(false);
    expect(screen.queryByText(/^Pasted image:/)).toBeNull();

    expect(paste(["Files"])).toBe(true);
    const alt = await screen.findByRole("textbox", { name: "Alt text" });
    expect(document.activeElement).toBe(alt);
    const toolbar = screen.getByRole("toolbar", { name: "Article formatting" });
    // The panel opens under the toolbar, inside its sticky area.
    expect(toolbar.closest(".sticky")!.contains(alt)).toBe(true);
    await user.type(alt, "GlobalProtect sign-in");
    await user.click(screen.getAllByRole("button", { name: "Insert image" }).find((button) => !toolbar.contains(button))!);

    await waitFor(() => expect(screen.queryByText(/^Pasted image:/)).toBeNull());
    expect(fetch).toHaveBeenCalledOnce();
    // The paragraph is split where the image was pasted.
    expect((editor.getJSON().content as JSONContent[]).map((node) => node.type === "image" ? node.attrs?.alt : node.content?.[0]?.text)).toEqual([
      "Before you start", "Install ", "GlobalProtect sign-in", "GlobalProtect.",
    ]);
  });

  it("ignores another pasted or dropped image while one is uploading, and says why", async () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:http://localhost/preview");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    let finishUpload: (response: Response) => void = () => {};
    const fetch = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
      finishUpload = resolve;
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    vi.stubGlobal("fetch", fetch);
    const user = userEvent.setup();
    renderForm(vpnArticle);
    const body = await bodyEditor();
    const editor = (body as HTMLElement & { editor: Editor }).editor;
    act(() => { editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1 + "Install ".length); });

    const file = (name: string) => new File([new Uint8Array(64)], name, { type: "image/png" });
    const paste = (name: string) => {
      const event = { clipboardData: { types: ["Files"], files: [file(name)], getData: () => "" } } as unknown as ClipboardEvent;
      let handled = false;
      act(() => { handled = !!editor.view.someProp("handlePaste", (handle) => handle(editor.view, event, editor.state.doc.slice(0, 0))); });
      return handled;
    };
    const drop = (name: string) => {
      const event = { dataTransfer: { types: ["Files"], files: [file(name)] }, clientX: 0, clientY: 0 } as unknown as DragEvent;
      let handled = false;
      act(() => { handled = !!editor.view.someProp("handleDrop", (handle) => handle(editor.view, event, editor.state.doc.slice(0, 0), false)); });
      return handled;
    };

    expect(paste("first.png")).toBe(true);
    await user.type(await screen.findByRole("textbox", { name: "Alt text" }), "GlobalProtect sign-in");
    const toolbar = screen.getByRole("toolbar", { name: "Article formatting" });
    await user.click(screen.getAllByRole("button", { name: "Insert image" }).find((button) => !toolbar.contains(button))!);
    expect(fetch).toHaveBeenCalledOnce();
    const panel = screen.getByRole("group", { name: "Image source" }).parentElement!;
    const status = within(panel).getByRole("status");
    expect(status.textContent).toBe("Uploading the image…");
    expect(status.className).toContain("sr-only");

    // Neither replaces the panel, which would cancel the upload. The notice shows next to the
    // buttons, and each ignored image puts a new copy in the live region, so it is announced again.
    expect(paste("second.png")).toBe(true);
    expect(status.textContent).toBe("Wait for the current image to finish uploading.");
    expect(status.className).not.toContain("sr-only");
    const firstNotice = status.firstElementChild;
    expect(firstNotice?.textContent).toBe("Wait for the current image to finish uploading.");
    expect(drop("third.png")).toBe(true);
    expect(screen.getByText(/first\.png \(/)).toBeTruthy();
    expect(screen.queryByText(/(second|third)\.png/)).toBeNull();
    expect((fetch.mock.calls[0][1].signal as AbortSignal).aborted).toBe(false);
    expect(within(panel).getByRole("status")).toBe(status);
    expect(status.textContent).toBe("Wait for the current image to finish uploading.");
    expect(status.firstElementChild).not.toBe(firstNotice);
    expect(firstNotice?.isConnected).toBe(false);

    await act(async () => { finishUpload(Response.json({ src: "/api/article-images/0b5f2a7c-1d2e-4f30-9a8b-112233445566" })); });
    await waitFor(() => expect(screen.queryByText(/^Pasted image:/)).toBeNull());
    expect((editor.getJSON().content as JSONContent[]).filter((node) => node.type === "image").map((node) => node.attrs?.alt))
      .toEqual(["GlobalProtect sign-in"]);

    // Once the upload is done, the next image opens the panel again.
    expect(paste("second.png")).toBe(true);
    expect(await screen.findByText(/second\.png \(/)).toBeTruthy();
  });

  it("keeps the formatting toolbar under the site header, on one row that scrolls sideways when narrow, with arrow keys", async () => {
    const user = userEvent.setup();
    renderForm(vpnArticle);
    await bodyEditor();

    const toolbar = screen.getByRole("toolbar", { name: "Article formatting" });
    const area = toolbar.closest<HTMLElement>(".sticky")!;
    expect(area.className).toContain("top-(--kb-header-height)");
    // One row at every width, so the sticky toolbar never grows to cover more of the body.
    expect(toolbar.className).toContain("overflow-x-auto");
    expect(toolbar.className).not.toMatch(/(^|\s|:)flex-wrap\b/);
    // overflow-hidden would make the editor box the scroll container and stop the toolbar sticking.
    expect(area.parentElement!.className).toContain("overflow-clip");
    expect(area.parentElement!.className).not.toContain("overflow-hidden");

    act(() => within(toolbar).getByRole("button", { name: "Bold" }).focus());
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(within(toolbar).getByRole("button", { name: "Italic" }));
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(document.activeElement).toBe(within(toolbar).getByRole("button", { name: /Text style/ }));
  });

  it("shades each end of the toolbar while buttons are hidden past it, and keeps focused buttons clear of the shades", async () => {
    let scrollWidth = 900;
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "toolbar" ? scrollWidth : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "toolbar" ? 360 : 0;
    });
    const user = userEvent.setup();
    renderForm(vpnArticle);
    await bodyEditor();

    const toolbar = screen.getByRole("toolbar", { name: "Article formatting" });
    const frame = toolbar.parentElement!;
    const [start, end] = Array.from(frame.querySelectorAll<HTMLElement>(":scope > span[aria-hidden=true]"));
    // The shared ScrollShade, shown by the frame's data-before and data-more.
    expect(frame.className).toContain("group/scroll");
    expect(start.dataset.scrollShade).toBe("start");
    expect(start.className).toContain("group-data-[before]/scroll:opacity-100");
    expect(end.dataset.scrollShade).toBe("end");
    expect(end.className).toContain("group-data-[more]/scroll:opacity-100");
    // A see-through tint, not a fade from the toolbar's own colour, so it shows over a gap between
    // groups and a half-hidden button shows through it. It stops above the toolbar's border.
    for (const shade of [start, end]) {
      expect(shade.className).toContain("from-(--kb-scroll-shade)");
      expect(shade.className).toContain("bottom-px");
      expect(shade.className).not.toContain("from-kb-panel");
    }
    expect(toolbar.className).toContain("scroll-px-8");
    expect(frame.hasAttribute("data-before")).toBe(false);
    expect(frame.hasAttribute("data-more")).toBe(true);

    toolbar.scrollLeft = 200;
    fireEvent.scroll(toolbar);
    expect(frame.hasAttribute("data-before")).toBe(true);
    expect(frame.hasAttribute("data-more")).toBe(true);

    toolbar.scrollLeft = 540;
    fireEvent.scroll(toolbar);
    expect(frame.hasAttribute("data-more")).toBe(false);

    // Roving focus still works with the shades in place.
    act(() => within(toolbar).getByRole("button", { name: "Bold" }).focus());
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(within(toolbar).getByRole("button", { name: "Italic" }));

    // Nothing to shade when the whole row fits, as on a laptop.
    scrollWidth = 360;
    toolbar.scrollLeft = 0;
    fireEvent.scroll(toolbar);
    expect(frame.hasAttribute("data-before")).toBe(false);
    expect(frame.hasAttribute("data-more")).toBe(false);
    expect(await axeViolations(frame)).toEqual([]);
  });

  it("scrolls a toolbar button that gets keyboard focus clear of the shades, but not one that is clicked or tapped", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "toolbar" ? 900 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "toolbar" ? 360 : 0;
    });
    // The toolbar is 0-360 wide; each button is 40 wide, laid out from the toolbar's scroll position.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const row = this.closest<HTMLElement>("[role=toolbar]");
      const buttons = row ? Array.from(row.querySelectorAll("button")) : [];
      const index = buttons.indexOf(this as HTMLButtonElement);
      const box = this === row || index < 0 ? { left: 0, width: 360 } : { left: index * 40 - row!.scrollLeft, width: 40 };
      return { ...box, right: box.left + box.width, top: 0, bottom: 44, height: 44, x: box.left, y: 0, toJSON: () => box };
    });
    renderForm(vpnArticle);
    await bodyEditor();
    const toolbar = screen.getByRole("toolbar", { name: "Article formatting" });
    toolbar.style.scrollPaddingInline = "32px";
    // The ninth button, 320-360, ends under the end shade.
    const ninth = toolbar.querySelectorAll("button")[8];

    // jsdom counts every focus as visible; a browser doesn't match :focus-visible after a click or tap.
    const matches = Element.prototype.matches;
    const pointer = vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":focus-visible" ? false : matches.call(this, selector);
    });
    act(() => ninth.focus());
    expect(toolbar.scrollLeft).toBe(0);
    pointer.mockRestore();

    // The third button, Text style: Undo and Redo come first, and are disabled until there's an edit.
    act(() => toolbar.querySelectorAll("button")[2].focus());
    act(() => ninth.focus());
    expect(toolbar.scrollLeft).toBe(32);
  });

  it("keeps a toolbar button's tooltip showing after the toolbar or the page scrolls it into view for the keyboard", async () => {
    renderForm(vpnArticle);
    await bodyEditor();
    const toolbar = screen.getByRole("toolbar", { name: "Article formatting" });

    // On a phone the row scrolls sideways to show a button reached with the keyboard.
    await expectTooltipThroughScroll(within(toolbar).getByRole("button", { name: "Bold" }), "Bold", toolbar);
    await expectTooltipThroughScroll(within(toolbar).getByRole("button", { name: "Bulleted list" }), "Bulleted list", toolbar);
    await expectTooltipThroughScroll(within(toolbar).getByRole("button", { name: "Add link" }), "Add link");
  });

  it("opens the link and image panels inside the sticky toolbar area, so they open next to its buttons", async () => {
    const user = userEvent.setup();
    renderForm(vpnArticle);
    await bodyEditor();

    const toolbar = screen.getByRole("toolbar", { name: "Article formatting" });
    const area = toolbar.closest<HTMLElement>(".sticky")!;
    expect(area.contains(toolbar)).toBe(true);
    expect(toolbar.className).not.toContain("sticky");
    expect(area.children).toHaveLength(1);

    await user.click(within(toolbar).getByRole("button", { name: "Add link" }));
    const url = screen.getByRole("textbox", { name: "Link URL" });
    expect(document.activeElement).toBe(url);
    expect(area.contains(url)).toBe(true);
    // A tall panel scrolls inside the room left under the header instead of running off the screen.
    const panels = url.closest(`.${CSS.escape("overflow-y-auto")}`)!;
    expect(panels.parentElement).toBe(area);
    expect(panels.className).toContain("max-h-[calc(100dvh-var(--kb-header-height)-8rem)]");

    await user.click(within(toolbar).getByRole("button", { name: "Insert" }));
    await user.click(await screen.findByRole("menuitem", { name: "Image" }));
    expect(screen.queryByRole("textbox", { name: "Link URL" })).toBeNull();
    const image = await screen.findByRole("textbox", { name: "Image URL" });
    expect(area.contains(image)).toBe(true);
    // The panel takes focus, not the Insert button the menu closes back to.
    await waitFor(() => expect(document.activeElement).toBe(image));
    expect(await axeViolations(area)).toEqual([]);
  });

  it("inserts and edits tables from the toolbar", async () => {
    const user = userEvent.setup();
    renderForm(withBody([{ type: "paragraph", content: [{ type: "text", text: "Compare the apps." }] }]));
    const body = await bodyEditor();
    const editor = (body as HTMLElement & { editor: Editor }).editor;
    const options = () => screen.getByRole("button", { name: "Table options" });
    expect(options().hasAttribute("disabled") || options().getAttribute("aria-disabled") === "true").toBe(true);

    act(() => { editor.commands.focus("end"); });
    // TipTap focuses on the next frame; a menu that opened first would close as focus left it.
    await waitFor(() => expect(document.activeElement).toBe(body));
    const insert = screen.getByRole("button", { name: "Insert" });
    // The Insert menu holds every block, so the toolbar fits on one row on a laptop.
    await user.click(insert);
    const blocks = await screen.findByRole("menu", { name: "Insert" });
    expect(within(blocks).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Image", "Alert", "Tabs", "Accordion", "Table"]);
    await user.click(within(blocks).getByRole("menuitem", { name: "Table" }));
    const table = await within(body).findByRole("table");
    expect(within(table).getAllByRole("columnheader")).toHaveLength(3);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    // Blocks can't go in a cell, so the whole menu is turned off.
    expect(insert.hasAttribute("disabled") || insert.getAttribute("aria-disabled") === "true").toBe(true);
    // Nor can headings, so the text style menu offers only Paragraph.
    await waitFor(() => expect(screen.queryByRole("menu", { name: "Insert" })).toBeNull(), { timeout: 3000 });
    await user.click(screen.getByRole("button", { name: "Text style: Paragraph" }));
    // React Aria names the menu by its button.
    const styles = await screen.findByRole("menu", { name: "Text style: Paragraph" });
    expect(within(styles).getAllByRole("menuitemradio").map((item) => [item.textContent, item.getAttribute("aria-disabled")]))
      .toEqual([["Paragraph", null], ["Heading 2", "true"], ["Heading 3", "true"]]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu", { name: "Text style: Paragraph" })).toBeNull(), { timeout: 3000 });

    // Wait for the previous menu to finish closing before reopening it; under
    // full-suite load the exit transition can outlast the default 1 s timeout.
    const chooseTableOption = async (name: string) => {
      await waitFor(() => expect(screen.queryByRole("menu", { name: "Table options" })).toBeNull(), { timeout: 3000 });
      await user.click(options());
      await user.click(await screen.findByRole("menuitem", { name }, { timeout: 3000 }));
    };
    await chooseTableOption("Add row below");
    await waitFor(() => expect(within(body).getAllByRole("row")).toHaveLength(4));
    await chooseTableOption("Add column right");
    await waitFor(() => expect(within(body).getAllByRole("columnheader")).toHaveLength(4));
    await chooseTableOption("Delete table");
    await waitFor(() => expect(within(body).queryByRole("table")).toBeNull());
  });

  it("lays out Publication's buttons evenly: Save alone, Review and publish with Preview, then Cancel as a link", async () => {
    renderForm({ ...vpnArticle, published: true, workingDraft: { ...vpnArticle, bodyText: "", updated: new Date("2026-12-01T15:30:00Z"), updatedToken: "d1" } });
    await bodyEditor();

    const save = saveButton("Save working draft");
    const actions = save.parentElement!;
    // A column of full-width HeroUI buttons, 44px tall on phones and touch screens.
    expect(actions.className).toContain("touch:*:min-h-11");
    expect(actions.className).toContain("[&>button]:w-full");
    expect(actions.firstElementChild).toBe(save);
    const pair = save.nextElementSibling!;
    expect([...pair.children].map((child) => child.textContent)).toEqual(["Review and publish", "Preview"]);
    // Side by side only where both fit.
    expect(pair.className).toContain("@sm:grid-cols-2");
    const cancel = within(actions).getByRole("link", { name: "Cancel" });
    expect(actions.lastElementChild).toBe(cancel);
    // The article's other actions share each row evenly.
    const more = within(publication()).getByRole("button", { name: "Duplicate" }).parentElement!;
    expect([...more.children].map((child) => child.textContent)).toEqual(["Duplicate", "Unpublish", "Discard working draft"]);
    expect(more.className).toContain("*:grow");
    expect(more.className).toContain("touch:*:min-h-11");
    // The bottom bar's buttons are 44px tall on phones and touch screens too.
    expect(actionBar().className).toContain("touch:[&>button]:min-h-11");
  });

  it("offers additional topics as checkboxes with 44px rows on phones, sending one additionalTopicSlug each", async () => {
    actions.updateArticle.mockResolvedValue({ error: "Stop here." });
    const user = userEvent.setup();
    render(
      <AdminArticleForm
        article={vpnArticle}
        role="editor"
        topics={[
          { slug: "it", title: "IT Services", parentSlug: null },
          { slug: "wifi", title: "Wi-Fi", parentSlug: "it" },
          { slug: "email", title: "Email", parentSlug: null },
        ]}
        owners={[]}
      />,
    );
    await bodyEditor();

    const group = screen.getByRole("group", { name: "Additional topics" });
    const boxes = within(group).getAllByRole<HTMLInputElement>("checkbox");
    expect(boxes.map((box) => box.closest("label")?.textContent)).toEqual(["IT Services", "IT Services / Wi-Fi", "Email"]);
    // The primary topic can't also be an additional one.
    expect(boxes[0].disabled).toBe(true);
    for (const box of boxes) {
      expect(box.closest("label")!.className).toContain("max-table:min-h-11");
      expect(box.closest("label")!.className).toContain("touch:min-h-11");
    }
    await user.click(within(group).getByRole("checkbox", { name: "IT Services / Wi-Fi" }));
    await user.click(within(group).getByRole("checkbox", { name: "Email" }));
    expect(unloadIsBlocked()).toBe(true);
    expect(await axeViolations(group)).toEqual([]);

    await user.click(saveButton());
    await screen.findByText("Stop here.");
    expect(submittedForm().getAll("additionalTopicSlug")).toEqual(["wifi", "email"]);
  });

  it("keeps controls in the body clear of the sticky toolbar when they get focus", async () => {
    renderForm(withBody([{ type: "image", attrs: { src: "https://www.newhaven.edu/vpn.png", alt: "VPN" } }, { type: "paragraph" }]));
    const body = await bodyEditor();

    const toolbar = screen.getByRole("toolbar", { name: "Article formatting" });
    const box = toolbar.closest(".sticky")!.parentElement!;
    // The toolbar area's measured height (jsdom lays nothing out, so 0px here).
    expect(box.style.getPropertyValue("--kb-editor-toolbar-height")).toBe("0px");
    const surface = body.parentElement!;
    expect(surface.className).toContain("[&_.tiptap_*]:scroll-mt-(--kb-editor-toolbar-height)");
    // Remove buttons and the block controls are 44px on phones and touch screens.
    expect(screen.getByRole("button", { name: "Remove image" }).className).toContain("touch:size-11");
  });

  describe("a tab group's and an accordion's header", () => {
    const panel = (label: string): JSONContent => ({ type: "paragraph", content: [{ type: "text", text: label }] });
    const groups = withBody([
      { type: "articleTabs", content: [
        { type: "articleTab", attrs: { label: "Windows" }, content: [panel("Open Start.")] },
        { type: "articleTab", attrs: { label: "Mac" }, content: [panel("Open Finder.")] },
      ] },
      { type: "articleAccordion", content: [{ type: "articleAccordionItem", attrs: { title: "It won't open" }, content: [panel("Restart.")] }] },
    ]);
    // A window sm (40rem) or wider, or a narrower one; jsdom's own matchMedia matches nothing.
    const windowWidth = (wide: boolean) => vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
      matches: wide && query === "(width >= 40rem)", media: query, onchange: null, addListener() {}, removeListener() {},
      addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
    }));
    afterEach(() => vi.restoreAllMocks());
    const tooltipAfterFocus = async (button: HTMLElement) => {
      // Keyboard focus, as from Tab: a tooltip opens on focus only when the focus ring shows.
      fireEvent.keyDown(document.body, { key: "Tab" });
      act(() => button.focus());
      // Longer than the tooltip's delay, so one that was going to open has.
      await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
      const tooltip = screen.queryByRole("tooltip")?.textContent ?? null;
      act(() => button.blur());
      return tooltip;
    };

    it("keeps Add and Remove on the name's row, Add an icon named by its label below sm", async () => {
      windowWidth(false);
      renderForm(groups);
      await bodyEditor();

      for (const [add, remove, name] of [["Add tab", "Remove tab group", "Tabbed content"], ["Add section", "Remove accordion", "Accordion"]]) {
        const addButton = screen.getByRole("button", { name: add });
        const removeButton = screen.getByRole("button", { name: remove });
        const header = addButton.parentElement!.parentElement!;
        // The name, then the buttons together: two columns, so the buttons never drop under the name.
        expect(header.firstElementChild!.textContent).toBe(name);
        expect(header.className.split(/\s+/)).toEqual(expect.arrayContaining(["grid", "grid-cols-[minmax(0,1fr)_auto]"]));
        expect(header.className).not.toContain("flex-wrap");
        expect(removeButton.parentElement).toBe(addButton.parentElement);
        // A 44px circle below sm: the label is hidden there but stays the button's name.
        expect(addButton.className.split(/\s+/)).toEqual(expect.arrayContaining(["touch:h-11", "max-sm:w-11", "max-sm:px-0"]));
        expect(addButton.getAttribute("aria-label")).toBeNull();
        expect(within(addButton).getByText(add).className).toBe("max-sm:sr-only");
        expect(await tooltipAfterFocus(addButton)).toBe(add);
        expect(await tooltipAfterFocus(removeButton)).toBe(remove);
      }
    });

    it("opens a keyboard user's tooltip again after the page scrolls the button into view", async () => {
      windowWidth(false);
      renderForm(groups);
      await bodyEditor();
      const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

      for (const name of ["Add tab", "Remove tab group"]) {
        const button = screen.getByRole("button", { name });
        fireEvent.keyDown(document.body, { key: "Tab" });
        act(() => button.focus());
        await wait(50);
        expect(screen.getByRole("tooltip").textContent).toBe(name);
        // React Aria closes a tooltip when the page scrolls, as it does to show a button reached by Tab.
        fireEvent.scroll(window);
        await wait(0);
        expect(screen.queryByRole("tooltip")).toBeNull();
        // Once the page is still, it opens again, since the button still has keyboard focus.
        await wait(300);
        expect(screen.getByRole("tooltip").textContent).toBe(name);

        // Escape still closes it for good.
        fireEvent.keyDown(button, { key: "Escape" });
        await wait(300);
        expect(screen.queryByRole("tooltip")).toBeNull();
        act(() => button.blur());
        await wait(50);
      }
    });

    it("doesn't open a tooltip again after a scroll once focus has moved on", async () => {
      windowWidth(false);
      renderForm(groups);
      await bodyEditor();
      const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

      const button = screen.getByRole("button", { name: "Remove tab group" });
      fireEvent.keyDown(document.body, { key: "Tab" });
      act(() => button.focus());
      await wait(50);
      fireEvent.scroll(window);
      act(() => button.blur());
      await wait(300);
      expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("shows Add's label from sm, so its tooltip would only repeat it", async () => {
      windowWidth(true);
      const { container } = renderForm(groups);
      await bodyEditor();

      const addButton = screen.getByRole("button", { name: "Add tab" });
      expect(await tooltipAfterFocus(addButton)).toBeNull();
      // Remove is always an icon, so it always has its tooltip.
      expect(await tooltipAfterFocus(screen.getByRole("button", { name: "Remove tab group" }))).toBe("Remove tab group");
      expect(await axeViolations(container)).toEqual([]);
    });
  });

  it("gives every toolbar button a 44px target on phones and touch screens", async () => {
    renderForm(vpnArticle);
    await bodyEditor();

    const buttons = within(screen.getByRole("toolbar", { name: "Article formatting" })).getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(10);
    for (const button of buttons) {
      expect(button.className, button.getAttribute("aria-label") ?? button.textContent ?? "").toMatch(/\btouch:(size|h)-11\b/);
    }
  });

  it("styles the body like the published article, and names its tables", async () => {
    const content: JSONContent[] = [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Before you start" }] },
      { type: "paragraph", content: [{ type: "text", text: "Install it." }] },
      { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Open it." }] }] }] },
      { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "A note." }] }] },
      {
        type: "table",
        content: [
          { type: "tableRow", content: [{ type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "App" }] }] }] },
          { type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "VPN" }] }] }] },
        ],
      },
    ];
    renderForm(withBody(content));
    const body = await bodyEditor();
    const { container: article } = render(<ArticleBody body={{ type: "doc", content }} />);

    for (const selector of ["h2", "p", "ol", "li", "blockquote", "table", "th", "td"]) {
      // All but the public table's sticky first column and its edges.
      const published = article.querySelector(selector)!.className.split(" ").filter((name) => !/sticky|start-0|z-|shadow|border|first:bg|bg-kb|group-data/.test(name));
      expect(body.querySelector(selector)!.className.split(" "), selector).toEqual(expect.arrayContaining(published));
    }
    expect(body.querySelector("h2")!.className).toBe(articleProse.heading);
    // TipTap's scrolling wrapper is a named group that takes keyboard focus, like the article's table region.
    const wrapper = body.querySelector(".tableWrapper")!;
    expect(wrapper.getAttribute("role")).toBe("group");
    expect(wrapper.getAttribute("aria-label")).toBe("Table");
    expect(wrapper.getAttribute("tabindex")).toBe("0");
    expect(body.parentElement!.className).toContain(articleProse.body);
    // Focused itself, it scrolls with the arrow keys, and the editor doesn't act on them.
    const editorKeys = vi.fn();
    body.addEventListener("keydown", editorKeys);
    fireEvent.keyDown(wrapper, { key: "ArrowRight" });
    expect(wrapper.scrollLeft).toBe(40);
    fireEvent.keyDown(wrapper, { key: "Home" });
    expect(wrapper.scrollLeft).toBe(0);
    fireEvent.keyDown(wrapper, { key: "Enter" });
    expect(editorKeys).not.toHaveBeenCalled();
    // Tab still moves on.
    fireEvent.keyDown(wrapper, { key: "Tab" });
    expect(editorKeys).toHaveBeenCalledOnce();
  });

  it("flags an image whose alt text is empty", async () => {
    const user = userEvent.setup();
    renderForm(withBody([
      { type: "image", attrs: { src: "https://www.newhaven.edu/vpn.png", alt: "" } },
      { type: "paragraph" },
    ]));
    await bodyEditor();

    const alt = await screen.findByRole<HTMLInputElement>("textbox", { name: "Alt text" });
    expect(alt.getAttribute("aria-invalid")).toBe("true");
    const hint = screen.getByText("Enter alt text that describes the image.");
    expect(alt.getAttribute("aria-describedby")).toBe(hint.id);

    await user.type(alt, "VPN settings dialog");
    expect(alt.hasAttribute("aria-invalid")).toBe(false);
    expect(screen.queryByText("Enter alt text that describes the image.")).toBeNull();
  });

  it("shows when the working draft was saved in Connecticut time", async () => {
    const updated = new Date("2026-12-02T03:15:00Z");
    renderForm({ ...vpnArticle, published: true, workingDraft: { ...vpnArticle, bodyText: "", updated, updatedToken: "t" } });
    await bodyEditor();

    const saved = within(publication()).getByText("Dec 1, 2026,", { exact: false }).closest("time")!;
    expect(saved.textContent).toBe("Dec 1, 2026, 10:15 PM EST");
    expect(saved.getAttribute("datetime")).toBe("2026-12-02T03:15:00.000Z");
    expect(publication().textContent).not.toContain("UTC");
  });

  it.each([
    ["without a working draft", null, "Revision restored."],
    ["into a working draft", { ...vpnArticle, bodyText: "Before you start\nInstall GlobalProtect.", updated: new Date("2026-12-02T10:00:00Z"), updatedToken: "2026-12-02T10:00:00.000000Z" }, "Revision restored as a working draft."],
  ])("describes a restore %s", async (_name, workingDraft, notice) => {
    renderForm({ ...vpnArticle, workingDraft }, "restored");
    await bodyEditor();

    expect(screen.getByRole("status").textContent).toBe(notice);
  });

  describe("templates", () => {
    function templates() {
      return screen.getByRole("group", { name: "Start from a template" });
    }

    function templateButton(name: string) {
      return within(templates()).getByRole("button", { name });
    }

    it("offers templates for a new article, starting on Blank, and fills the body with the one chosen", async () => {
      actions.createArticle.mockResolvedValue({ error: "Stop here." });
      const user = userEvent.setup();
      const { container } = renderForm();
      await bodyEditor();

      expect(within(templates()).getAllByRole("button").map((button) => button.textContent))
        .toEqual(["Blank", "How-to", "Troubleshooting", "Known issue", "FAQ"]);
      expect(templateButton("Blank").getAttribute("aria-pressed")).toBe("true");
      await user.click(templateButton("How-to"));

      expect(templateButton("How-to").getAttribute("aria-pressed")).toBe("true");
      expect(templateButton("Blank").getAttribute("aria-pressed")).toBe("false");
      const body = await bodyEditor();
      expect([...body.querySelectorAll("h2")].map((heading) => heading.textContent))
        .toEqual(["Before you start", "Steps", "If it didn’t work"]);
      // Placeholder text alone isn't an unsaved change.
      expect(unloadIsBlocked()).toBe(false);
      expect(await axeViolations(container)).toEqual([]);

      await user.click(templateButton("FAQ"));
      expect(body.querySelectorAll("h2")).toHaveLength(0);
      expect([...body.querySelectorAll("input")].map((input) => input.value)).toEqual(["Question one?", "Question two?", "Question three?"]);

      await user.click(saveButton());
      await screen.findByText("Stop here.");
      const sent = String(actions.createArticle.mock.lastCall![1].get("body"));
      expect(sent).toContain('"type":"articleAccordion"');
      expect(sent).toContain('"title":"Question two?"');
    });

    it("stops offering templates once the body is edited, so typed work is never replaced, until it is cleared", async () => {
      renderForm();
      const body = await bodyEditor();
      const editor = (body as HTMLElement & { editor: Editor }).editor;
      await userEvent.setup().click(templateButton("Troubleshooting"));

      act(() => { editor.chain().focus("end").insertContent("My own words.").run(); });
      await waitFor(() => expect(templateButton("Blank").hasAttribute("disabled")).toBe(true));
      expect(templates().textContent).toContain("To choose a template, clear the article body first.");
      expect(templateButton("Troubleshooting").getAttribute("aria-pressed")).toBe("true");
      expect(unloadIsBlocked()).toBe(true);

      act(() => { editor.commands.clearContent(true); });
      await waitFor(() => expect(templateButton("Blank").getAttribute("aria-pressed")).toBe("true"));
      expect(templateButton("How-to").hasAttribute("disabled")).toBe(false);
    });

    it("isn't offered when editing an existing article", async () => {
      renderForm(vpnArticle);
      await bodyEditor();
      expect(screen.queryByRole("group", { name: "Start from a template" })).toBeNull();
    });
  });

  describe("Duplicate", () => {
    const draftUpdated = "2026-12-02T10:00:00.000000Z";
    const withWorkingDraft: Article = {
      ...vpnArticle,
      published: true,
      workingDraft: { ...vpnArticle, title: "VPN on a phone", bodyText: "", updated: new Date("2026-12-02T10:00:00Z"), updatedToken: draftUpdated },
    };

    it.each([
      ["the saved draft", vpnArticle, "", "Connect to the VPN (copy)"],
      ["the published version", { ...vpnArticle, published: true }, "", "Connect to the VPN (copy)"],
      ["the working draft", withWorkingDraft, draftUpdated, "VPN on a phone (copy)"],
    ] as const)("says it copies %s, names the copy, and sends the version it described", async (source, article, draftToken, copy) => {
      actions.duplicateArticle.mockResolvedValue({ error: "Stop here." });
      const user = userEvent.setup();
      renderForm(article, undefined, "student_worker");
      await bodyEditor();

      await user.click(within(publication()).getByRole("button", { name: "Duplicate" }));
      const dialog = await waitFor(() => screen.getByRole("alertdialog", { name: "Duplicate this article?" }));
      expect(dialog.textContent).toContain(`This copies ${source} of`);
      expect(dialog.textContent).toContain(`called ${copy}`);
      expect(dialog.textContent).toContain("Its review owner and due date start empty.");
      expect(dialog.textContent).not.toContain("unsaved edits");
      expect(await axeViolations(dialog)).toEqual([]);

      await user.click(within(dialog).getByRole("button", { name: "Duplicate" }));
      expect(await within(dialog).findByText("Stop here.")).toBeTruthy();
      const form = actions.duplicateArticle.mock.lastCall![1];
      expect(Object.fromEntries(form)).toEqual({ slug: "vpn", updatedToken: vpnArticle.updatedToken, draftToken });
    });

    it("warns that unsaved edits aren't copied", async () => {
      const user = userEvent.setup();
      renderForm(vpnArticle);
      await bodyEditor();
      await user.type(screen.getByRole("textbox", { name: "Title" }), " now");

      await user.click(within(publication()).getByRole("button", { name: "Duplicate" }));
      const dialog = await waitFor(() => screen.getByRole("alertdialog"));
      expect(dialog.textContent).toContain("Your unsaved edits aren’t copied");
    });

    it("isn't offered for a new article, and shows a notice when the copy opens", async () => {
      const { unmount } = renderForm();
      await bodyEditor();
      expect(screen.queryByRole("button", { name: "Duplicate" })).toBeNull();
      unmount();

      renderForm({ ...vpnArticle, title: "Connect to the VPN (copy)", slug: "vpn-copy" }, "duplicated");
      await bodyEditor();
      expect(screen.getByRole("status").textContent)
        .toBe("Copy created as a private draft. Check its title, URL slug and content before it goes live.");
    });
  });
});
