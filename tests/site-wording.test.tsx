import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AccessibilityPage, { metadata as accessibilityMetadata } from "@/app/accessibility/page";
import GlobalError from "@/app/global-error";
import { metadata } from "@/app/layout";
import { SITE_NAME } from "@/lib/site-links";

// Next.js compiles next/font calls at build time; outside it the loader isn't a function.
vi.mock("next/font/local", () => ({ default: () => ({ variable: "font-geist" }) }));

/** Every source file under the given folders, as [path, text]. */
function sources(...dirs: string[]): [string, string][] {
  const files: [string, string][] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name)) files.push([path, readFileSync(path, "utf8")]);
    }
  };
  for (const dir of dirs) walk(join(process.cwd(), dir));
  return files;
}

describe("the site's name", () => {
  it("is the header's, University of New Haven Knowledge Base, in full where no header is beside it", () => {
    expect(SITE_NAME).toBe("University of New Haven Knowledge Base");
    // Browser tabs, bookmarks and search results.
    expect(metadata.title).toEqual({ default: SITE_NAME, template: `%s | ${SITE_NAME}` });
    // The page shown when the whole site fails has no header.
    const page = renderToStaticMarkup(<GlobalError error={new Error("Root layout failed")} retry={() => {}} />);
    expect(page).toContain("The University of New Haven Knowledge Base couldn’t be loaded right now.");
    expect(page).toContain("<title>Something went wrong | University of New Haven Knowledge Base</title>");
  });

  it("is never written another way", () => {
    for (const [file, text] of sources("app", "components", "lib")) {
      expect(text, file).not.toContain("IT Knowledge Base");
    }
  });
});

describe("the accessibility statement's wording", () => {
  it("names the site in full and calls its content guides", () => {
    expect(accessibilityMetadata.description).toBe("How the University of New Haven Knowledge Base supports accessibility and how to report a barrier.");
    render(<AccessibilityPage />);
    const main = screen.getByRole("main");
    expect(main.textContent).toContain("We want everyone to be able to use the University of New Haven Knowledge Base, including");
    expect(main.textContent).not.toMatch(/\barticles?\b/i);
  });
});

describe("a University account", () => {
  it("is capitalised wherever it's named", () => {
    for (const [file, text] of sources("app", "components", "lib")) {
      expect(text, file).not.toMatch(/university account/);
    }
    expect(readFileSync(join(process.cwd(), "app/admin/shell.tsx"), "utf8")).toContain("Sign in with your University account to manage articles and topics.");
  });
});
