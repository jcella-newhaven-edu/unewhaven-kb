import { describe, expect, it } from "vitest";
import { normalizeSearchQuery } from "@/lib/data/search";
import { clientAddress } from "@/lib/client-hash";
import { missLookup, searchMissLabel } from "@/lib/data/search-insights";

describe("normalizeSearchQuery", () => {
  it("collapses whitespace and trims", () => {
    expect(normalizeSearchQuery("  reset   your\tpassword \n")).toBe("reset your password");
    expect(normalizeSearchQuery("wi\u00a0fi\u3000setup")).toBe("wi fi setup");
    expect(normalizeSearchQuery("   ")).toBe("");
    expect(normalizeSearchQuery("")).toBe("");
  });

  it("replaces NUL characters with spaces", () => {
    expect(normalizeSearchQuery("vpn\0setup")).toBe("vpn setup");
    expect(normalizeSearchQuery("\0\0")).toBe("");
  });

  it("keeps at most 100 characters", () => {
    expect(normalizeSearchQuery("a".repeat(150))).toBe("a".repeat(100));
    // A space left at the cut is trimmed.
    expect(normalizeSearchQuery(`${"a".repeat(99)} bcd`)).toBe("a".repeat(99));
    // Whitespace collapses before the cut.
    expect(normalizeSearchQuery(`${"a      ".repeat(30)}`)).toHaveLength(59);
  });

  it("returns well-formed text", () => {
    expect(normalizeSearchQuery("a\uD800b")).toBe("a\uFFFDb");
    const cut = normalizeSearchQuery(`${"a".repeat(99)}😀`);
    expect(cut).toHaveLength(100);
    expect(cut.isWellFormed()).toBe(true);
  });

  it("leaves quotes and search operators alone", () => {
    expect(normalizeSearchQuery(' "reset password" -mac ')).toBe('"reset password" -mac');
  });
});

