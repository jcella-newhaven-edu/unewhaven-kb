import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import UnsavedChangesWarning from "@/app/admin/articles/unsaved-changes";
import { requestEditorNavigation } from "@/lib/editor-navigation";

const router = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => router,
  usePathname: () => "/admin/articles/vpn",
  useSearchParams: () => new URLSearchParams(),
}));

const editorPath = "/admin/articles/vpn";

function Page({ active }: { active: boolean }) {
  return (
    <>
      <a href="/admin?sort=title#list">Dashboard</a>
      <a href="#body">Jump to body</a>
      <a href="?tab=history">History tab</a>
      <a href="https://www.newhaven.edu/">University site</a>
      <a href="/admin/export" download>Download export</a>
      <a href="/articles/vpn" target="_blank">Open live article</a>
      <form action="/api/admin/auth/logout" method="post">
        <button type="submit">Sign out</button>
      </form>
      <UnsavedChangesWarning active={active} />
    </>
  );
}

/** Records whether the browser would have followed each click and submission. */
let followed: string[];
function recordDefault(event: Event) {
  const link = event.type === "click" && event.target instanceof Element ? event.target.closest("a") : null;
  if (event.type !== "submit" && !link) return;
  if (!event.defaultPrevented) followed.push(link?.getAttribute("href") ?? "submit");
  // jsdom can't navigate; stop it from trying.
  event.preventDefault();
}

function unloadIsBlocked() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function confirmation() {
  return screen.queryByRole("alertdialog", { name: "Discard unsaved changes?" });
}

beforeEach(() => {
  followed = [];
  router.push.mockReset();
  history.replaceState(null, "", editorPath);
  document.addEventListener("click", recordDefault);
  document.addEventListener("submit", recordDefault);
});

afterEach(() => {
  document.removeEventListener("click", recordDefault);
  document.removeEventListener("submit", recordDefault);
});

describe("UnsavedChangesWarning", () => {
  it("leaves the page alone when nothing is unsaved", async () => {
    const user = userEvent.setup();
    render(<Page active={false} />);

    expect(unloadIsBlocked()).toBe(false);
    await user.click(screen.getByRole("link", { name: "Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(followed).toEqual(["/admin?sort=title#list", "submit"]);
    expect(confirmation()).toBeNull();

    const leave = vi.fn();
    requestEditorNavigation(leave);
    expect(leave).toHaveBeenCalledOnce();
  });

  it("asks before the browser unloads the page", () => {
    render(<Page active />);
    expect(unloadIsBlocked()).toBe(true);
  });

  it("asks before following an in-app link and can stay on the page", async () => {
    const user = userEvent.setup();
    render(<Page active />);

    await user.click(screen.getByRole("link", { name: "Dashboard" }));
    expect(followed).toEqual([]);
    expect(confirmation()).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Stay on page" }));
    expect(confirmation()).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
    expect(unloadIsBlocked()).toBe(true);
  });

  it("navigates in the app after the editor confirms leaving", async () => {
    const user = userEvent.setup();
    render(<Page active />);

    await user.click(screen.getByRole("link", { name: "Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));

    expect(router.push).toHaveBeenCalledExactlyOnceWith("/admin?sort=title#list");
    expect(confirmation()).toBeNull();
  });

  it("treats a different query string as leaving the editor", async () => {
    const user = userEvent.setup();
    render(<Page active />);

    await user.click(screen.getByRole("link", { name: "History tab" }));
    expect(followed).toEqual([]);
    expect(confirmation()).not.toBeNull();
  });

  it("asks before leaving for another site", async () => {
    const user = userEvent.setup();
    render(<Page active />);

    await user.click(screen.getByRole("link", { name: "University site" }));
    expect(followed).toEqual([]);
    expect(confirmation()).not.toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("lets links through that keep the editor open", async () => {
    const user = userEvent.setup();
    render(<Page active />);

    await user.click(screen.getByRole("link", { name: "Jump to body" }));
    await user.click(screen.getByRole("link", { name: "Download export" }));
    await user.click(screen.getByRole("link", { name: "Open live article" }));
    await user.keyboard("{Control>}");
    await user.click(screen.getByRole("link", { name: "Dashboard" }));
    await user.keyboard("{/Control}");

    expect(followed).toEqual(["#body", "/admin/export", "/articles/vpn", "/admin?sort=title#list"]);
    expect(confirmation()).toBeNull();
  });

  it("holds an app navigation until the editor confirms it", async () => {
    const user = userEvent.setup();
    render(<Page active />);
    const leave = vi.fn();

    act(() => requestEditorNavigation(leave));
    expect(leave).not.toHaveBeenCalled();
    expect(confirmation()).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(leave).toHaveBeenCalledOnce();
  });

  it("confirms signing out, then submits the form without a second prompt", async () => {
    const user = userEvent.setup();
    render(<Page active />);

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(followed).toEqual([]);
    expect(confirmation()).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(followed).toEqual(["submit"]);
    // The sign-out's own page unload goes through once.
    expect(unloadIsBlocked()).toBe(false);
    expect(unloadIsBlocked()).toBe(true);
  });

  it("disarms once the changes are saved", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Page active />);
    const leave = vi.fn();
    act(() => requestEditorNavigation(leave));
    expect(confirmation()).not.toBeNull();

    rerender(<Page active={false} />);

    expect(confirmation()).toBeNull();
    expect(unloadIsBlocked()).toBe(false);
    await user.click(screen.getByRole("link", { name: "Dashboard" }));
    expect(followed).toEqual(["/admin?sort=title#list"]);
    expect(leave).not.toHaveBeenCalled();
  });
});
