// Running admin server actions with the session and Next.js redirects stubbed. Each test file still
// declares its own vi.mock("@/lib/admin/auth") and vi.mock("next/navigation"), since vi.mock is
// hoisted per file; these helpers use whichever stubs that file made.
import { expect, vi } from "vitest";
import * as auth from "@/lib/admin/auth";
import type { AdminSession } from "@/lib/admin/auth";
import type { AdminRole } from "@/lib/admin/roles";
import { redirect } from "next/navigation";
import { createEditor } from "./fixtures";

/** Makes the file's stubbed readAdminSession and getAdminSession, whichever it stubs, return `session`. */
export function signIn(session: AdminSession) {
  for (const name of ["readAdminSession", "getAdminSession"] as const) {
    // Reading an export the file's vi.mock factory left out throws, so check it is there first.
    if (name in auth && vi.isMockFunction(auth[name])) vi.mocked(auth[name]).mockResolvedValue(session);
  }
  return session;
}

/**
 * Creates an account with `role` and signs it in. The account has an organization of its own unless
 * `tenant` puts it in one with the file's other accounts.
 */
export async function signInAs<Role extends AdminRole = "editor">(
  role: Role = "editor" as Role,
  { name = `Test ${role}`, tenant }: { name?: string; tenant?: string } = {},
) {
  const id = await createEditor(name, role, tenant);
  const session: AdminSession & { role: Role } = { id, displayName: name, email: null, role };
  signIn(session);
  return session;
}

/** Runs a server action, which ends by redirecting on success; for a redirect stub that throws. */
export async function redirected(result: Promise<unknown>) {
  await expect(result).rejects.toThrow(/^redirect /);
}

/**
 * Runs an action that ends with a redirect on success, returning where it went or the failure
 * state; for a redirect stub that throws `redirect <location>`.
 */
export async function runCaught(result: Promise<unknown>) {
  try {
    return await result;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("redirect ")) return { redirectedTo: error.message.slice(9) };
    throw error;
  }
}

/**
 * Runs an action whose success ends by redirecting with a notice, returning where it went or the
 * failure state; for a redirect stub that records the call and returns.
 */
export async function runRecorded(result: Promise<unknown>) {
  const state = await result;
  return state ?? { redirectedTo: vi.mocked(redirect).mock.lastCall?.[0] };
}