describe("searchMissLabel", () => {
  it("normalizes case, spacing, dashes and apostrophes", () => {
    expect(searchMissLabel("  Reset   Password ")).toBe("reset password");
    expect(searchMissLabel("ＶＰＮ setup")).toBe("vpn setup");
    expect(searchMissLabel("wi—fi")).toBe("wi-fi");
    expect(searchMissLabel("don’t work")).toBe("don't work");
    expect(searchMissLabel("Café")).toBe("café");
  });

  it("allows a few known product words with digits", () => {
    expect(searchMissLabel("2FA")).toBe("2fa");
    expect(searchMissLabel("Office365 login")).toBe("office365 login");
    expect(searchMissLabel("m365")).toBe("m365");
    expect(searchMissLabel("windows 11")).toBeNull();
    expect(searchMissLabel("room 204")).toBeNull();
  });

  it("drops anything that could be personal data or a secret", () => {
    for (const query of [
      "jsmith@newhaven.edu",
      "https://example.com",
      "call 203-555-1234",
      "student id 00123456",
      "bearer abc",
      "token",
      "API key",
      "api-key rotate",
      "access key",
      "secret santa",
      "abc_def",
    ]) {
      expect(searchMissLabel(query), query).toBeNull();
    }
  });

  it("keeps labels short", () => {
    expect(searchMissLabel("a")).toBeNull();
    expect(searchMissLabel("ab")).toBe("ab");
    expect(searchMissLabel("one two three four five six")).toBe("one two three four five six");
    expect(searchMissLabel("one two three four five six seven")).toBeNull();
    expect(searchMissLabel("a".repeat(20))).toBe("a".repeat(20));
    expect(searchMissLabel("a".repeat(21))).toBeNull();
    // Hyphenated words can be up to 24 characters.
    expect(searchMissLabel("abcdefghij-abcdefghijklm")).toBe("abcdefghij-abcdefghijklm");
    expect(searchMissLabel("abcdefghij-abcdefghijklmn")).toBeNull();
    // Four allowed words, but 67 characters.
    expect(searchMissLabel(`${"abcdefghijklmnopqrst ".repeat(3)}abcd`)).toBeNull();
    expect(searchMissLabel(`${"abcdefghijklmnopqrst ".repeat(3)}a`)).toHaveLength(64);
    expect(searchMissLabel(`${" ".repeat(95)}vpn setup`)).toBeNull();
  });

  it("counts lengths in characters, as the database does, not in UTF-16 units", () => {
    // U+20000 and U+20001 are CJK letters outside the Basic Multilingual Plane: each is two UTF-16
    // units but one character to PostgreSQL's char_length(), which must be at least 2.
    expect(searchMissLabel("\u{20000}")).toBeNull();
    expect(searchMissLabel("-\u{20000}")).toBe("-\u{20000}");
    expect(searchMissLabel("\u{20000}\u{20001}")).toBe("\u{20000}\u{20001}");
    // A hyphenated word of 24 such letters is as long as a word may be, and 25 is too long.
    const letters = (count: number) => "\u{20000}".repeat(count);
    expect(searchMissLabel(`${letters(12)}-${letters(11)}`)).toBe(`${letters(12)}-${letters(11)}`);
    expect(searchMissLabel(`${letters(12)}-${letters(12)}`)).toBeNull();
    // Two words of 20 such letters are a label of 41 characters, though 81 UTF-16 units.
    expect(searchMissLabel(`${letters(20)} ${letters(20)}`)).toBe(`${letters(20)} ${letters(20)}`);
  });

  it("keeps excluded words, so a search of only exclusions is listed", () => {
    expect(searchMissLabel("-VPN")).toBe("-vpn");
    expect(searchMissLabel("the -vpn")).toBe("the -vpn");
    expect(searchMissLabel("VPN -Student")).toBe("vpn -student");
    expect(searchMissLabel("-wi-fi")).toBe("-wi-fi");
    expect(searchMissLabel("-m365")).toBe("-m365");
    // A dash alone, a doubled dash or a dash after the word is no word.
    expect(searchMissLabel("- vpn")).toBeNull();
    expect(searchMissLabel("--vpn")).toBeNull();
    expect(searchMissLabel("vpn-")).toBeNull();
    // Only an ASCII "-" excludes a word from the search, so another dash in front of a word is dropped.
    expect(searchMissLabel("–vpn")).toBe("vpn");
    expect(searchMissLabel("the —vpn")).toBe("the vpn");
    expect(searchMissLabel("－vpn")).toBe("vpn");
    expect(searchMissLabel("vpn –student")).toBe("vpn student");
    expect(searchMissLabel("—bearer abc")).toBeNull();
    // An excluded word is checked like any other.
    expect(searchMissLabel("-room 204")).toBeNull();
    expect(searchMissLabel("-bearer abc")).toBeNull();
    expect(searchMissLabel("-secret santa")).toBeNull();
    expect(searchMissLabel("-api-key rotate")).toBeNull();
  });

  it("rejects text that is not well-formed", () => {
    expect(searchMissLabel("vpn\uD800")).toBeNull();
  });
});

describe("missLookup", () => {
  it("leaves out excluded words, and gives nothing for a search of only exclusions", () => {
    expect(missLookup("reset password")).toBe("reset password");
    expect(missLookup("vpn -student")).toBe("vpn");
    expect(missLookup("wi-fi -guest")).toBe("wi-fi");
    expect(missLookup("-vpn")).toBeNull();
    expect(missLookup("-vpn -wifi")).toBeNull();
    expect(missLookup("the -vpn")).toBeNull();
  });
});

describe("clientAddress", () => {
  it("uses the last forwarded address", () => {
    expect(clientAddress("203.0.113.5")).toBe("203.0.113.5");
    expect(clientAddress("198.51.100.1, 10.0.0.2,  203.0.113.5 ")).toBe("203.0.113.5");
    expect(clientAddress(null)).toBe("");
  });

  it("unwraps IPv4-mapped IPv6 addresses", () => {
    expect(clientAddress("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(clientAddress("::FFFF:203.0.113.5")).toBe("203.0.113.5");
  });

  it("groups IPv6 addresses by /64 prefix", () => {
    expect(clientAddress("2001:db8:abcd:12:1:2:3:4")).toBe("2001:db8:abcd:12::/64");
    expect(clientAddress("2001:0DB8:abcd:0012:ffff::1")).toBe("2001:db8:abcd:12::/64");
    expect(clientAddress("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(clientAddress("2001:db8:0:12::")).toBe("2001:db8:0:12::/64");
    expect(clientAddress("::1")).toBe("0:0:0:0::/64");
  });

  it("passes other values through unchanged", () => {
    expect(clientAddress("unknown")).toBe("unknown");
    expect(clientAddress("fe80::1%eth0")).toBe("fe80::1%eth0");
  });
});
