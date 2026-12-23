import { describe, expect, it } from "vitest";
import { slugFromTitle } from "@/lib/admin/slug";

describe("slugFromTitle", () => {
  it("joins lowercase words with hyphens", () => {
    expect(slugFromTitle("Reset your password")).toBe("reset-your-password");
    expect(slugFromTitle("  Wi-Fi & VPN: Setup!  ")).toBe("wi-fi-vpn-setup");
    expect(slugFromTitle("--Already--hyphenated--")).toBe("already-hyphenated");
  });

  it("removes accents and compatibility forms", () => {
    expect(slugFromTitle("Café Résumé")).toBe("cafe-resume");
    expect(slugFromTitle("İstanbul")).toBe("istanbul");
    expect(slugFromTitle("Ｏｆｆｉｃｅ３６５")).toBe("office365");
    expect(slugFromTitle("ﬁle")).toBe("file");
  });

  it("returns an empty slug when nothing is left", () => {
    expect(slugFromTitle("")).toBe("");
    expect(slugFromTitle("!!!")).toBe("");
    expect(slugFromTitle("日本語")).toBe("");
  });

  it("keeps slugs to 96 characters without a trailing hyphen", () => {
    expect(slugFromTitle("a".repeat(200))).toBe("a".repeat(96));
    // Cutting at 96 leaves "aaa…-", so the hyphen is dropped.
    expect(slugFromTitle(`${"a".repeat(95)} b`)).toBe("a".repeat(95));
  });

  it("makes slugs that the new-article rule accepts", () => {
    for (const title of ["Reset your password", "Wi-Fi & VPN", "Café", "a".repeat(200), "x - y"]) {
      expect(slugFromTitle(title)).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });
});
