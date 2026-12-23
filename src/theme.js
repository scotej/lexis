/**
 * The color theme, set before the first paint.
 *
 * A classic script in <head> and not a module: a module runs after the page is
 * parsed, and a light page that flashes dark first is worse than no theme at
 * all. It can't be inline either, because the desktop build's CSP forbids that.
 *
 * The choice is a fact about a screen, so it stays on the device like the typing
 * preferences do.
 */
(() => {
  const KEY = "lexis-theme";
  const CHOICES = ["auto", "dark", "light"];
  const system = globalThis.matchMedia?.("(prefers-color-scheme: light)");

  function choice() {
    try {
      const saved = localStorage.getItem(KEY);
      return CHOICES.includes(saved) ? saved : "auto";
    } catch {
      return "auto"; // storage can be blocked; the page still needs a color
    }
  }

  function apply() {
    const picked = choice();
    const theme = picked === "auto" ? (system?.matches ? "light" : "dark") : picked;
    const root = document.documentElement;
    root.dataset.theme = theme;
    // The bar around the page takes the page's color too: the browser's own on a
    // phone, the window's title bar on the desktop.
    const color = getComputedStyle(root).getPropertyValue("--bg-dark").trim();
    if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color);
    globalThis.__TAURI__?.window?.getCurrentWindow?.()
      .setTheme(picked === "auto" ? null : theme)
      .catch(() => {}); // some desktops don't let an app choose
  }

  system?.addEventListener?.("change", apply);
  // The stylesheets are not loaded yet, so --bg-dark has no value the first time.
  addEventListener("DOMContentLoaded", apply);
  apply();

  globalThis.lexisTheme = {
    choices: CHOICES,
    get: choice,
    set(next) {
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* it lasts until the page closes */
      }
      apply();
    },
  };
})();
