import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { JSONContent } from "@tiptap/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prepareArticleBody } from "@/components/ArticleBody";
import ArticleBreadcrumb from "@/components/ArticleBreadcrumb";
import { ArticleText, MobileOutline } from "@/components/ArticlePresentation";
import Footer from "@/components/Footer";
import { NavbarView } from "@/components/Navbar";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import PrintButton from "@/components/PrintButton";
import { BREADCRUMBS_LABEL } from "@/components/PageBreadcrumbs";
import { SearchProvider } from "@/components/SearchDialog";
import SiteAlertBanner from "@/components/SiteAlertBanner";
import { axeViolations } from "./axe";

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@/app/search/actions", () => ({ submitSearch: vi.fn() }));

// jsdom has no Web Animations, which the tab indicator uses when the selected tab changes.
beforeAll(() => {
  if (!Element.prototype.getAnimations) Element.prototype.getAnimations = () => [];
});

afterEach(() => {
  vi.restoreAllMocks();
});

const text = (value: string, marks?: JSONContent["marks"]): JSONContent => ({ type: "text", text: value, marks });
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const link = (value: string, href: string) => text(value, [{ type: "link", attrs: { href } }]);

const article: JSONContent = {
  type: "doc",
  content: [
    {
      type: "articleTabs",
      content: [
        { type: "articleTab", attrs: { label: "Windows" }, content: [paragraph(text("Windows steps."))] },
        { type: "articleTab", attrs: { label: "Mac" }, content: [paragraph(text("Mac steps. "), link("Mac help", "https://www.newhaven.edu/mac"))] },
      ],
    },
    {
      type: "articleAccordion",
      content: [
        { type: "articleAccordionItem", attrs: { title: "Before you start" }, content: [paragraph(text("Charge the laptop."))] },
        { type: "articleAccordionItem", attrs: { title: "If it fails" }, content: [paragraph(text("Restart it."))] },
      ],
    },
    paragraph(
      link("The sign-in page", "https://www.newhaven.edu/sign-in"),
      text(" or "),
      link("www.newhaven.edu", "https://www.newhaven.edu/"),
      text(" or "),
      link("All guides", "/articles"),
    ),
  ],
};

function renderArticle() {
  return render(<main><ArticleText body={prepareArticleBody(article).content} /></main>);
}

const classes = (element: Element | null) => element?.getAttribute("class")?.split(/\s+/) ?? [];

describe("printing tabs", () => {
  it("keeps every panel in the page, with the unselected ones inert and hidden on screen", () => {
    renderArticle();
    // Only the selected panel is a tab panel to assistive technology.
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getByRole("tabpanel").textContent).toContain("Windows steps.");

    const mac = screen.getByText("Mac steps.", { exact: false }).closest(".tabs__panel")!;
    expect(mac).not.toBeNull();
    expect(mac.hasAttribute("inert")).toBe(true);
    expect(mac.getAttribute("data-inert")).toBe("true");
    expect(classes(mac)).toContain("data-[inert]:hidden");
    // Its link is in the page for printing, inside the inert panel.
    expect(screen.getByText("Mac help").closest("[inert]")).toBe(mac);
  });

  it("swaps which panel is hidden when another tab is chosen", async () => {
    const user = userEvent.setup();
    renderArticle();
    await user.click(screen.getByRole("tab", { name: "Mac" }));
    expect(screen.getByRole("tabpanel").textContent).toContain("Mac steps.");
    expect(screen.getByRole("link", { name: "Mac help" }).getAttribute("href")).toBe("https://www.newhaven.edu/mac");
    const windows = screen.getByText("Windows steps.").closest(".tabs__panel")!;
    expect(windows.hasAttribute("inert")).toBe(true);
    expect(windows.getAttribute("data-inert")).toBe("true");
  });

  it("labels each panel for paper only, where the tab list is hidden", () => {
    const { container } = renderArticle();
    expect(classes(container.querySelector(".tabs__list-container"))).toContain("print:hidden");
    const labels = [...container.querySelectorAll(".tabs__panel > p:first-child")];
    expect(labels.map((label) => label.textContent)).toEqual(["Windows", "Mac"]);
    for (const label of labels) expect(classes(label)).toEqual(expect.arrayContaining(["hidden", "print:block"]));
  });
});

