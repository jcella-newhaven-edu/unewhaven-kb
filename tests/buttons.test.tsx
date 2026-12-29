import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { errorPageStyles } from "@/app/error-styles";
import { AdminCreateLink } from "@/app/admin/shell";
import { buttonStyles, linkButton } from "@/components/button-styles";

const classes = (value: string) => value.split(/\s+/);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

/** Each JSX opening tag <name ...> in source, braces and all, up to its closing ">". */
function openingTags(source: string, name: string) {
  const tags: string[] = [];
  for (let start = source.indexOf(`<${name}`); start !== -1; start = source.indexOf(`<${name}`, start + 1)) {
    if (!/[\s>/]/.test(source[start + name.length + 1] ?? "")) continue;
    let depth = 0;
    let end = start;
    for (; end < source.length; end++) {
      if (source[end] === "{") depth++;
      else if (source[end] === "}") depth--;
      else if (source[end] === ">" && depth === 0) break;
    }
    tags.push(source.slice(start, end + 1));
  }
  return tags;
}

describe("one button shape", () => {
  it("puts HeroUI's pill button classes on links that look like buttons", () => {
    expect(classes(linkButton())).toEqual(expect.arrayContaining(["button", "button--primary", "button--md", "touch:h-11"]));
    expect(classes(linkButton({ variant: "outline", size: "lg" }))).toEqual(
      expect.arrayContaining(["button", "button--outline", "button--lg", ...classes(buttonStyles.outline)]),
    );
    expect(classes(errorPageStyles.primary)).toEqual(expect.arrayContaining(["button", "button--primary"]));
    expect(classes(errorPageStyles.secondary)).toEqual(expect.arrayContaining(["button", "button--outline"]));
  });

  it("has no hand-made rounded-rectangle buttons left", () => {
    for (const file of [...sourceFiles("app"), ...sourceFiles("components")]) {
      // The home page's search box is a field, not a button, and keeps its own corners.
      if (file === join("app", "page.tsx")) continue;
      expect(readFileSync(file, "utf8"), file).not.toMatch(/rounded-\[0\.625rem\]/);
    }
  });

  it("gives no button corners of its own: every <button> and HeroUI <Button> is a pill or a circle", () => {
    // Buttons that aren't button-shaped on purpose: a text link that runs a script (the search
    // dialog's "Search all audiences" and "See all results"), and the admin menu's Menu toggle on
    // narrow screens, a full-width row like the menu's own links.
    const allowed = (tag: string) => /\btext-link\b/.test(tag) && /\bunderline\b/.test(tag);
    const menuToggle = join("app", "admin", "admin-menu.tsx");
    const found: string[] = [];
    for (const file of [...sourceFiles("app"), ...sourceFiles("components")].filter((name) => name.endsWith(".tsx"))) {
      const source = readFileSync(file, "utf8");
      for (const tag of [...openingTags(source, "button"), ...openingTags(source, "Button")]) {
        const corners = tag.match(/\brounded-(?!full\b)[\w[\].-]+/g);
        if (!corners || allowed(tag) || (file === menuToggle && tag.includes("aria-controls={panelId}"))) continue;
        found.push(`${file}: ${corners.join(" ")}`);
      }
    }
    expect(found).toEqual([]);
    // The shared button styles are pills too.
    expect(classes(linkButton())).not.toEqual(expect.arrayContaining([expect.stringMatching(/^rounded-(?!full)/)]));
  });

  it("builds every admin list's New link from one component", () => {
    render(<AdminCreateLink href="/admin/alerts/new" label="New alert" />);
    const link = screen.getByRole("link", { name: "New alert" });
    expect(link.getAttribute("href")).toBe("/admin/alerts/new");
    expect(classes(link.className)).toEqual(expect.arrayContaining(["button", "button--primary"]));
    for (const page of ["page.tsx", "topics/page.tsx", "alerts/page.tsx", "search-synonyms/page.tsx", "getting-started/page.tsx"]) {
      const source = readFileSync(join("app", "admin", page), "utf8");
      expect(source, page).toMatch(/<AdminCreateLink href="\/admin\/[a-z-]+\/new" label="New [a-z ]+" \/>/);
      expect(source, page).not.toContain("adminStyles.primaryLink");
    }
  });
});
