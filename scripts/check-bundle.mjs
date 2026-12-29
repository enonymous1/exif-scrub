#!/usr/bin/env node
/**
 * Bundle-size budget guard. Fails CI if the initial JS+CSS payload
 * (gzip) grows past budget. The budget was set from the measured
 * v0.1.0 build plus headroom; raising it should be a deliberate,
 * reviewed change: that is the point of the guard.
 *
 * Usage (single line, PowerShell-safe):
 *   npm run build
 *   npm run check:bundle
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");

// Measured v0.1.0: see README "Bundle" for the numbers this came from.
// React + ExifReader (lean composable build) dominate; app code is small.
const BUDGET_INITIAL_GZIP = 140 * 1024;

if (!existsSync(DIST)) {
  console.error("dist/ missing: run npm run build first.");
  process.exit(1);
}

// Initial payload = assets referenced by index.html. Lazy chunks
// (HEIC/AVIF parsers, loaded same-origin only when such a file is
// dropped) are reported separately, not counted as initial.
const indexHtml = readFileSync(join(DIST, "index.html"), "utf8");
const initialNames = new Set(
  [...indexHtml.matchAll(/assets\/([A-Za-z0-9._-]+\.(?:js|css))/g)].map(
    (match) => match[1],
  ),
);
const assets = readdirSync(join(DIST, "assets")).filter((name) =>
  /\.(js|css)$/.test(name),
);
const gzipOf = (name) =>
  gzipSync(readFileSync(join(DIST, "assets", name))).length;
const initial = assets
  .filter((name) => initialNames.has(name))
  .reduce((sum, name) => sum + gzipOf(name), 0);
const lazy = assets
  .filter((name) => !initialNames.has(name))
  .reduce((sum, name) => sum + gzipOf(name), 0);
const ok = initial <= BUDGET_INITIAL_GZIP;
console.log(
  `${ok ? "OK  " : "FAIL"} initial JS+CSS (gzip): ${initial.toLocaleString()} B / budget ${BUDGET_INITIAL_GZIP.toLocaleString()} B`,
);

const distBytes = walk(DIST).reduce((sum, path) => sum + statSync(path).size, 0);
console.log(`lazy JS+CSS (gzip, not initial): ${lazy.toLocaleString()} B`);
console.log(`dist total: ${distBytes.toLocaleString()} B`);

process.exit(ok ? 0 : 1);

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}
