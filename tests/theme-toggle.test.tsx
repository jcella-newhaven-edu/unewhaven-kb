import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import GlobalError from "@/app/global-error";
import ThemeToggle from "@/components/ThemeToggle";
import { applySavedTheme, THEME_STORAGE_KEY, themeScript } from "@/lib/theme";

// next/font only works in a Next.js build.
vi.mock("@/app/site-font", () => ({ siteFont: { variable: "site-font-variable" } }));

const root = document.documentElement;

function prefersDark(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-color-scheme: dark)" && matches }));
}

function runThemeScript() {
  // The layout inlines this script in <head>; run it the same way, as plain script text.
  new Function(themeScript)();
}

describe("themeScript", () => {
  it("applies a saved dark theme", () => {
    prefersDark(false);
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    runThemeScript();
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("applies a saved light theme over a dark system setting", () => {
    prefersDark(true);
    root.classList.add("dark");
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    runThemeScript();
    expect(root.classList.contains("dark")).toBe(false);
  });

  it.each([true, false])("follows the system setting (dark: %s) when nothing is saved", (dark) => {
    prefersDark(dark);
    runThemeScript();
    expect(root.classList.contains("dark")).toBe(dark);
  });

  it("doesn't throw when storage can't be read", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    expect(runThemeScript).not.toThrow();
  });

  it.each([true, false])("follows the system setting (dark: %s) when storage can't be read", (dark) => {
    prefersDark(dark);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    runThemeScript();
    expect(root.classList.contains("dark")).toBe(dark);
  });
});

describe("applySavedTheme", () => {
  it("is the code the inline script runs, with the storage key", () => {
    expect(themeScript).toBe(`(${applySavedTheme.toString()})("${THEME_STORAGE_KEY}");`);
  });

  it("applies a saved theme over the system setting", () => {
    prefersDark(true);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    root.classList.add("dark");
    applySavedTheme(THEME_STORAGE_KEY);
    expect(root.classList.contains("dark")).toBe(false);
  });
});

describe("GlobalError", () => {
  it.each([true, false])("reapplies the system setting (dark: %s) when storage can't be read", (dark) => {
    prefersDark(dark);
    root.classList.toggle("dark", !dark);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<GlobalError error={new Error("Root layout failed")} retry={() => {}} />);
    expect(root.classList.contains("dark")).toBe(dark);
  });
});

describe("ThemeToggle", () => {
  it("reflects the theme already on the page", () => {
    root.classList.add("dark");
    render(<ThemeToggle />);
    expect(screen.getByRole("switch", { name: "Dark mode" }).getAttribute("aria-checked")).toBe("true");
  });

  it("switches the theme and saves the choice", async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);
    const toggle = screen.getByRole("switch", { name: "Dark mode" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    await user.click(toggle);
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.hasAttribute("data-theme-transition")).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(toggle.getAttribute("aria-checked")).toBe("true");

    await user.click(toggle);
    expect(root.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("follows theme changes made elsewhere on the page", async () => {
    render(<ThemeToggle />);
    const toggle = screen.getByRole("switch", { name: "Dark mode" });

    // Mutation observers report after the current task; let React render the change.
    await act(async () => { root.classList.add("dark"); });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await act(async () => { root.classList.remove("dark"); });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("still switches when storage is unavailable", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    // The class changes before the save, so the assertions below would pass even if the
    // handler threw. React reports a throwing event handler as a window "error" event.
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };
    window.addEventListener("error", onError);
    const user = userEvent.setup();
    render(<ThemeToggle />);

    try {
      await user.click(screen.getByRole("switch", { name: "Dark mode" }));
    } finally {
      window.removeEventListener("error", onError);
    }
    expect(setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, "dark");
    expect(errors).toEqual([]);
    expect(root.classList.contains("dark")).toBe(true);
    expect(screen.getByRole("switch", { name: "Dark mode" }).getAttribute("aria-checked")).toBe("true");
  });
});
