// Pre-paint theme resolution: stored value is the mode
// (light/dark/auto, default auto); data-theme is the resolved theme.
// A same-origin classic script (not inline) so the built page's CSP
// needs no inline-script hash. Keep in sync with src/lib/theme.ts.
(function () {
  var mode = "auto";
  try {
    var stored = window.localStorage.getItem("exif-scrub-theme-mode");
    if (stored === "light" || stored === "dark" || stored === "auto") mode = stored;
  } catch (e) {
    /* storage unavailable: Auto still applies */
  }
  var dark =
    mode === "dark" ||
    (mode === "auto" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  document.documentElement.style.background = dark ? "#020617" : "#f8fafc";
})();
