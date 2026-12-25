import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { keepHyphenatedWords, withLastWord } from "@/components/text-wrap";

function html(node: ReactNode) {
  return render(<p>{node}</p>).container.firstElementChild!;
}

describe("keepHyphenatedWords", () => {
  it("keeps each hyphenated word on one line without changing the text", () => {
    const p = html(keepHyphenatedWords("Connect to campus Wi-Fi"));
    expect(p.textContent).toBe("Connect to campus Wi-Fi");
    expect([...p.querySelectorAll("span.whitespace-nowrap")].map((span) => span.textContent)).toEqual(["Wi-Fi"]);
  });

  it("handles several hyphenated words, punctuation beside them and other dashes", () => {
    const p = html(keepHyphenatedWords("Wi-Fi & Network: sign-in help – multi‐factor"));
    expect(p.textContent).toBe("Wi-Fi & Network: sign-in help – multi‐factor");
    expect([...p.querySelectorAll("span")].map((span) => span.textContent)).toEqual(["Wi-Fi", "sign-in", "–", "multi‐factor"]);
  });

  it("returns text without hyphens as it is", () => {
    expect(keepHyphenatedWords("Print on campus")).toBe("Print on campus");
  });
});

describe("withLastWord", () => {
  it("keeps the last word with what follows it", () => {
    const p = html(withLastWord("Locked accounts and sign-in problems", <svg data-testid="chevron" />));
    expect(p.textContent).toBe("Locked accounts and sign-in problems");
    const nowrap = p.querySelector("span.whitespace-nowrap")!;
    expect(nowrap.textContent).toBe("problems");
    expect(nowrap.lastElementChild?.tagName).toBe("svg");
  });

  it("keeps a one-word label whole", () => {
    const p = html(withLastWord("Printing ", <svg />));
    expect(p.textContent).toBe("Printing");
    expect(p.querySelector("span.whitespace-nowrap")?.textContent).toBe("Printing");
  });
});
