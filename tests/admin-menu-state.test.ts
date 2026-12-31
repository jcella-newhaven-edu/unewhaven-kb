import { describe, expect, it } from "vitest";
import { ADMIN_MENU_COOKIE, initialsOf, parseAdminMenuCookie, serializeAdminMenuCookie } from "@/app/admin/admin-menu-state";
import { PREFERENCE_COOKIE_MAX_AGE } from "@/app/admin/preference-cookie";

describe("the admin menu cookie", () => {
  it("is named kb-admin-menu and kept for a year", () => {
    expect(ADMIN_MENU_COOKIE).toBe("kb-admin-menu");
    expect(PREFERENCE_COOKIE_MAX_AGE).toBe(31_536_000);
  });

  it("reads only `collapsed` as the collapsed menu, and anything else as the expanded default", () => {
    expect(parseAdminMenuCookie("collapsed")).toBe(true);
    for (const value of [undefined, null, "", "expanded", "Collapsed", "collapsed ", "true", "1", "v1.collapsed", "collapsed;x"]) {
      expect(parseAdminMenuCookie(value), String(value)).toBe(false);
    }
  });

  it("writes `collapsed` for a year, limited to /admin, Lax, and Secure over HTTPS", () => {
    expect(serializeAdminMenuCookie(true, false)).toBe("kb-admin-menu=collapsed; Path=/admin; Max-Age=31536000; SameSite=Lax");
    expect(serializeAdminMenuCookie(true, true)).toBe("kb-admin-menu=collapsed; Path=/admin; Max-Age=31536000; SameSite=Lax; Secure");
  });

  it("removes the cookie for the expanded default", () => {
    expect(serializeAdminMenuCookie(false, false)).toBe("kb-admin-menu=; Path=/admin; Max-Age=0; SameSite=Lax");
    expect(serializeAdminMenuCookie(false, true)).toBe("kb-admin-menu=; Path=/admin; Max-Age=0; SameSite=Lax; Secure");
  });

  it("round-trips: what it writes reads back as the same choice", () => {
    for (const collapsed of [true, false]) {
      const value = serializeAdminMenuCookie(collapsed, true).split(";")[0].split("=")[1];
      expect(parseAdminMenuCookie(value)).toBe(collapsed);
    }
  });
});

describe("the collapsed menu's initials", () => {
  it("takes the first letters of the first and last names", () => {
    expect(initialsOf("Jordan Rivera")).toBe("JR");
    expect(initialsOf("  maria  de la  cruz ")).toBe("MC");
    expect(initialsOf("Prince")).toBe("P");
    expect(initialsOf("Émile Zola")).toBe("ÉZ");
    expect(initialsOf("Ana (IT) O'Brien")).toBe("AO");
  });

  it("gives nothing for a name without letters, so the badge shows a person icon", () => {
    expect(initialsOf("")).toBe("");
    expect(initialsOf("  ")).toBe("");
    expect(initialsOf("123 456")).toBe("");
  });
});
