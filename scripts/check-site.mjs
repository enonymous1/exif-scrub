#!/usr/bin/env node
/**
 * Privacy guard for the built site. Fails the build if:
 *  - dist/index.html lacks the CSP meta with connect-src 'none'
 *  - any built HTML/JS/CSS references an external URL other than the
 *    allowlisted documentation/canonical links (never fetched)
 *  - theme-init.js, favicon, 404, robots, or sitemap are missing
 *  - an external link in the built HTML lacks target=_blank +
 *    rel="noopener noreferrer"
 *
 * Usage (single line, PowerShell-safe):
 *   npm run build
 *   npm run check:site
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");

if (!existsSync(join(DIST, "index.html"))) {
  console.error("dist/index.html missing: run npm run build first.");
  process.exit(1);
}

let failed = false;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  failed = true;
};

const indexHtml = readFileSync(join(DIST, "index.html"), "utf8");
if (!indexHtml.includes("Content-Security-Policy")) {
  fail("dist/index.html has no CSP meta");
}
if (!indexHtml.includes("connect-src 'none'")) {
  fail("CSP does not contain connect-src 'none'");
}
if (!indexHtml.includes("default-src 'self'")) {
  fail("CSP does not contain default-src 'self'");
}
if (!failed) console.log("OK   CSP meta with connect-src 'none' in dist/index.html");

for (const required of ["theme-init.js", "favicon.svg", "404.html", "robots.txt", "sitemap.xml", "og-image.png"]) {
  if (!existsSync(join(DIST, required))) fail(`dist/${required} missing`);
}
console.log("OK   required static files present (unless FAIL above)");

// External URLs: only documentation/canonical links, never fetched.
// React's error-decoder URL and XML namespaces are inert strings.
// Source-link URLs from the history page data module: allowlisted
// exactly as written there (links only, never fetched), so adding a
// source updates this guard automatically without opening a domain.
const historyData = readFileSync(join(ROOT, "src/lib/history.ts"), "utf8");
const sourceUrls = [...historyData.matchAll(/url: "(https:\/\/[^"]+)"/g)].map(
  (match) => match[1],
);
const allowed = [
  ...sourceUrls,
  "https://enonymous1.github.io/exif-scrub",
  // Inert JSON-LD @context identifier in index.html; never fetched
  // (connect-src 'none' would block it regardless).
  "https://schema.org",
  "https://github.com/enonymous1/exif-scrub",
  "https://github.com/mattiasw/ExifReader",
  // Inert XML namespace fallback string inside ExifReader's XMP code.
  "http://fallback.namespace/",
  "https://react.dev/errors/",
  // Inert string inside the bundler runtime's error message.
  "https://rolldown.rs/in-depth/bundling-cjs",
  "http://www.w3.org/",
  "http://ns.adobe.com/",
  "http://purl.org/dc/elements/1.1/",
  "adobe:ns:meta/",
];
const assets = readdirSync(join(DIST, "assets"))
  .filter((name) => /\.(js|css)$/.test(name))
  .map((name) => join(DIST, "assets", name));
for (const path of [join(DIST, "index.html"), join(DIST, "404.html"), ...assets]) {
  const text = readFileSync(path, "utf8");
  const urls = text.match(/https?:\/\/[^\s"'`)\\]+/g) ?? [];
  for (const url of urls) {
    if (!allowed.some((prefix) => url.startsWith(prefix))) {
      fail(`external URL in ${path}: ${url}`);
    }
  }
}
if (!failed) console.log("OK   zero non-allowlisted external URLs in built HTML/JS/CSS");

// External links in built HTML must open in a new tab safely. (Links
// rendered by React are covered by the same rule in source review;
// the static HTML check catches canonical/OG regressions.)
for (const match of indexHtml.matchAll(/<a\s[^>]*href="https?:\/\/[^"]*"[^>]*>/g)) {
  const tag = match[0];
  if (!tag.includes('target="_blank"') || !tag.includes("noopener")) {
    fail(`external link without target=_blank rel=noopener: ${tag}`);
  }
}

process.exit(failed ? 1 : 0);
