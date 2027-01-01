import { describe, expect, it } from "vitest";
import { formField, hasAnyControlCharacter, hasControlCharacter, isPositiveBigintId, validHttpsUrl } from "@/lib/form-fields";
import { isSynonymGroupId } from "@/lib/data/search-synonyms";
import { isGettingStartedGroupId, validGettingStartedUrl } from "@/lib/getting-started";
import { validAlertLink } from "@/lib/site-alerts";

describe("validHttpsUrl", () => {
  it("normalizes https addresses up to the limit and refuses everything else", () => {
    expect(validHttpsUrl("HTTPS://Example.edu", 30)).toBe("https://example.edu/");
    expect(validHttpsUrl("https://example.edu/abc", 23)).toBe("https://example.edu/abc");
    // Normalizing can lengthen an address past the limit.
    expect(validHttpsUrl("https://example.edu", 19)).toBeNull();
    for (const value of ["http://example.edu", "https://", "https://a b.edu", "https://user:pass@example.edu/", "javascript:alert(1)"]) {
      expect(validHttpsUrl(value, 2000), value).toBeNull();
    }
  });

  it("refuses control characters, which the address would otherwise keep percent-encoded", () => {
    for (const value of ["https://example.edu/a\u0000b", "https://example.edu/a\u0007", "https://example.edu/a\u007f", "https://example.edu/a\u0085"]) {
      expect(validHttpsUrl(value, 2000), JSON.stringify(value)).toBeNull();
    }
  });

  it("is the alert link and getting started link check, each with a limit of 2000", () => {
    const long = `https://example.edu/${"a".repeat(1980)}`;
    expect(long).toHaveLength(2000);
    for (const check of [validAlertLink, validGettingStartedUrl]) {
      expect(check(long)).toBe(long);
      expect(check(`${long}a`)).toBeNull();
    }
  });
});

describe("hasControlCharacter", () => {
  it("finds C0, DEL and C1 controls but leaves tab, line feed and carriage return to the field", () => {
    for (const value of ["a\u0000b", "a\u0007b", "a\u000bb", "a\u001bb", "a\u007fb", "a\u0085b", "a\u009fb"]) {
      expect(hasControlCharacter(value), JSON.stringify(value)).toBe(true);
    }
    for (const value of ["plain", "tab\tline\nreturn\r", "é ü — ‘quoted’", "\u00a0"]) {
      expect(hasControlCharacter(value), JSON.stringify(value)).toBe(false);
    }
  });
});

describe("hasAnyControlCharacter", () => {
  it("finds C0, DEL and C1 controls, tab, line feed and carriage return included", () => {
    for (const value of ["a\tb", "a\nb", "a\rb", "a\u0000b", "a\u007fb", "a\u0085b", "a\u009fb"]) {
      expect(hasAnyControlCharacter(value), JSON.stringify(value)).toBe(true);
    }
    for (const value of ["plain", "é ü — ‘quoted’", "\u00a0", "a b"]) {
      expect(hasAnyControlCharacter(value), JSON.stringify(value)).toBe(false);
    }
  });
});

describe("isPositiveBigintId", () => {
  it("takes positive whole numbers of up to 18 digits, as synonym and getting started groups use", () => {
    for (const check of [isPositiveBigintId, isSynonymGroupId, isGettingStartedGroupId]) {
      expect(check("1")).toBe(true);
      expect(check("9".repeat(18))).toBe(true);
      for (const value of ["0", "01", "-1", "1.5", "1e3", "", "9".repeat(19), 3, null]) {
        expect(check(value), String(value)).toBe(false);
      }
    }
  });
});

describe("formField", () => {
  it("reads a text field sent once", () => {
    const form = new FormData();
    form.set("terms", " vpn, anyconnect ");
    form.set("empty", "");
    expect(formField(form, "terms")).toBe(" vpn, anyconnect ");
    expect(formField(form, "empty")).toBe("");
    expect(formField(form, "terms", { optional: true })).toBe(" vpn, anyconnect ");
  });

  it("refuses a field sent more than once, even with the same value, and a file", () => {
    const form = new FormData();
    form.append("id", "1");
    form.append("id", "1");
    form.set("upload", new File(["x"], "x.txt"));
    for (const optional of [false, true]) {
      expect(formField(form, "id", { optional })).toBeNull();
      expect(formField(form, "upload", { optional })).toBeNull();
    }
  });

  it("keeps NUL and other control characters for the field's own check, and holds only well-formed text", () => {
    const form = new FormData();
    form.set("title", "a\0b\u0085");
    form.set("surrogate", "a\ud800");
    expect(formField(form, "title")).toBe("a\0b\u0085");
    expect(formField(form, "surrogate")).toBe("a\ufffd");
  });

  it("reads a missing field as null, or \"\" when it's optional", () => {
    expect(formField(new FormData(), "intro")).toBeNull();
    expect(formField(new FormData(), "intro", { optional: true })).toBe("");
  });
});
