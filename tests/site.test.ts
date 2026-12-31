import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readText } from "./helpers";

const ROOT = join(__dirname, "..");
const read = (path: string) => readText(join(ROOT, path));

describe("workflows documentation guard", () => {
  it("docs/workflows.md names every action used, with vendor and link", () => {
    const workflowDir = join(ROOT, ".github", "workflows");
    const actions = new Set<string>();
    for (const file of readdirSync(workflowDir)) {
      const text = readText(join(workflowDir, file));
      for (const match of text.matchAll(/uses:\s*([^\s]+)/g)) {
        if (match[1]) actions.add(match[1]);
      }
    }
    expect(actions.size).toBeGreaterThan(0);
    const docs = read("docs/workflows.md");
    for (const action of actions) {
      expect(docs, `docs/workflows.md should document ${action}`).toContain(action);
      const repo = action.split("@")[0] ?? "";
      expect(docs).toContain(`https://github.com/${repo}`);
    }
  });

  it("Pages workflow splits validate/build/deploy into separate jobs", () => {
    const pages = read(".github/workflows/pages.yml");
    expect(pages).toContain("validate:");
    expect(pages).toContain("build:");
    expect(pages).toContain("deploy:");
    // Upload and deploy must not share a job: deploy job has no upload step.
    const deploySection = pages.split("\n  deploy:")[1] ?? "";
    expect(deploySection).toContain("deploy-pages");
    expect(deploySection).not.toContain("upload-pages-artifact");
  });

  it("dependabot groups npm and actions monthly", () => {
    const dependabot = read(".github/dependabot.yml");
    expect(dependabot).toContain("package-ecosystem: npm");
    expect(dependabot).toContain("package-ecosystem: github-actions");
    expect(dependabot.match(/interval: monthly/g)?.length).toBe(2);
    expect(dependabot).toContain("groups:");
  });
});

describe("screenshot manifest guard", () => {
  it("manifest records device descriptors; mobile shots are truly mobile", () => {
    const manifestPath = join(ROOT, "screenshots", "manifest.json");
    expect(existsSync(manifestPath), "run npm run screenshots").toBe(true);
    const manifest = JSON.parse(readText(manifestPath)) as {
      shots: {
        file: string;
        device: string;
        theme: string;
        viewport: { width: number; height: number };
        deviceScaleFactor: number;
        isMobile: boolean;
        hasTouch: boolean;
        userAgent: string;
      }[];
      axe: { label: string; violations: unknown[] }[];
      externalRequests: string[];
    };
    expect(manifest.shots).toHaveLength(40);
    for (const shot of manifest.shots) {
      expect(existsSync(join(ROOT, shot.file))).toBe(true);
      expect(shot.userAgent.length).toBeGreaterThan(10);
      if (shot.file.includes("mobile")) {
        expect(shot.isMobile).toBe(true);
        expect(shot.hasTouch).toBe(true);
        expect(shot.userAgent).toContain("Mobile");
        expect(shot.device).toBe("Pixel 7");
      } else {
        expect(shot.device).toBe("Desktop Chrome");
      }
    }
    expect(manifest.axe).toHaveLength(40);
    for (const result of manifest.axe) {
      expect(result.violations).toEqual([]);
    }
    expect(manifest.externalRequests).toEqual([]);
    const files = manifest.shots.map((shot) => shot.file);
    for (const expected of [
      "screenshots/desktop-dark.png",
      "screenshots/mobile-light.png",
      "screenshots/history-desktop-dark.png",
      "screenshots/history-desktop-light.png",
      "screenshots/history-mobile-dark.png",
      "screenshots/history-mobile-light.png",
      "screenshots/timeline-desktop-dark.png",
      "screenshots/timeline-desktop-light.png",
      "screenshots/timeline-mobile-dark.png",
      "screenshots/timeline-mobile-light.png",
      "screenshots/layers-desktop-dark.png",
      "screenshots/layers-desktop-light.png",
      "screenshots/layers-mobile-dark.png",
      "screenshots/layers-mobile-light.png",
      "screenshots/failures-desktop-dark.png",
      "screenshots/failures-desktop-light.png",
      "screenshots/failures-mobile-dark.png",
      "screenshots/failures-mobile-light.png",
      "screenshots/good-uses-desktop-dark.png",
      "screenshots/good-uses-desktop-light.png",
      "screenshots/good-uses-mobile-dark.png",
      "screenshots/good-uses-mobile-light.png",
      "screenshots/privacy-desktop-dark.png",
      "screenshots/privacy-desktop-light.png",
      "screenshots/privacy-mobile-dark.png",
      "screenshots/privacy-mobile-light.png",
      "screenshots/batch-desktop-dark.png",
      "screenshots/batch-desktop-light.png",
      "screenshots/batch-mobile-dark.png",
      "screenshots/batch-mobile-light.png",
      "screenshots/basics-desktop-dark.png",
      "screenshots/basics-desktop-light.png",
      "screenshots/basics-mobile-dark.png",
      "screenshots/basics-mobile-light.png",
      "screenshots/formats-desktop-dark.png",
      "screenshots/formats-desktop-light.png",
      "screenshots/formats-mobile-dark.png",
      "screenshots/formats-mobile-light.png",
    ]) {
      expect(files).toContain(expected);
    }
  });
});

