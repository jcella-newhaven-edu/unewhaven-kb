export const THEME_STORAGE_KEY = "theme";

// Read the preference before paint so the initial page uses the selected theme.
// Storage can throw when the browser blocks site data; the system setting still applies then.
export const themeScript = `(() => {
  let saved = null;
  try {
    saved = localStorage.getItem("${THEME_STORAGE_KEY}");
  } catch {}
  try {
    const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.classList.toggle("dark", dark);
  } catch {}
})();`;