describe("printing accordions", () => {
  it("keeps closed sections' content in the page, hidden from screen readers until opened", () => {
    const { container } = renderArticle();
    const panel = screen.getByText("Restart it.").closest(".accordion__panel")!;
    expect(panel).not.toBeNull();
    expect(panel.hasAttribute("hidden")).toBe(true);
    expect(panel.getAttribute("aria-hidden")).toBe("true");
    for (const indicator of container.querySelectorAll("[data-slot=accordion-indicator]")) {
      expect(classes(indicator)).toContain("print:hidden");
    }
  });

  it("sends closed sections' content from the server too, with a plain hidden attribute", () => {
    // What a reader prints before the page's scripts run: the print stylesheet has to open these.
    const html = new DOMParser().parseFromString(
      renderToString(<main><ArticleText body={prepareArticleBody(article).content} /></main>),
      "text/html",
    );
    const panel = [...html.querySelectorAll(".accordion__panel")].find((element) => element.textContent?.includes("Restart it."));
    expect(panel).toBeDefined();
    expect(panel!.getAttribute("hidden")).toBe("");
  });
});

describe("printing links", () => {
  const printsAddress = (name: string) => !screen.getByRole("link", { name }).hasAttribute("data-no-print-address");

  it("marks web links whose text is already their address, so their address isn't printed twice", () => {
    renderArticle();
    expect(printsAddress("The sign-in page")).toBe(true);
    expect(printsAddress("www.newhaven.edu")).toBe(false);
  });

  it("makes a link whose text changes style partway one link, so its address prints once, after its whole text", () => {
    const href = "https://www.newhaven.edu/portal";
    const body: JSONContent = {
      type: "doc",
      content: [paragraph(
        text("Sign in", [{ type: "bold" }, { type: "link", attrs: { href } }]),
        text(" to the portal", [{ type: "link", attrs: { href } }]),
        text(" then "),
        link("another page", "https://www.newhaven.edu/other"),
      )],
    };
    render(<ArticleText body={prepareArticleBody(body).content} />);
    // One link, so its address follows its whole text once.
    const parts = screen.getAllByRole("link").map((anchor) => [anchor.innerHTML, anchor.hasAttribute("data-no-print-address")]);
    expect(parts).toEqual([["<strong>Sign in</strong> to the portal", false], ["another page", false]]);
  });

  it("doesn't print the address of a link whose text is its address, when part of that text is formatted", () => {
    const href = "https://portal.example.com/";
    const body: JSONContent = {
      type: "doc",
      content: [paragraph(text("portal", [{ type: "link", attrs: { href } }, { type: "bold" }]), text(".example.com", [{ type: "link", attrs: { href } }]))],
    };
    render(<ArticleText body={prepareArticleBody(body).content} />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(printsAddress("portal.example.com")).toBe(false);
  });

  it("prints a link's address once when the link runs across a line break", () => {
    const href = "https://portal.example.com/";
    const linked: JSONContent["marks"] = [{ type: "link", attrs: { href } }];
    // As TipTap stores a selection across a Shift+Enter line break that is made a link.
    const body: JSONContent = {
      type: "doc",
      content: [paragraph(text("Open the", linked), { type: "hardBreak", marks: linked }, text("portal", linked))],
    };
    render(<ArticleText body={prepareArticleBody(body).content} />);
    const [only, ...others] = screen.getAllByRole("link");
    expect(others).toEqual([]);
    expect(only.innerHTML).toBe("Open the<br>portal");
    expect(only.getAttribute("href")).toBe(href);
    expect(only.hasAttribute("data-no-print-address")).toBe(false);
  });
});

describe("the Print button", () => {
  it("is a real button that opens the print dialog", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const user = userEvent.setup();
    render(<PrintButton />);
    const button = screen.getByRole("button", { name: "Print this guide" });
    expect(button.getAttribute("type")).toBe("button");
    expect(button.textContent).toBe("Print this guide");
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    await user.click(button);
    expect(print).toHaveBeenCalledTimes(1);
  });

  it("is HeroUI's outline pill, 44 pixels tall on phones and touch screens, and isn't printed", () => {
    render(<PrintButton />);
    expect(classes(screen.getByRole("button"))).toEqual(
      expect.arrayContaining(["button", "button--outline", "touch:h-11", "print:hidden"]),
    );
  });

  it("has no axe violations", async () => {
    const { container } = render(<main><PrintButton /></main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("what a printed page leaves out", () => {
  it("hides the header, footer, service alerts, breadcrumb and outline", () => {
    render(
      <SearchProvider>
        <NavbarView pathname="/articles/vpn" />
        <SiteAlertBanner alerts={[{ id: "1", severity: "info", message: "Planned work tonight.", linkUrl: null, linkText: null }]} />
        <ArticleBreadcrumb trail={[{ slug: "network", title: "Network" }]} title="Connect to the VPN" />
        <MobileOutline headings={[{ id: "a", title: "A", level: 2 }]} />
        <Footer />
      </SearchProvider>,
    );
    expect(classes(screen.getByRole("banner"))).toContain("print:hidden");
    expect(classes(screen.getByRole("contentinfo"))).toContain("print:hidden");
    expect(classes(screen.getByRole("region", { name: "Service alerts" }))).toContain("print:hidden");
    expect(classes(screen.getByRole("navigation", { name: BREADCRUMBS_LABEL }))).toContain("print:hidden");
    expect(classes(screen.getByText("On this page").closest("details"))).toContain("print:hidden");
  });

  it("keeps the Help Desk panel's contacts but not the copy button or its sentence", () => {
    render(<NeedMoreHelp />);
    const panel = screen.getByRole("region", { name: "Contact the Help Desk" });
    const copy = within(panel).getByRole("button", { name: "Copy link to this page" });
    expect(classes(copy.parentElement!.parentElement)).toContain("print:hidden");
    expect(classes(within(panel).getByText(/Copy the link to this page first/))).toContain("print:hidden");
    expect(classes(panel)).not.toContain("print:hidden");
  });
});

describe("the print stylesheet", () => {
  const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
  const print = css.slice(css.indexOf("@media print {"));

  it("shows every tab panel and accordion section", () => {
    expect(print).toMatch(/\.tabs__panel\[data-inert\] \{\s*display: block;/);
    expect(print).toMatch(/\.accordion__panel \{\s*display: block;\s*content-visibility: visible;\s*height: auto;/);
  });

  it("opens closed accordion sections the server hid, in the layer whose !important rule hides them", () => {
    // Tailwind's base layer has [hidden] { display: none !important }, which beats any !important
    // rule outside the layers, so the override has to be in that layer with a heavier selector.
    expect(css).toMatch(
      /@layer base \{\s*@media print \{\s*\[data-article-body\] \.accordion__panel\[hidden\] \{\s*display: block !important;/,
    );
  });

  it("prints web links' addresses, black on white, without breaking steps, tables or callouts", () => {
    expect(print).toContain('article a[href^="http"]:not([data-no-print-address])::after');
    expect(print).toContain('content: " (" attr(href) ")"');
    expect(print).toMatch(/background: transparent !important;\s*color: #000000 !important;/);
    expect(print).toMatch(/:is\(li, tr, table, pre, blockquote, img, \.alert\) \{\s*break-inside: avoid;/);
  });
});
