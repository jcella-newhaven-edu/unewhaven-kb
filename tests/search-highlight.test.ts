import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Highlighted from "@/components/Highlighted";
import { highlightParts, highlightTerms } from "@/lib/search-highlight";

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

  it("also marks the plain word for a plural or -ing word, as full-text search finds it", () => {
    expect(highlightTerms("passwords")).toEqual(["passwords", "password"]);
    expect(highlightTerms("printing")).toEqual(["printing", "print"]);
    expect(highlightTerms("bus")).toEqual(["bus"]);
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