describe("README gallery guard", () => {
  const galleryRows = () =>
    read("README.md")
      .split("\n")
      .filter((line) => line.includes("screenshots/") && line.includes(".png"))
      .map((line) =>
        [...line.matchAll(/screenshots\/([a-z-]+)\.png/g)].map((m) => m[1]),
      );

  it("embeds all 40 screenshots, paired dark/light per form factor", () => {
    expect(galleryRows()).toEqual([
      ["desktop-dark", "desktop-light"],
      ["mobile-dark", "mobile-light"],
      ["basics-desktop-dark", "basics-desktop-light"],
      ["basics-mobile-dark", "basics-mobile-light"],
      ["history-desktop-dark", "history-desktop-light"],
      ["history-mobile-dark", "history-mobile-light"],
      ["timeline-desktop-dark", "timeline-desktop-light"],
      ["timeline-mobile-dark", "timeline-mobile-light"],
      ["layers-desktop-dark", "layers-desktop-light"],
      ["layers-mobile-dark", "layers-mobile-light"],
      ["failures-desktop-dark", "failures-desktop-light"],
      ["failures-mobile-dark", "failures-mobile-light"],
      ["good-uses-desktop-dark", "good-uses-desktop-light"],
      ["good-uses-mobile-dark", "good-uses-mobile-light"],
      ["privacy-desktop-dark", "privacy-desktop-light"],
      ["privacy-mobile-dark", "privacy-mobile-light"],
      ["formats-desktop-dark", "formats-desktop-light"],
      ["formats-mobile-dark", "formats-mobile-light"],
      ["batch-desktop-dark", "batch-desktop-light"],
      ["batch-mobile-dark", "batch-mobile-light"],
    ]);
  });

  it("mobile shots carry one shared display width and alt text", () => {
    const readme = read("README.md");
    const widths = new Set<string>();
    for (const file of [
      "mobile-dark",
      "mobile-light",
      "history-mobile-dark",
      "history-mobile-light",
      "timeline-mobile-dark",
      "timeline-mobile-light",
      "layers-mobile-dark",
      "layers-mobile-light",
      "failures-mobile-dark",
      "failures-mobile-light",
      "good-uses-mobile-dark",
      "good-uses-mobile-light",
      "privacy-mobile-dark",
      "privacy-mobile-light",
      "batch-mobile-dark",
      "batch-mobile-light",
      "basics-mobile-dark",
      "basics-mobile-light",
      "formats-mobile-dark",
      "formats-mobile-light",
    ]) {
      const img = readme.match(
        new RegExp(`<img src="screenshots/${file}\\.png"[^>]*>`),
      )?.[0];
      expect(img, `${file} should be an HTML img tag`).toBeDefined();
      expect(img).toMatch(/alt="[^"]+"/);
      const width = img?.match(/width="([0-9]+)"/)?.[1];
      expect(width, `${file} should carry a width attribute`).toBeDefined();
      if (width) widths.add(width);
    }
    expect(widths).toEqual(new Set(["260"]));
  });

  it("keeps Tool pairs visible and collapses the other 36 shots", () => {
    const readme = read("README.md");
    const summary =
      "<summary>More screenshots: basics, history, timeline, layers, " +
      "failures, good uses, privacy, formats, batch queue (36)</summary>";
    expect(readme.match(/<details>/g)).toHaveLength(1);
    expect(readme.match(/<\/details>/g)).toHaveLength(1);
    expect(readme).toContain(`<details>\n${summary}\n\n| Basics, desktop`);
    expect(readme).toContain("\n\n</details>\n\nScreenshots use");
    const detailsAt = readme.indexOf("<details>");
    for (const shot of [
      "screenshots/desktop-dark.png",
      "screenshots/desktop-light.png",
      "screenshots/mobile-dark.png",
      "screenshots/mobile-light.png",
    ]) {
      expect(readme.indexOf(shot)).toBeLessThan(detailsAt);
    }
    expect(readme.indexOf("screenshots/basics-desktop-dark.png")).toBeGreaterThan(
      detailsAt,
    );
    expect(readme.indexOf("screenshots/batch-mobile-light.png")).toBeLessThan(
      readme.indexOf("</details>"),
    );
  });

  it("sample count wording matches the sample variants in code", () => {
    const readme = read("README.md");
    const variants =
      read("src/lib/sample.ts").match(
        /export type SampleVariant = ([^;]+);/,
      )?.[1]?.match(/"[a-z]+"/g) ?? [];
    const words = ["zero", "one", "two", "three", "four", "five"];
    expect(variants.length).toBeGreaterThan(0);
    expect(readme).toContain(
      `offers ${words[variants.length] ?? variants.length} fictional samples`,
    );
    expect(readme).not.toMatch(/\b(both|two) fictional samples\b/);
  });
});

