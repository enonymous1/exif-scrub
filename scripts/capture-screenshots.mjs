#!/usr/bin/env node
/**
 * Screenshot + accessibility + privacy verification.
 *
 * Serves the production build (dist/) locally under /exif-scrub/ on
 * the next available port, drives headless Chromium via
 * playwright-core device descriptors (Desktop Chrome, Pixel 7, real
 * DPR/touch/mobile-UA, not a bare width resize), loads the fictional
 * sample photo, and writes:
 *   screenshots/desktop-{dark,light}.png      (tool, sample loaded)
 *   screenshots/mobile-{dark,light}.png       (tool, sample loaded)
 *   screenshots/history-{desktop,mobile}-{dark,light}.png (anatomy)
 *   screenshots/timeline-{desktop,mobile}-{dark,light}.png
 *   screenshots/layers-{desktop,mobile}-{dark,light}.png (strata)
 *   screenshots/failures-{desktop,mobile}-{dark,light}.png (cards)
 *   screenshots/good-uses-{desktop,mobile}-{dark,light}.png (cards)
 *   screenshots/privacy-{desktop,mobile}-{dark,light}.png (cards)
 *   screenshots/batch-{desktop,mobile}-{dark,light}.png (queue)
 *   screenshots/basics-{desktop,mobile}-{dark,light}.png (front door)
 *   screenshots/formats-{desktop,mobile}-{dark,light}.png (cards)
 *   screenshots/manifest.json  device/viewport/DPR/touch/UA per shot,
 *                              axe results, external-request log
 *
 * Fails on any axe violation and on any network request that leaves
 * localhost (the connect-src 'none' claim, proven in a real browser).
 *
 * Prerequisite: npm run build
 * Usage (single line, PowerShell-safe):
 *   npm run screenshots
 */
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const SHOTS = join(ROOT, "screenshots");
const PREFERRED_PORT = 8779;

if (!existsSync(join(DIST, "index.html"))) {
  console.error("dist/index.html missing: run npm run build first.");
  process.exit(1);
}
mkdirSync(SHOTS, { recursive: true });

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain",
  ".xml": "application/xml",
};

function serveDist() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      let path = decodeURIComponent(url.pathname);
      if (!path.startsWith("/exif-scrub/") && path !== "/exif-scrub") {
        res.writeHead(404).end("not found");
        return;
      }
      path = path.replace(/^\/exif-scrub\/?/, "") || "index.html";
      const file = join(DIST, path);
      if (!file.startsWith(DIST) || !existsSync(file)) {
        res.writeHead(404).end("not found");
        return;
      }
      res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
      res.end(readFileSync(file));
    });
    const tryPort = (port) => {
      server.once("error", () => tryPort(port + 1));
      server.listen(port, "127.0.0.1", () => resolve({ server, port }));
    };
    tryPort(PREFERRED_PORT);
  });
}

function findChromium() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const cache = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(cache)) {
    for (const entry of readdirSync(cache).sort().reverse()) {
      const candidates = [
        join(cache, entry, "chrome-linux64", "chrome"),
        join(cache, entry, "chrome-linux", "chrome"),
        join(cache, entry, "chrome-headless-shell-linux64", "chrome-headless-shell"),
        join(cache, entry, "chrome-win", "chrome.exe"),
      ];
      for (const candidate of candidates) {
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  for (const name of ["google-chrome", "chromium", "chromium-browser", "chrome"]) {
    try {
      const found = execSync(
        process.platform === "win32" ? `where ${name}` : `command -v ${name}`,
        { encoding: "utf8" },
      ).trim().split("\n")[0];
      if (found) return found;
    } catch {
      // keep looking
    }
  }
  return null;
}

async function runAxe(page, label, results) {
  const axeSource = readFileSync(join(ROOT, "node_modules/axe-core/axe.min.js"), "utf8");
  await page.evaluate(axeSource);
  const report = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return result.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.length,
      targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
    }));
  });
  results.push({ label, violations: report });
  console.log(`axe ${label}: ${report.length} violations`);
  return report.length;
}

