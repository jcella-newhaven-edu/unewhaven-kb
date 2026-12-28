import { describe, expect, it } from "vitest";
import {
  linkedSynonymTerm,
  normalizeSearchTerm,
  parseSynonymTerms,
  synonymQuery,
  synonymSearchTerms,
} from "@/lib/search-synonyms";

// The groups db/schema.sql and migration 020 add, which were built into the app before.
const seeded = [
  ["mfa", "2fa", "authenticator", "multifactor", "twofactor", "multi factor authentication", "two factor authentication"],
  ["wifi", "wi-fi", "wireless", "wi fi"],
];

describe("normalizeSearchTerm", () => {
  it("normalizes like a search: case, width, dashes, apostrophes, edge punctuation and spaces", () => {
    expect(normalizeSearchTerm("  Wi‑Fi,  ")).toBe("wi-fi");
    expect(normalizeSearchTerm("ＭＦＡ")).toBe("mfa");
    expect(normalizeSearchTerm("Don’t   sync")).toBe("don't sync");
    expect(normalizeSearchTerm("(Office 365)")).toBe("office 365");
    expect(normalizeSearchTerm("-vpn")).toBe("vpn");
  });

  it("turns quotes and control characters into spaces, so a term can't break out of its quotes", () => {
    expect(normalizeSearchTerm('wi"fi')).toBe("wi fi");
    expect(normalizeSearchTerm("“two factor”")).toBe("two factor");
    expect(normalizeSearchTerm("vpn\u0000client\u200b")).toBe("vpn client");
    expect(normalizeSearchTerm("a\uD800")).toBe("a");
  });

  it("returns nothing for punctuation alone", () => {
    expect(normalizeSearchTerm(" -- ")).toBe("");
    expect(normalizeSearchTerm("")).toBe("");
  });
});

describe("parseSynonymTerms", () => {
  it("splits on commas and new lines, normalizes, and keeps each term once", () => {
    expect(parseSynonymTerms("Wi-Fi, wireless\nWIRELESS,, wi fi ")).toEqual({ terms: ["wi-fi", "wireless", "wi fi"] });
  });

  it("needs 2 to 10 different terms of up to 40 characters", () => {
    expect(parseSynonymTerms("vpn")).toEqual({ error: "Enter at least 2 different terms, separated by commas." });
    expect(parseSynonymTerms("vpn, VPN")).toEqual({ error: "Enter at least 2 different terms, separated by commas." });
    expect(parseSynonymTerms(" , ")).toEqual({ error: "Enter at least 2 different terms, separated by commas." });
    const eleven = Array.from({ length: 11 }, (_, index) => `term${index}`).join(", ");
    expect(parseSynonymTerms(eleven)).toEqual({ error: "Use at most 10 terms in a group. Split the rest into another group." });
    expect(parseSynonymTerms(Array.from({ length: 10 }, (_, index) => `term${index}`).join(", "))).toMatchObject({ terms: expect.any(Array) });
    expect(parseSynonymTerms(`vpn, ${"a".repeat(40)}`)).toEqual({ terms: ["vpn", "a".repeat(40)] });
    expect(parseSynonymTerms(`vpn, ${"a".repeat(41)}`)).toEqual({
      error: `Keep each term to 40 characters or fewer. Shorten “${"a".repeat(40)}…”.`,
    });
    expect(parseSynonymTerms("a,".repeat(1001))).toEqual({ error: "Use up to 10 terms of up to 40 characters each." });
  });
});

describe("synonymSearchTerms", () => {
  // The built-in groups were carried over with the same words. Unlike before, "twofactor" is also
  // searched for, not only a trigger, and terms of several words trigger their group (below).
  it("expands the carried-over groups from each of the words that used to trigger them", () => {
    for (const word of ["MFA", "2FA", "authenticator", "multi-factor", "two-factor", "twofactor"]) {
      expect(synonymSearchTerms([word], seeded), word).toEqual(seeded[0]);
    }
    for (const word of ["wifi", "Wi-Fi", "wi‑fi", "WIRELESS", "wireless,"]) {
      expect(synonymSearchTerms([word], seeded), word).toEqual(seeded[1]);
    }
    expect(synonymQuery(synonymSearchTerms(["wifi"], seeded))).toBe('"wifi" OR "wi-fi" OR "wireless" OR "wi fi"');
  });

  it("matches a term of several words only as those words in order", () => {
    expect(synonymSearchTerms(["two", "factor", "authentication"], seeded)).toEqual(seeded[0]);
    expect(synonymSearchTerms(["wi", "fi", "setup"], seeded)).toEqual(seeded[1]);
    expect(synonymSearchTerms(["factor", "two"], seeded)).toEqual([]);
  });

  it("combines every group the words are in, once each, and finds nothing for other words", () => {
    expect(synonymSearchTerms(["mfa", "wifi", "mfa"], seeded)).toEqual([...seeded[0], ...seeded[1]]);
    expect(synonymSearchTerms(["printer"], seeded)).toEqual([]);
    expect(synonymSearchTerms(["--"], seeded)).toEqual([]);
    expect(synonymSearchTerms(["mfa"], [])).toEqual([]);
  });

  it("adds at most 50 terms", () => {
    const groups = Array.from({ length: 8 }, (_, group) => ["shared", ...Array.from({ length: 9 }, (_, term) => `g${group}t${term}`)]);
    expect(synonymSearchTerms(["shared"], groups)).toHaveLength(50);
  });
});

describe("synonymQuery", () => {
  it("quotes each term so phrases stay phrases and words can't act as operators", () => {
    expect(synonymQuery(["or", "multi factor authentication", "x-ray"])).toBe('"or" OR "multi factor authentication" OR "x-ray"');
    expect(synonymQuery([])).toBe("");
  });
});

describe("linkedSynonymTerm", () => {
  it("accepts a term from a link, normalized, and nothing that can't be a term", () => {
    expect(linkedSynonymTerm(" Duo Mobile ")).toBe("duo mobile");
    expect(linkedSynonymTerm(["duo"])).toBeNull();
    expect(linkedSynonymTerm(undefined)).toBeNull();
    expect(linkedSynonymTerm("--")).toBeNull();
    expect(linkedSynonymTerm("a".repeat(41))).toBeNull();
    expect(linkedSynonymTerm("a ".repeat(150))).toBeNull();
  });
});
