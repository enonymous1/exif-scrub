import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * Privacy architecture, enforced by the browser: the built page may not
 * open any network connection at all (connect-src 'none'), load anything
 * external (default-src 'self'), or run inline script. The theme
 * pre-paint init is a same-origin classic script (public/theme-init.js)
 * so no CSP hash is needed. Injected at build time only, so the Vite
 * dev server's HMR websocket still works locally.
 */
const CSP = [
  "default-src 'self'",
  "connect-src 'none'",
  "img-src 'self' blob: data:",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function cspPlugin(): Plugin {
  return {
    name: "exif-scrub-csp",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        "<!--CSP-->",
        `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

// GitHub Pages project site: https://enonymous1.github.io/exif-scrub/
// The base must match the repository name or built asset URLs 404.
export default defineConfig({
  base: "/exif-scrub/",
  plugins: [react(), cspPlugin()],
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