async function main() {
  const executablePath = findChromium();
  if (!executablePath) {
    console.error("No Chromium found. Set CHROME_PATH to a Chrome/Chromium binary.");
    process.exit(1);
  }
  const { server, port } = await serveDist();
  const base = `http://127.0.0.1:${port}/exif-scrub/`;
  console.log(`Serving dist at ${base} (browser: ${executablePath})`);
  const browser = await chromium.launch({
    executablePath,
    args: ["--no-proxy-server"],
    // Playwright hides scrollbars by default; the app shell's content
    // scrollbar is part of what these shots must show.
    ignoreDefaultArgs: ["--hide-scrollbars"],
  });
  const manifest = {
    generated: new Date().toISOString(),
    commit: gitCommit(),
    shots: [],
    axe: [],
    externalRequests: [],
    checks: {},
  };
  let failures = 0;

  const specs = [
    { name: "desktop-dark", device: "Desktop Chrome", scheme: "dark", viewport: { width: 1440, height: 1080 }, view: "tool" },
    { name: "desktop-light", device: "Desktop Chrome", scheme: "light", viewport: { width: 1440, height: 1080 }, view: "tool" },
    { name: "mobile-dark", device: "Pixel 7", scheme: "dark", view: "tool" },
    { name: "mobile-light", device: "Pixel 7", scheme: "light", view: "tool" },
    { name: "history-desktop-dark", device: "Desktop Chrome", scheme: "dark", viewport: { width: 1440, height: 1080 }, view: "history" },
    { name: "history-desktop-light", device: "Desktop Chrome", scheme: "light", viewport: { width: 1440, height: 1080 }, view: "history" },
    { name: "history-mobile-dark", device: "Pixel 7", scheme: "dark", view: "history" },
    { name: "history-mobile-light", device: "Pixel 7", scheme: "light", view: "history" },
    { name: "timeline-desktop-dark", device: "Desktop Chrome", scheme: "dark", viewport: { width: 1440, height: 1080 }, view: "timeline" },
    { name: "timeline-desktop-light", device: "Desktop Chrome", scheme: "light", viewport: { width: 1440, height: 1080 }, view: "timeline" },
    { name: "timeline-mobile-dark", device: "Pixel 7", scheme: "dark", view: "timeline" },
    { name: "timeline-mobile-light", device: "Pixel 7", scheme: "light", view: "timeline" },
    { name: "layers-desktop-dark", device: "Desktop Chrome", scheme: "dark", viewport: { width: 1440, height: 1080 }, view: "layers" },
    { name: "layers-desktop-light", device: "Desktop Chrome", scheme: "light", viewport: { width: 1440, height: 1080 }, view: "layers" },
    { name: "layers-mobile-dark", device: "Pixel 7", scheme: "dark", view: "layers" },
    { name: "layers-mobile-light", device: "Pixel 7", scheme: "light", view: "layers" },
    { name: "failures-desktop-dark", device: "Desktop Chrome", scheme: "dark", viewport: { width: 1440, height: 1080 }, view: "failures" },
    { name: "failures-desktop-light", device: "Desktop Chrome", scheme: "light", viewport: { width: 1440, height: 1080 }, view: "failures" },
    { name: "failures-mobile-dark", device: "Pixel 7", scheme: "dark", view: "failures" },
    { name: "failures-mobile-light", device: "Pixel 7", scheme: "light", view: "failures" },
    { name: "good-uses-desktop-dark", device: "Desktop Chrome", scheme: "dark", viewport: { width: 1440, height: 1080 }, view: "good-uses" },
    { name: "good-uses-desktop-light", device: "Desktop Chrome", scheme: "light", viewport: { width: 1440, height: 1080 }, view: "good-uses" },
    { name: "good-uses-mobile-dark", device: "Pixel 7", scheme: "dark", view: "good-uses" },
    { name: "good-uses-mobile-light", device: "Pixel 7", scheme: "light", view: "good-uses" },
    { name: "privacy-desktop-dark", device: "Desktop Chrome", scheme: "dark", viewport: { width: 1440, height: 1080 }, view: "privacy" },
    { name: "privacy-desktop-light", device: "Desktop Chrome", scheme: "light", viewport: { width: 1440, height: 1080 }, view: "privacy" },
    { name: "privacy-mobile-dark", device: "Pixel 7", scheme: "dark", view: "privacy" },
    { name: "privacy-mobile-light", device: "Pixel 7", scheme: "light", view: "privacy" },
    { name: "batch-desktop-dark", device: "Desktop Chrome", scheme: "dark", viewport: { width: 1440, height: 1080 }, view: "batch" },
    { name: "batch-desktop-light", device: "Desktop Chrome", scheme: "light", viewport: { width: 1440, height: 1080 }, view: "batch" },
    { name: "batch-mobile-dark", device: "Pixel 7", scheme: "dark", view: "batch" },
    { name: "batch-mobile-light", device: "Pixel 7", scheme: "light", view: "batch" },
    { name: "basics-desktop-dark", device: "Desktop Chrome", scheme: "dark", viewport: { width: 1440, height: 1080 }, view: "basics" },
    { name: "basics-desktop-light", device: "Desktop Chrome", scheme: "light", viewport: { width: 1440, height: 1080 }, view: "basics" },
    { name: "basics-mobile-dark", device: "Pixel 7", scheme: "dark", view: "basics" },
    { name: "basics-mobile-light", device: "Pixel 7", scheme: "light", view: "basics" },
    { name: "formats-desktop-dark", device: "Desktop Chrome", scheme: "dark", viewport: { width: 1440, height: 1080 }, view: "formats" },
    { name: "formats-desktop-light", device: "Desktop Chrome", scheme: "light", viewport: { width: 1440, height: 1080 }, view: "formats" },
    { name: "formats-mobile-dark", device: "Pixel 7", scheme: "dark", view: "formats" },
    { name: "formats-mobile-light", device: "Pixel 7", scheme: "light", view: "formats" },
  ];

  try {
    for (const spec of specs) {
      const descriptor = devices[spec.device];
      const context = await browser.newContext({
        ...descriptor,
        ...(spec.viewport ? { viewport: spec.viewport } : {}),
        colorScheme: spec.scheme,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      page.on("request", (request) => {
        const url = request.url();
        if (!url.startsWith(`http://127.0.0.1:${port}/`) && !url.startsWith("blob:") && !url.startsWith("data:")) {
          manifest.externalRequests.push(url);
        }
      });
      await page.goto(spec.view === "tool" || spec.view === "batch" ? base : `${base}#/history`, {
        waitUntil: "networkidle",
      });
      if (spec.view !== "tool" && spec.view !== "batch") {
        // Deep link must land on the history view directly.
        await page.waitForFunction(
          () => document.body.textContent?.includes("how photos learned to talk"),
          null,
          { timeout: 15000 },
        );
        if (spec.view === "history") {
          // Key state: APP1 EXIF detail panel open under the
          // diagram (Share-safe default), so the shot shows the
          // selected card, marker/identifier facts, and outcome.
          await page
            .locator('[data-anatomy-card="APP1 EXIF"]:visible')
            .click();
          await page.waitForSelector("#anatomy-detail");
        }
        // Frame the anatomy diagram plus open panel on desktop;
        // mobile aligns the panel with the last diagram cards
        // above it, since the stacked diagram alone fills a shot.
        await page.evaluate(({ isMobile, view }) => {
          const main = document.querySelector(".main");
          const target = document.querySelector(
            view === "basics"
              ? "#history-basics"
              : view === "timeline"
              ? "#history-timeline"
              : view === "layers"
                ? isMobile
                  ? ".strata"
                  : "#history-alternatives"
                : view === "failures"
                  ? "#history-warts"
                  : view === "good-uses"
                    ? "#history-good"
                    : view === "privacy"
                      ? "#history-privacy"
                      : view === "formats"
                        ? "#history-formats"
                : isMobile
                  ? "#anatomy-detail"
                  : ".anatomy-scroll",
          );
          if (!main || !target) return;
          const top =
            target.getBoundingClientRect().top -
            main.getBoundingClientRect().top +
            main.scrollTop -
            (view === "history" && isMobile ? 240 : 92); // 92 clears the 61px sticky contents bar
          main.scrollTo({ top });
        }, { isMobile: spec.device === "Pixel 7", view: spec.view });
      } else if (spec.view === "batch") {
        // Seed the queue from fictional fixtures plus one unreadable
        // file so the exclusion row shows in the shot.
        const fixturePayload = (name, mimeType) => ({
          name,
          mimeType,
          buffer: readFileSync(join(ROOT, "tests/fixtures", name)),
        });
        await page.locator('input[type="file"]').setInputFiles([
          fixturePayload("sample.jpg", "image/jpeg"),
          fixturePayload("sample.png", "image/png"),
          fixturePayload("sample.webp", "image/webp"),
          fixturePayload("plain.jpg", "image/jpeg"),
          { name: "not-a-photo.txt", mimeType: "text/plain", buffer: Buffer.from("fictional") },
        ]);
        await page.waitForFunction(
          () => document.querySelectorAll(".batch-row").length === 5,
          null,
          { timeout: 15000 },
        );
        await page.evaluate((isMobile) => {
          const main = document.querySelector(".main");
          const target = document.querySelector(
            isMobile ? ".batch-panel" : ".workspace",
          );
          if (!main || !target) return;
          const top =
            target.getBoundingClientRect().top -
            main.getBoundingClientRect().top +
            main.scrollTop -
            16;
          main.scrollTo({ top });
        }, descriptor.isMobile);
      } else {
        await page.getByRole("button", { name: /JPEG sample/ }).click();
        // Wait for the rendered workspace, not the sample note text
        // (which mentions FICTIONAL-0001 before anything loads):
        // framing before the fields render races and pairs dark and
        // light shots at different scroll positions.
        await page.waitForFunction(
          () => document.querySelector(".workspace .field-row"),
          null,
          { timeout: 15000 },
        );
        // Frame the loaded workspace inside the shell: pinned header
        // and footer, content scrollbar, expand/collapse controls,
        // group reasons, Keep labels, and the export diff line.
        // Desktop aligns the workspace top; mobile aligns the export
        // card (controls and first group follow in the same frame).
        await page.evaluate((isMobile) => {
          const main = document.querySelector(".main");
          const target = document.querySelector(
            isMobile ? ".export-card" : ".workspace",
          );
          if (!main || !target) return;
          const top =
            target.getBoundingClientRect().top -
            main.getBoundingClientRect().top +
            main.scrollTop -
            16;
          main.scrollTo({ top });
        }, descriptor.isMobile);
      }
      await page.waitForTimeout(400);
      const file = `screenshots/${spec.name}.png`;
      await page.screenshot({ path: join(ROOT, file) });
      const viewport = page.viewportSize();
      manifest.shots.push({
        file,
        view: spec.view,
        device: spec.device,
        theme: spec.scheme,
        viewport,
        deviceScaleFactor: descriptor.deviceScaleFactor,
        isMobile: descriptor.isMobile,
        hasTouch: descriptor.hasTouch,
        userAgent: descriptor.userAgent,
      });
      console.log(`shot ${file} (${spec.device}, ${spec.scheme})`);
      failures += await runAxe(page, spec.name, manifest.axe);
    await context.close();
    }

    // Export flow check: download the cleaned sample and confirm the
    // verification panel reports removed fields gone + identical pixels.
    const context = await browser.newContext({
      ...devices["Desktop Chrome"],
      viewport: { width: 1440, height: 1080 },
      colorScheme: "dark",
    });
    const page = await context.newPage();
    page.on("request", (request) => {
      const url = request.url();
      if (!url.startsWith(`http://127.0.0.1:${port}/`) && !url.startsWith("blob:") && !url.startsWith("data:")) {
        manifest.externalRequests.push(url);
      }
    });
    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /JPEG sample/ }).click();
    await page.waitForFunction(
      () => document.querySelector(".workspace .field-row"),
      null,
      { timeout: 15000 },
    );
    const downloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "Download cleaned copy" }).click();
    const download = await downloadPromise;
    await page.waitForFunction(
      () => document.body.textContent?.includes("Export verified by re-parsing"),
      null,
      { timeout: 15000 },
    );
    const verificationText = await page
      .locator(".verification")
      .textContent();
    manifest.checks.export = {
      downloadFilename: download.suggestedFilename(),
      verification: (verificationText ?? "").replace(/\s+/g, " ").trim(),
    };
    console.log(`export check: ${JSON.stringify(manifest.checks.export)}`);
    if (
      download.suggestedFilename() !== "sample-photo-clean.jpg" ||
      !(verificationText ?? "").includes("byte-identical")
    ) {
      console.error("FAIL export download/verification check");
      failures += 1;
    }
    // View switching must not lose the loaded sample or its state,
    // and history must make zero external requests (tracked globally).
    await page
      .getByRole("navigation", { name: "Views" })
      .getByRole("link", { name: "Background & history", exact: true })
      .click();
    await page.waitForFunction(
      () => document.body.textContent?.includes("how photos learned to talk"),
      null,
      { timeout: 15000 },
    );
    await page.goBack();
    await page.waitForFunction(
      () => document.body.textContent?.includes("FICTIONAL-0001"),
      null,
      { timeout: 15000 },
    );
    const sampleKept = await page.evaluate(() =>
      document.body.textContent?.includes("sample-photo.jpg"),
    );
    manifest.checks.viewSwitch = { sampleKeptAfterHistoryRoundTrip: sampleKept };
    console.log(`view-switch check: ${JSON.stringify(manifest.checks.viewSwitch)}`);
    if (!sampleKept) {
      console.error("FAIL loaded sample lost after history round-trip");
      failures += 1;
    }
    // PNG sample flow (full since v0.6.6): text chunks and the AI
    // prompt load with the preset row, Share-safe export downloads
    // and verifies.
    await page.getByRole("button", { name: "Clear photo" }).click();
    await page.getByRole("button", { name: /PNG sample/ }).click();
    await page.waitForFunction(
      () =>
        document.body.textContent?.includes("sample-photo.png") &&
        document.body.textContent?.includes("fictional mountains at Null Island"),
      null,
      { timeout: 15000 },
    );
    const pngDownloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "Download cleaned copy" }).click();
    const pngDownload = await pngDownloadPromise;
    await page.waitForFunction(
      () => document.body.textContent?.includes("Export verified by re-parsing"),
      null,
      { timeout: 15000 },
    );
    manifest.checks.pngSample = {
      downloadFilename: pngDownload.suggestedFilename(),
    };
    console.log(`png sample check: ${JSON.stringify(manifest.checks.pngSample)}`);
    if (pngDownload.suggestedFilename() !== "sample-photo-clean.png") {
      console.error("FAIL png sample download check");
      failures += 1;
    }
    // WebP full flow (v0.6.7): extended fixture loads with EXIF,
    // XMP, ICCP, and unknown chunk fields; Share-safe download
    // verifies, keeps the profile, drops the serial, and the
    // exported bytes still decode in the browser.
    await page.getByRole("button", { name: "Clear photo" }).click();
    await page
      .locator('input[type="file"]')
      .setInputFiles(join(ROOT, "tests", "fixtures", "sample.webp"));
    await page.waitForFunction(
      () =>
        document.body.textContent?.includes("sample.webp") &&
        document.body.textContent?.includes("FICTIONAL-0001") &&
        document.body.textContent?.includes("WebP zzzz chunk"),
      null,
      { timeout: 15000 },
    );
    const webpDownloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "Download cleaned copy" }).click();
    const webpDownload = await webpDownloadPromise;
    await page.waitForFunction(
      () => document.body.textContent?.includes("Export verified by re-parsing"),
      null,
      { timeout: 15000 },
    );
    const webpPath = await webpDownload.path();
    const webpBytes = webpPath ? readFileSync(webpPath) : Buffer.alloc(0);
    const decodeImage = async (bytes, type) =>
      page.evaluate(
        async ({ base64, mimeType }) => {
          const raw = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([raw], { type: mimeType }));
          try {
            const img = new Image();
            img.src = url;
            await img.decode();
            return { width: img.naturalWidth, height: img.naturalHeight };
          } finally {
            URL.revokeObjectURL(url);
          }
        },
        { base64: bytes.toString("base64"), mimeType: type },
      );
    const webpDecoded = await decodeImage(webpBytes, "image/webp");
    manifest.checks.webp = {
      downloadFilename: webpDownload.suggestedFilename(),
      decoded: webpDecoded,
      serialGone: !webpBytes.includes("FICTIONAL-0001"),
      xmpGone: !webpBytes.includes("Sample City"),
      iccpKept: webpBytes.includes("ICCP"),
    };
    console.log(`webp check: ${JSON.stringify(manifest.checks.webp)}`);
    if (
      webpDownload.suggestedFilename() !== "sample-clean.webp" ||
      webpDecoded.width !== 400 ||
      webpDecoded.height !== 300 ||
      !manifest.checks.webp.serialGone ||
      !manifest.checks.webp.xmpGone ||
      !manifest.checks.webp.iccpKept
    ) {
      console.error("FAIL webp download/decode check");
      failures += 1;
    }
    // Animated WebP flow: frames and loop survive Share-safe,
    // exported bytes decode at canvas size.
    await page.getByRole("button", { name: "Clear photo" }).click();
    await page
      .locator('input[type="file"]')
      .setInputFiles(join(ROOT, "tests", "fixtures", "sample-animated.webp"));
    await page.waitForFunction(
      () =>
        document.body.textContent?.includes("sample-animated.webp") &&
        document.body.textContent?.includes("Frame count"),
      null,
      { timeout: 15000 },
    );
    const animDownloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "Download cleaned copy" }).click();
    const animDownload = await animDownloadPromise;
    await page.waitForFunction(
      () => document.body.textContent?.includes("Export verified by re-parsing"),
      null,
      { timeout: 15000 },
    );
    const animPath = await animDownload.path();
    const animBytes = animPath ? readFileSync(animPath) : Buffer.alloc(0);
    const animDecoded = await decodeImage(animBytes, "image/webp");
    const countChunks = (bytes, type) => {
      let count = 0;
      let pos = 12;
      while (pos + 8 <= bytes.length) {
        const length = bytes.readUInt32LE(pos + 4);
        if (bytes.toString("ascii", pos, pos + 4) === type) count += 1;
        pos += 8 + length + (length % 2);
      }
      return count;
    };
    manifest.checks.webpAnimated = {
      downloadFilename: animDownload.suggestedFilename(),
      decoded: animDecoded,
      frames: countChunks(animBytes, "ANMF"),
      animKept: countChunks(animBytes, "ANIM") === 1,
      serialGone: !animBytes.includes("FICTIONAL-0001"),
    };
    console.log(
      `webp animated check: ${JSON.stringify(manifest.checks.webpAnimated)}`,
    );
    if (
      animDownload.suggestedFilename() !== "sample-animated-clean.webp" ||
      animDecoded.width !== 120 ||
      animDecoded.height !== 90 ||
      manifest.checks.webpAnimated.frames !== 3 ||
      !manifest.checks.webpAnimated.animKept ||
      !manifest.checks.webpAnimated.serialGone
    ) {
      console.error("FAIL animated webp download/decode check");
      failures += 1;
    }
    // GIF strip flow (v0.6.3): animated fixture loads with comment,
    // XMP, and unknown application fields; strip download verifies
    // and the stripped bytes still decode in the browser at the
    // same dimensions.
    await page.getByRole("button", { name: "Clear photo" }).click();
    await page
      .locator('input[type="file"]')
      .setInputFiles(join(ROOT, "tests", "fixtures", "sample.gif"));
    await page.waitForFunction(
      () =>
        document.body.textContent?.includes("sample.gif") &&
        document.body.textContent?.includes("Fictional GIF comment") &&
        document.body.textContent?.includes("FICTIONAL01"),
      null,
      { timeout: 15000 },
    );
    const gifDownloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "Download stripped copy" }).click();
    const gifDownload = await gifDownloadPromise;
    await page.waitForFunction(
      () => document.body.textContent?.includes("Export verified by re-parsing"),
      null,
      { timeout: 15000 },
    );
    const gifPath = await gifDownload.path();
    const gifBytes = gifPath ? readFileSync(gifPath) : Buffer.alloc(0);
    const gifDecoded = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "image/gif" }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return { width: img.naturalWidth, height: img.naturalHeight };
      } finally {
        URL.revokeObjectURL(url);
      }
    }, gifBytes.toString("base64"));
    manifest.checks.gifStrip = {
      downloadFilename: gifDownload.suggestedFilename(),
      decoded: gifDecoded,
      commentGone: !gifBytes.includes("Fictional GIF comment"),
      loopKept: gifBytes.includes("NETSCAPE2.0"),
    };
    console.log(`gif strip check: ${JSON.stringify(manifest.checks.gifStrip)}`);
    if (
      gifDownload.suggestedFilename() !== "sample-clean.gif" ||
      gifDecoded.width !== 120 ||
      gifDecoded.height !== 90 ||
      !manifest.checks.gifStrip.commentGone ||
      !manifest.checks.gifStrip.loopKept
    ) {
      console.error("FAIL gif strip download/decode check");
      failures += 1;
    }
    // AVIF strip flow (v0.6.8): fictional fixture loads with Exif,
    // XMP, and thumbnail items; strip download verifies, keeps the
    // exact file size (in-place zeroing), drops the fictional
    // artist, and still decodes in Chrome at the same dimensions.
    await page.getByRole("button", { name: "Clear photo" }).click();
    await page
      .locator('input[type="file"]')
      .setInputFiles(join(ROOT, "tests", "fixtures", "sample.avif"));
    await page.waitForFunction(
      () =>
        document.body.textContent?.includes("sample.avif") &&
        document.body.textContent?.includes("Sample Photographer"),
      null,
      { timeout: 15000 },
    );
    const avifDownloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "Download stripped copy" }).click();
    const avifDownload = await avifDownloadPromise;
    await page.waitForFunction(
      () => document.body.textContent?.includes("Export verified by re-parsing"),
      null,
      { timeout: 15000 },
    );
    const avifPath = await avifDownload.path();
    const avifBytes = avifPath ? readFileSync(avifPath) : Buffer.alloc(0);
    const avifOriginal = readFileSync(join(ROOT, "tests", "fixtures", "sample.avif"));
    const avifDecoded = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "image/avif" }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return { width: img.naturalWidth, height: img.naturalHeight };
      } finally {
        URL.revokeObjectURL(url);
      }
    }, avifBytes.toString("base64"));
    manifest.checks.avifStrip = {
      downloadFilename: avifDownload.suggestedFilename(),
      decoded: avifDecoded,
      sizeUnchanged: avifBytes.length === avifOriginal.length,
      artistGone: !avifBytes.includes("Sample Photographer"),
    };
    console.log(`avif strip check: ${JSON.stringify(manifest.checks.avifStrip)}`);
    if (
      avifDownload.suggestedFilename() !== "sample-clean.avif" ||
      avifDecoded.width !== 160 ||
      avifDecoded.height !== 120 ||
      !manifest.checks.avifStrip.sizeUnchanged ||
      !manifest.checks.avifStrip.artistGone
    ) {
      console.error("FAIL avif strip download/decode check");
      failures += 1;
    }
    // Auto-clear flow (v0.6.9): opt in on the loaded AVIF, prove a
    // JSON report download does not clear, then the stripped
    // download clears with status and focus on Choose photos. The
    // preference persists across reload; a batch row download does
    // not clear the queue, the ZIP does.
    await page.getByLabel("Auto-clear after download").check();
    const reportPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "JSON report" }).click();
    await reportPromise;
    const keptAfterReport = await page.evaluate(() =>
      document.body.textContent?.includes("sample.avif"),
    );
    const clearPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "Download stripped copy" }).click();
    await clearPromise;
    await page.waitForFunction(
      () =>
        document.querySelector(".status")?.textContent?.includes("Photo cleared") &&
        document.activeElement?.textContent?.trim() === "Choose photos",
      null,
      { timeout: 15000 },
    );
    const singleCleared = await page.evaluate(
      () => !document.querySelector(".workspace"),
    );
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: /JPEG sample/ }).click();
    await page.waitForFunction(
      () => document.querySelector(".workspace .field-row"),
      null,
      { timeout: 15000 },
    );
    const persisted = await page
      .getByLabel("Auto-clear after download")
      .isChecked();
    await page.getByRole("button", { name: "Clear photo" }).click();
    await page
      .locator('input[type="file"]')
      .setInputFiles([
        join(ROOT, "tests", "fixtures", "sample.jpg"),
        join(ROOT, "tests", "fixtures", "sample.png"),
      ]);
    await page.waitForFunction(
      () => document.querySelectorAll(".batch-row").length === 2,
      null,
      { timeout: 15000 },
    );
    const rowPromise = page.waitForEvent("download", { timeout: 15000 });
    await page
      .getByRole("button", { name: /Download cleaned copy of/ })
      .first()
      .click();
    await rowPromise;
    const keptAfterRow = await page.evaluate(
      () => document.querySelectorAll(".batch-row").length === 2,
    );
    const zipPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: /Download ZIP/ }).click();
    const zipDownload = await zipPromise;
    await page.waitForFunction(
      () =>
        document.querySelector(".status")?.textContent?.includes("Batch cleared") &&
        document.activeElement?.textContent?.trim() === "Choose photos",
      null,
      { timeout: 15000 },
    );
    const batchCleared = await page.evaluate(
      () => !document.querySelector(".batch-row"),
    );
    manifest.checks.autoClear = {
      keptAfterReport,
      singleCleared,
      persisted,
      keptAfterRow,
      zipFilename: zipDownload.suggestedFilename(),
      batchCleared,
    };
    console.log(`auto-clear check: ${JSON.stringify(manifest.checks.autoClear)}`);
    if (
      !keptAfterReport ||
      !singleCleared ||
      !persisted ||
      !keptAfterRow ||
      !batchCleared
    ) {
      console.error("FAIL auto-clear flow check");
      failures += 1;
    }
    // HEIC strip flow (v0.6.10): fictional fixture loads with
    // Exif, XMP, iptc, and thumbnail items; strip download
    // verifies, keeps the exact file size, drops the fictional
    // artist, and the unverified real-device warning shows.
    // Chrome cannot decode HEIC, so no decode claim is made
    // here; libheif decode is the trial witness.
    await page.reload({ waitUntil: "networkidle" });
    await page
      .locator('input[type="file"]')
      .setInputFiles(join(ROOT, "tests", "fixtures", "sample.heic"));
    await page.waitForFunction(
      () =>
        document.body.textContent?.includes("sample.heic") &&
        document.body.textContent?.includes("Sample Photographer") &&
        document.body.textContent?.includes("Windows Photos is unverified"),
      null,
      { timeout: 15000 },
    );
    const heicAutoClear = page.getByLabel("Auto-clear after download");
    if (await heicAutoClear.isChecked()) await heicAutoClear.uncheck();
    const heicDownloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "Download stripped copy" }).click();
    const heicDownload = await heicDownloadPromise;
    await page.waitForFunction(
      () => document.body.textContent?.includes("Export verified by re-parsing"),
      null,
      { timeout: 15000 },
    );
    const heicPath = await heicDownload.path();
    const heicBytes = heicPath ? readFileSync(heicPath) : Buffer.alloc(0);
    const heicOriginal = readFileSync(join(ROOT, "tests", "fixtures", "sample.heic"));
    manifest.checks.heicStrip = {
      downloadFilename: heicDownload.suggestedFilename(),
      sizeUnchanged: heicBytes.length === heicOriginal.length,
      artistGone: !heicBytes.includes("Sample Photographer"),
      iptcGone: !heicBytes.includes("Fictional IPTC"),
      unverifiedWarningShown: true,
      chromeDecodeClaimed: false,
    };
    console.log(`heic strip check: ${JSON.stringify(manifest.checks.heicStrip)}`);
    if (
      heicDownload.suggestedFilename() !== "sample-clean.heic" ||
      !manifest.checks.heicStrip.sizeUnchanged ||
      !manifest.checks.heicStrip.artistGone ||
      !manifest.checks.heicStrip.iptcGone
    ) {
      console.error("FAIL heic strip download check");
      failures += 1;
    }
    // TIFF full flow (v0.6.11): fictional classic fixture loads
    // with per-field rows; Share-safe download verifies, drops
    // the fictional artist and serial, and keeps the ICC profile.
    // Chrome cannot decode TIFF, so no decode claim is made here;
    // Pillow/libtiff decode is the trial witness.
    await page.getByRole("button", { name: "Clear photo" }).click();
    await page
      .locator('input[type="file"]')
      .setInputFiles(join(ROOT, "tests", "fixtures", "sample.tif"));
    await page.waitForFunction(
      () =>
        document.body.textContent?.includes("sample.tif") &&
        document.body.textContent?.includes("Sample Photographer") &&
        document.body.textContent?.includes("view, edit & export"),
      null,
      { timeout: 15000 },
    );
    const tiffDownloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "Download cleaned copy" }).click();
    const tiffDownload = await tiffDownloadPromise;
    await page.waitForFunction(
      () => document.body.textContent?.includes("Export verified by re-parsing"),
      null,
      { timeout: 15000 },
    );
    const tiffPath = await tiffDownload.path();
    const tiffBytes = tiffPath ? readFileSync(tiffPath) : Buffer.alloc(0);
    manifest.checks.tiff = {
      downloadFilename: tiffDownload.suggestedFilename(),
      artistGone: !tiffBytes.includes("Sample Photographer"),
      serialGone: !tiffBytes.includes("FICTIONAL-0001"),
      iccKept: tiffBytes.includes("acsp"),
      chromeDecodeClaimed: false,
    };
    console.log(`tiff check: ${JSON.stringify(manifest.checks.tiff)}`);
    if (
      tiffDownload.suggestedFilename() !== "sample-clean.tif" ||
      !manifest.checks.tiff.artistGone ||
      !manifest.checks.tiff.serialGone ||
      !manifest.checks.tiff.iccKept
    ) {
      console.error("FAIL tiff download check");
      failures += 1;
    }
      // MP4 strip flow (v0.6.12): fictional fixture loads with
    // title, artist, and location fields; strip download
    // verifies, keeps the exact file size, and drops the
    // fictional strings. Video is inspected, not played, so
    // no playback claim is made here; ffprobe decode is the
    // trial witness.
    await page.getByRole("button", { name: "Clear photo" }).click();
    await page
      .locator('input[type="file"]')
      .setInputFiles(join(ROOT, "tests", "fixtures", "sample.mp4"));
    await page.waitForFunction(
      () =>
        document.body.textContent?.includes("sample.mp4") &&
        document.body.textContent?.includes("Fictional Sample Video") &&
        document.body.textContent?.includes("view & strip-all export"),
      null,
      { timeout: 15000 },
    );
    const mp4DownloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: "Download stripped copy" }).click();
    const mp4Download = await mp4DownloadPromise;
    await page.waitForFunction(
      () => document.body.textContent?.includes("Export verified by re-parsing"),
      null,
      { timeout: 15000 },
    );
    const mp4Path = await mp4Download.path();
    const mp4Bytes = mp4Path ? readFileSync(mp4Path) : Buffer.alloc(0);
    const mp4Original = readFileSync(join(ROOT, "tests", "fixtures", "sample.mp4"));
    manifest.checks.mp4Strip = {
      downloadFilename: mp4Download.suggestedFilename(),
      sizeUnchanged: mp4Bytes.length === mp4Original.length,
      titleGone: !mp4Bytes.includes("Fictional Sample Video"),
      artistGone: !mp4Bytes.includes("Sample Photographer"),
      playbackClaimed: false,
    };
    console.log(`mp4 strip check: ${JSON.stringify(manifest.checks.mp4Strip)}`);
    if (
      mp4Download.suggestedFilename() !== "sample-clean.mp4" ||
      !manifest.checks.mp4Strip.sizeUnchanged ||
      !manifest.checks.mp4Strip.titleGone ||
      !manifest.checks.mp4Strip.artistGone
    ) {
      console.error("FAIL mp4 strip download check");
      failures += 1;
    }
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }

  if (manifest.externalRequests.length > 0) {
    console.error(`FAIL external requests: ${manifest.externalRequests.join(", ")}`);
    failures += manifest.externalRequests.length;
  } else {
    console.log("OK   zero external network requests");
  }

  writeFileSync(join(SHOTS, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  if (failures > 0) {
    console.error(`FAIL ${failures} axe violation(s)/check failure(s)`);
    process.exit(1);
  }
  console.log("OK screenshots + axe (0 violations) + zero external requests");
}

function gitCommit() {
  try {
    return execSync("git rev-parse HEAD", { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "uncommitted";
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
