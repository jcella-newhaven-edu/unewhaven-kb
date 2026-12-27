import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keepFormOnFailure } from "@/app/admin/admin-feedback";
import TopicForm from "@/app/admin/topics/editor";
import type { TopicActionState } from "@/lib/admin/topic-actions";

type TopicAction = (previous: TopicActionState, form: FormData) => Promise<TopicActionState>;
const actions = vi.hoisted(() => ({
  createTopic: vi.fn<TopicAction>(),
  updateTopic: vi.fn<TopicAction>(),
}));

vi.mock("@/lib/admin/topic-actions", () => actions);
// The form's unsaved-changes warning navigates with the app router.
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
}));

const offline = "Couldn’t reach the server. Your changes are still here — try again.";

/** Returns the error a Next.js navigation helper throws. */
function thrownBy(navigate: () => never) {
  try {
    navigate();
  } catch (error) {
    return error;
  }
  throw new Error("The navigation helper did not throw.");
}

beforeEach(() => {
  actions.createTopic.mockReset();
  actions.updateTopic.mockReset();
});

describe("keepFormOnFailure", () => {
  it("passes the action's own result through", async () => {
    const action = vi.fn<TopicAction>().mockResolvedValue({ fieldErrors: { title: "Enter a title." } });
    const form = new FormData();
    form.set("title", "");

    await expect(keepFormOnFailure(action)({ error: "Earlier" }, form)).resolves.toEqual({ fieldErrors: { title: "Enter a title." } });
    expect(action).toHaveBeenCalledExactlyOnceWith({ error: "Earlier" }, form);
  });

  it("turns a failed request into the form's error state", async () => {
    const failure = new TypeError("Failed to fetch");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(keepFormOnFailure(() => Promise.reject(failure))({}, new FormData())).resolves.toEqual({ error: offline });
    expect(logged).toHaveBeenCalledWith(failure);
  });

  it.each([
    ["redirect()", () => redirect("/admin/topics?saved=1")],
    ["permanentRedirect()", () => permanentRedirect("/admin/topics")],
    ["notFound()", () => notFound()],
  ])("re-throws the navigation error from %s", async (_name, navigate) => {
    const navigation = thrownBy(navigate);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(keepFormOnFailure(() => Promise.reject(navigation))({}, new FormData())).rejects.toBe(navigation);
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("a form saved through keepFormOnFailure", () => {
  it("shows the failure as the form's error and keeps what was typed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    actions.createTopic.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    render(<TopicForm parentTopics={[]} />);

    await user.type(screen.getByRole("textbox", { name: "Title" }), "Printing and Copying");
    await user.type(screen.getByRole("textbox", { name: "Description" }), "Campus printers.");
    await user.click(screen.getByRole("button", { name: "Create topic" }));

    expect((await screen.findByRole("alert")).textContent).toContain(offline);
    expect(actions.createTopic).toHaveBeenCalledOnce();
    const submitted = actions.createTopic.mock.calls[0][1];
    expect(submitted.get("title")).toBe("Printing and Copying");
    expect(submitted.get("slug")).toBe("printing-and-copying");

    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Title" }).value).toBe("Printing and Copying");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "URL slug" }).value).toBe("printing-and-copying");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Description" }).value).toBe("Campus printers.");
    expect(screen.getByRole("button", { name: "Create topic" })).toBeTruthy();
  });

  it("clears the failure once a retry succeeds with field errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    actions.createTopic
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ fieldErrors: { slug: "That URL is already used." } });
    const user = userEvent.setup();
    render(<TopicForm parentTopics={[]} />);

    await user.type(screen.getByRole("textbox", { name: "Title" }), "Printing");
    await user.click(screen.getByRole("button", { name: "Create topic" }));
    expect((await screen.findByRole("alert")).textContent).toContain(offline);

    await user.click(screen.getByRole("button", { name: "Create topic" }));
    expect(await screen.findByText("Review the fields marked below.")).toBeTruthy();
    expect(screen.queryByText(offline)).toBeNull();
    expect(screen.getByText("That URL is already used.")).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Title" }).value).toBe("Printing");
  });

  it("offers a new-tab sign-in when the session expired", async () => {
    const expired = { error: "Sign in with an editorial account to change topics.", signInRequired: true };
    actions.createTopic.mockResolvedValue(expired);
    const user = userEvent.setup();
    render(<TopicForm parentTopics={[]} />);

    await user.type(screen.getByRole("textbox", { name: "Title" }), "Printing");
    await user.click(screen.getByRole("button", { name: "Create topic" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(expired.error);
    const link = within(alert).getByRole<HTMLAnchorElement>("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe("/api/admin/auth/login");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener");
    expect(alert.textContent).toContain("in a new tab, then save again. Your changes are still here.");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Title" }).value).toBe("Printing");
  });
});

