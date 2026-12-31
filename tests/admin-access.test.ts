import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionSession, requireAdminPage } from "@/lib/admin/access";
import { getAdminSession, readAdminSession } from "@/lib/admin/auth";
import type { AdminRole } from "@/lib/admin/roles";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn(), getAdminSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
}));

const session = (role: AdminRole) => ({ id: "account", displayName: "Pat", email: null, role });
const messages = { signIn: "Sign in with an administrator account to do this.", forbidden: "Only administrators can do this." };

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(getAdminSession).mockReset();
});

describe("actionSession", () => {
  it("asks to try again when the session can't be checked, and to sign in again when there is none", async () => {
    vi.mocked(readAdminSession).mockResolvedValue(undefined);
    expect(await actionSession({ need: "any", signIn: messages.signIn })).toEqual({
      failure: { error: "Your sign-in could not be checked. Try again." },
    });
    vi.mocked(readAdminSession).mockResolvedValue(null);
    expect(await actionSession({ need: "admin", ...messages })).toEqual({
      failure: { error: messages.signIn, signInRequired: true },
    });
  });

  it.each([
    ["any", "student_worker", true],
    ["publisher", "student_worker", false],
    ["publisher", "editor", true],
    ["publisher", "admin", true],
    ["admin", "editor", false],
    ["admin", "admin", true],
  ] as const)("for %s access, lets a signed-in %s in: %s", async (need, role, allowed) => {
    vi.mocked(readAdminSession).mockResolvedValue(session(role));
    const access = need === "any" ? { need, signIn: messages.signIn } : { need, ...messages };
    expect(await actionSession(access)).toEqual(allowed ? { session: session(role) } : { failure: { error: messages.forbidden } });
  });
});

describe("requireAdminPage", () => {
  it.each([
    ["any", "student_worker", true],
    ["publisher", "student_worker", false],
    ["publisher", "editor", true],
    ["admin", "editor", false],
    ["admin", "admin", true],
  ] as const)("for %s access, lets a signed-in %s in: %s", async (need, role, allowed) => {
    vi.mocked(getAdminSession).mockResolvedValue(session(role));
    if (allowed) await expect(requireAdminPage(need)).resolves.toEqual(session(role));
    else await expect(requireAdminPage(need)).rejects.toThrow("redirect /admin");
  });

  it("sends a signed-out visitor to the dashboard, whatever the page needs", async () => {
    vi.mocked(getAdminSession).mockResolvedValue(null);
    await expect(requireAdminPage()).rejects.toThrow("redirect /admin");
  });
});
