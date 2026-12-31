import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Highlighted from "@/components/Highlighted";
import { escapeRegex, highlightParts, highlightTerms } from "@/lib/search-highlight";

const marked = (text: string, query: string) => highlightParts(text, query).filter((part) => part.match).map((part) => part.text);

describe("highlightTerms", () => {
  it("takes each word once, lower case, longest first", () => {
    expect(highlightTerms("VPN  vpn Mac")).toEqual(["mac", "vpn"]);
    expect(highlightTerms("Wi-Fi, setup!")).toEqual(["setup", "wi-fi"]);
  });

  it("leaves out words and phrases excluded with '-', and the words search ignores", () => {
    expect(highlightTerms("vpn -mac")).toEqual(["vpn"]);
    expect(highlightTerms('printer -"color laser"')).toEqual(["printer"]);
    expect(highlightTerms("vpn - wifi")).toEqual(["vpn"]);
    expect(highlightTerms("--vpn")).toEqual(["vpn"]);
    expect(highlightTerms("how to reset my password")).toEqual(["password", "reset"]);
    expect(highlightTerms("the -")).toEqual([]);
  });

  it("marks a quoted phrase's words one by one", () => {
    expect(highlightTerms('"reset password"')).toEqual(["password", "reset"]);
    expect(highlightTerms("“reset password”")).toEqual(["password", "reset"]);
  });

  it("keeps the words as typed, and leaves out all of PostgreSQL's English stop words", () => {
    expect(highlightTerms("passwords")).toEqual(["passwords"]);
    expect(highlightTerms("printing")).toEqual(["printing"]);
    expect(highlightTerms("this files")).toEqual(["files"]);
    expect(highlightTerms("which of these should I do")).toEqual([]);
  });
});

describe("highlightParts", () => {
  it("returns the text unchanged when joined back together", () => {
    const text = "Reset your password from off campus (or on campus).";
    expect(highlightParts(text, "pass campus").map((part) => part.text).join("")).toBe(text);
    expect(highlightParts("", "vpn")).toEqual([]);
    expect(highlightParts(text, "")).toEqual([{ text, match: false }]);
  });

  it("marks several words, at the start of words only, whatever their case", () => {
    expect(marked("Print on campus (reprint jobs).", "print campus")).toEqual(["Print", "campus"]);
    expect(marked("Connect your phone online", "on")).toEqual([]);
    expect(marked("Connect to the VPN online", "onl vpn")).toEqual(["VPN", "onl"]);
  });

  it("marks prefixes, as the prefix search matches half-typed words", () => {
    expect(marked("Reset your password", "reset pass")).toEqual(["Reset", "pass"]);
    expect(marked("Two passwords", "passwords")).toEqual(["passwords"]);
    expect(marked("One password", "passwords")).toEqual(["password"]);
  });

  it("marks whole words that are forms of a searched word, as full-text search finds them", () => {
    expect(marked("One password, two passwords", "passwords")).toEqual(["password", "passwords"]);
    expect(marked("Print on campus, printer, printers, printed", "printing")).toEqual(["Print", "printer", "printers", "printed"]);
    expect(marked("Update now. Updated today, updating", "updates")).toEqual(["Update", "Updated", "updating"]);
    expect(marked("Policy and policies", "policies")).toEqual(["Policy", "policies"]);
    expect(marked("Bus and buses", "bus")).toEqual(["Bus", "buses"]);
    expect(marked("Classes and class", "classes")).toEqual(["Classes", "class"]);
    expect(marked("Set the settings, setting up", "setting")).toEqual(["Set", "settings", "setting"]);
    expect(marked("Mapped drive, map a drive", "mapping")).toEqual(["Mapped", "map"]);
  });

  it("never marks half a word for a plural, or a different word that starts the same way", () => {
    // "files" is "file", not "fil": nothing in "filter", "filled" or "Filmmaking".
    expect(marked("Upload a file or change filter settings, filled, Filmmaking, files", "files")).toEqual(["file", "files"]);
    expect(marked("Register a device. Devices", "devices")).toEqual(["device", "Devices"]);
    expect(marked("Your phone, phones, phonetic", "phones")).toEqual(["phone", "phones"]);
    expect(marked("Services and service, servicing", "services")).toEqual(["Services", "service", "servicing"]);
    expect(marked("Policy, police", "policies")).toEqual(["Policy"]);
    expect(marked("Class, classic", "classes")).toEqual(["Class"]);
    expect(marked("Maple and map", "mapping")).toEqual(["map"]);
    // A stop word isn't searched, so nothing is marked for it, and "this" doesn't lose its "s".
    expect(marked("Think about this thing", "this")).toEqual([]);
    expect(marked("Status and statue", "status")).toEqual(["Status"]);
    // Every match is a whole word, or the typed word at the start of one.
    for (const [text, query] of [["filter file filed", "files"], ["Updater updated", "updates"], ["thing think", "this"]]) {
      for (const part of highlightParts(text, query).filter((p) => p.match)) {
        expect(text.split(/\s+/).some((word) => word === part.text || word.toLowerCase().startsWith(query))).toBe(true);
      }
    }
  });

  it("treats regular expression characters in the search as plain text", () => {
    // Punctuation around a word is dropped, as search drops it: "c++" looks for "c", ".net" for "net".
    expect(marked("Use C++ or C# (using .NET)", "c++ .net (using")).toEqual(["C", "C", "using", "NET"]);
    expect(() => highlightParts("anything", "[(*+?")).not.toThrow();
    expect(marked("a.b axb", "a.b")).toEqual(["a.b"]);
  });

  it("matches letters beyond ASCII", () => {
    expect(marked("Café Wi-Fi in the Café", "café wi-fi")).toEqual(["Café", "Wi-Fi", "Café"]);
  });
});

describe("escapeRegex", () => {
  it("escapes every operator, so the text matches only itself", () => {
    const text = String.raw`a.b*c+d?e^f$g{h}i(j)k|l[m]n\o`;
    expect(escapeRegex(text)).toBe(String.raw`a\.b\*c\+d\?e\^f\$g\{h\}i\(j\)k\|l\[m\]n\\o`);
    expect(new RegExp(`^${escapeRegex(text)}$`).test(text)).toBe(true);
    expect(escapeRegex("wi-fi c#")).toBe("wi-fi c#");
  });
});

describe("Highlighted", () => {
  it("renders matches as <mark> elements and never parses the text as HTML", () => {
    const html = renderToStaticMarkup(createElement(Highlighted, {
      text: '<img src=x onerror="alert(1)"> Reset <b>password</b> & more',
      query: "password img",
    }));
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;<mark");
    expect(html).toMatch(/<mark[^>]*>password<\/mark>/);
    expect(html).toContain("&amp; more");
    expect(html.match(/<mark/g)).toHaveLength(2);
  });

  it("marks nothing in a search made only of markup-like or ignored words", () => {
    const html = renderToStaticMarkup(createElement(Highlighted, { text: "Set up the printer", query: "<script> the" }));
    expect(html).toBe("Set up the printer");
  });
});
