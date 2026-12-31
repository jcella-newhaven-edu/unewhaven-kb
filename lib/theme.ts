export const THEME_STORAGE_KEY = "theme";

/**
 * Applies the saved theme, or the system setting when none is saved, to the page. Storage can
 * throw when the browser blocks site data; the system setting still applies then.
 *
 * themeScript inlines this function's source, so it must stay self-contained: it may use only its
 * parameter and browser globals, never an import or a module-level name.
 */
export function applySavedTheme(storageKey: string) {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(storageKey);
  } catch {}
  try {
    const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.classList.toggle("dark", dark);
  } catch {}
}

// Read the preference before paint so the initial page uses the selected theme.
export const themeScript = `(${applySavedTheme.toString()})(${JSON.stringify(THEME_STORAGE_KEY)});`;
