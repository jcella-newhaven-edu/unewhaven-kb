import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startAdminSignIn } from "@/lib/admin/auth";
import { GET } from "@/app/api/admin/auth/login/route";

vi.mock("@/lib/admin/auth", () => ({ startAdminSignIn: vi.fn(async () => new Response(null, { status: 303 })) }));

const login = (headers: Record<string, string>) =>
  GET(new NextRequest("https://kb.newhaven.edu/api/admin/auth/login", { headers }));

afterEach(() => {
  vi.mocked(startAdminSignIn).mockClear();
});

describe("GET /api/admin/auth/login", () => {
  it.each<Record<string, string>>([
    { "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" },
    // Browsers that send no fetch metadata.
    {},
  ])("starts a sign-in from a top-level navigation (%o)", async (headers) => {
    expect((await login(headers)).status).toBe(303);
    expect(startAdminSignIn).toHaveBeenCalledOnce();
  });

  it.each<Record<string, string>>([
    { "sec-fetch-dest": "image", "sec-fetch-mode": "no-cors" },
    { "sec-fetch-dest": "iframe", "sec-fetch-mode": "navigate" },
    { "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" },
    { "sec-fetch-dest": "document", "sec-fetch-mode": "no-cors" },
    { "sec-fetch-mode": "cors" },
    { "sec-fetch-dest": "script" },
  ])("refuses a sign-in started by an image, frame or fetch in a page (%o)", async (headers) => {
    const response = await login(headers);
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(startAdminSignIn).not.toHaveBeenCalled();
  });
});
