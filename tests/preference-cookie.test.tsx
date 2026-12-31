import { afterEach, describe, expect, it } from "vitest";
import { PREFERENCE_COOKIE_MAX_AGE, preferenceCookie, readPreferenceCookie } from "@/app/admin/preference-cookie";
import { serializeAdminMenuCookie } from "@/app/admin/admin-menu-state";

// The admin menu's and the column views' cookies, written and read with the same helpers.

const clear = () => {
  for (const part of document.cookie.split(";")) {
    const [key] = part.trim().split("=");
    if (key) document.cookie = `${key}=; Max-Age=0`;
  }
};

afterEach(clear);

describe("the admin preference cookies", () => {
  it("are kept for a year, limited to /admin, Lax, and Secure over HTTPS", () => {
    expect(PREFERENCE_COOKIE_MAX_AGE).toBe(31_536_000);
    expect(preferenceCookie("kb-admin-articles-view", "v1.h-views", false))
      .toBe("kb-admin-articles-view=v1.h-views; Path=/admin; Max-Age=31536000; SameSite=Lax");
    expect(preferenceCookie("kb-admin-articles-view", "v1.h-views", true))
      .toBe("kb-admin-articles-view=v1.h-views; Path=/admin; Max-Age=31536000; SameSite=Lax; Secure");
  });

  it("are removed for the default, written as an empty value", () => {
    expect(preferenceCookie("kb-admin-trash-view", "", true)).toBe("kb-admin-trash-view=; Path=/admin; Max-Age=0; SameSite=Lax; Secure");
    // The admin menu's cookie is one of them.
    expect(serializeAdminMenuCookie(false, true)).toBe(preferenceCookie("kb-admin-menu", "", true));
    expect(serializeAdminMenuCookie(true, false)).toBe(preferenceCookie("kb-admin-menu", "collapsed", false));
  });

  it("read back the value by its exact name, decoded, or null when there's none", () => {
    document.cookie = "kb-admin-menu=collapsed";
    document.cookie = "kb-admin-articles-view=v1.w-status%3A200";
    document.cookie = "kb-admin-articles-viewer=other";
    expect(readPreferenceCookie("kb-admin-menu")).toBe("collapsed");
    expect(readPreferenceCookie("kb-admin-articles-view")).toBe("v1.w-status:200");
    expect(readPreferenceCookie("kb-admin-trash-view")).toBeNull();
    // A value that can't be decoded reads as empty, the default.
    document.cookie = "kb-admin-trash-view=%E0%A4%A";
    expect(readPreferenceCookie("kb-admin-trash-view")).toBe("");
  });
});