describe("privacy architecture guard", () => {
  it("vite config injects CSP connect-src none at build time", () => {
    const config = read("vite.config.ts");
    expect(config).toContain("connect-src 'none'");
    expect(config).toContain("default-src 'self'");
    expect(config).toContain('apply: "build"');
  });

  it("index.html has no inline script (theme init is external)", () => {
    const html = read("index.html");
    expect(html).toContain('src="theme-init.js"');
    expect(html).not.toMatch(/<script>(?![^<]*src)/);
    expect(html).toContain('content="light dark"');
  });
});

describe("UI/UX audit guards", () => {
  it("hidden file input is out of the tab order (button is the control)", () => {
    const app = read("src/App.tsx");
    expect(app).toContain("tabIndex={-1}");
    expect(app).not.toContain('aria-label="Choose a photo file"');
  });

  it("skip link does not fight hash routing", () => {
    const app = read("src/App.tsx");
    expect(app).toContain('document.getElementById("main")?.focus()');
  });

  it("edit inputs are not disabled by preset (typing keeps the field)", () => {
    const app = read("src/App.tsx");
    expect(app).not.toContain("disabled={!kept");
    expect(app).toContain("aria-describedby={editError");
  });

  it("unknown formats are rejected with a clear error", () => {
    const app = read("src/App.tsx");
    expect(app).toContain('format === "unknown"');
    expect(app).toContain("does not look like a supported photo or video");
  });

  it("reduced motion and source-ref target size are in CSS", () => {
    const css = read("src/styles.css");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain(".source-refs a");
    expect(css).toContain("min-height: 24px");
  });
});

describe("no em dashes (standing copy rule)", () => {
  it("src, README, CHANGELOG, and index.html contain no em dash character", () => {
    const walk = (dir: string): string[] =>
      readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? walk(join(dir, entry.name))
          : [join(dir, entry.name)],
      );
    const files = [...walk("src"), "README.md", "CHANGELOG.md", "index.html"];
    for (const file of files) {
      expect(read(file), `${file} must not contain an em dash`).not.toContain(
        "\u2014",
      );
    }
  });

  it("intro paragraph spans the full container width", () => {
    const css = read("src/styles.css");
    const intro = css.match(/\.intro p \{([^}]*)\}/)?.[1] ?? "";
    expect(intro).not.toContain("max-width");
  });
});
