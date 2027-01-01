import { describe, expect, it } from "vitest";
import { formValue, hasAnyControlCharacter, hasControlCharacter, isPositiveBigintId, validHttpsUrl } from "@/lib/form-fields";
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

describe("formValue", () => {
  it("reads a text field, and gives \"\" for a missing field or a file", () => {
    const form = new FormData();
    form.set("terms", " vpn, anyconnect ");
    form.set("upload", new File(["x"], "x.txt"));
    expect(formValue(form, "terms")).toBe(" vpn, anyconnect ");
    expect(formValue(form, "upload")).toBe("");
    expect(formValue(form, "missing")).toBe("");
  });
});
