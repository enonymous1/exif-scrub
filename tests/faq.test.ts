import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FAQ, FAQ_DEFAULT_OPEN, FAQ_GROUPS } from "../src/lib/faq";
import { EDITABLE_FIELDS, PRESET_DESCRIPTIONS } from "../src/lib/fields";
import { supportFor } from "../src/lib/format";
import { BATCH_WARN_BYTES, BATCH_WARN_FILES } from "../src/lib/batch";
import { VIDEO_MAX_BYTES } from "../src/lib/mp4";
import { AUTO_CLEAR_STORAGE_KEY } from "../src/lib/ui";
import { readText } from "./helpers";

const ROOT = join(__dirname, "..");
const read = (path: string) => readText(join(ROOT, path));
const html = read("index.html");

interface JsonLdNode {
  "@type": string;
  [key: string]: unknown;
}

function structuredData(): JsonLdNode[] {
  const match = html.match(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
  );
  expect(match, "index.html carries JSON-LD").not.toBeNull();
  const parsed = JSON.parse(match![1]!) as { "@graph": JsonLdNode[] };
  return parsed["@graph"];
}

describe("FAQ section (v0.5.13)", () => {
  it("renders every FAQ entry, basics and privacy open by default", () => {
    const app = read("src/App.tsx");
    expect(app).toContain("Frequently asked questions");
    expect(app).toContain("FAQ_GROUPS.map");
    expect(FAQ).toHaveLength(16);
    expect(FAQ_GROUPS).toEqual([
      "The basics",
      "Privacy and proof",
      "Formats and editing",
      "Presets and quality",
    ]);
    // Beginner questions first, trust answer leads its group,
    // groups in order, hybrid native details, no search. Basics
    // and privacy open so trust answers stay click-free; formats
    // and presets start collapsed.
    expect(FAQ_DEFAULT_OPEN).toEqual(["The basics", "Privacy and proof"]);
    // Controlled open state seeded from the default-open groups,
    // expand/collapse all, count pills derived from the data.
    expect(app).toContain("FAQ_DEFAULT_OPEN.includes(e.group)");
    expect(app).toContain("open={openFaq.has(entry.question)}");
    expect(app).toContain("setOpenFaq(new Set(FAQ.map((e) => e.question)))");
    expect(app).toContain("setOpenFaq(new Set())");
    expect(app).toContain(
      '<span className="group-count">{entries.length}</span>',
    );
    expect(app).toContain('<details\n                      className="faq-entry"');
    expect(app).toContain('className="group-chevron"');
    expect(FAQ[0]?.question).toBe("What is EXIF data?");
    expect(FAQ[1]?.question).toBe("How do I see the metadata in my photo?");
    expect(FAQ[2]?.question).toBe("Is my photo uploaded anywhere?");
    expect(FAQ.map((entry) => entry.group)).toEqual([
      ...Array(2).fill("The basics"),
      ...Array(6).fill("Privacy and proof"),
      ...Array(6).fill("Formats and editing"),
      ...Array(2).fill("Presets and quality"),
    ]);
    expect(app).toContain("Still stuck?");
    expect(app).toContain("never attach");
    expect(app).toContain("https://github.com/enonymous1/exif-scrub/issues");
    for (const entry of FAQ) {
      expect(entry.question.endsWith("?")).toBe(true);
      expect(entry.answer.length).toBeGreaterThan(80);
    }
    const questions = FAQ.map((entry) => entry.question);
    expect(new Set(questions).size).toBe(questions.length);
  });

  it("format answer matches supportFor for every format", () => {
    expect(supportFor("jpeg")).toBe("full");
    expect(supportFor("png")).toBe("full");
    expect(supportFor("webp")).toBe("full");
    expect(supportFor("gif")).toBe("strip-only");
    expect(supportFor("avif")).toBe("strip-only");
    expect(supportFor("heic")).toBe("strip-only");
    expect(supportFor("tiff")).toBe("full");
    expect(supportFor("mp4")).toBe("strip-only");
    expect(supportFor("mov")).toBe("strip-only");
    const answer = FAQ.find((entry) =>
      entry.question.includes("Which file formats"),
    )!.answer;
    for (const name of ["JPEG", "PNG", "WebP", "HEIC", "AVIF", "TIFF", "GIF", "MP4", "MOV", "PDF"]) {
      expect(answer).toContain(name);
    }
    expect(answer).toContain("read-only");
    // The visible matrix derives from supportFor (v0.6.4), GIF
    // included; no lumped read-only row.
    expect(read("src/App.tsx")).toContain("MATRIX_ROWS.map");
    expect(read("src/lib/format.ts")).toContain(
      "Strip comment/XMP/application extensions",
    );
  });

  it("preset and edit answers match shipped presets and editable fields", () => {
    const shareSafe = FAQ.find((entry) =>
      entry.question.includes("Share-safe preset"),
    )!.answer;
    expect(PRESET_DESCRIPTIONS["share-safe"]).toContain(
      "removes high- and medium-risk fields",
    );
    for (const term of ["GPS", "serial", "thumbnail", "MakerNote", "ISO"]) {
      expect(shareSafe).toContain(term);
    }
    const edit = FAQ.find((entry) =>
      entry.question.includes("edit metadata instead"),
    )!.answer;
    const editableNames = EDITABLE_FIELDS.map((def) => def.name);
    for (const name of ["Artist", "Copyright", "Make", "Model", "Software"]) {
      expect(editableNames).toContain(name);
      expect(edit.toLowerCase()).toContain(name.toLowerCase());
    }
    expect(edit).toContain("GPS latitude and longitude");
  });

  it("privacy, quality, and offline answers match the architecture", () => {
    const all = FAQ.map((entry) => entry.answer).join("\n");
    expect(read("vite.config.ts")).toContain("connect-src 'none'");
    expect(all).toContain("connect-src 'none'");
    expect(all).toContain("byte for byte");
    expect(all).toContain("re-parses");
    // No re-encode quality figure borrowed from anywhere: the claim
    // is byte-identical pixels, verified.
    expect(all).not.toMatch(/[0-9]+% quality/);
    // Offline caveat stays honest about the lazy reader chunk.
    expect(read("src/lib/metadata.ts")).toContain('await import("./reader")');
    expect(all).toContain("first time you open a photo");
    expect(all).toContain("no offline cache");
    // GPS answer keeps the no-map stance.
    expect(all).toContain("never shows your coordinates on a map");
  });

  it("auto-clear, residuals, ceiling, and batch warnings match constants", () => {
    const all = FAQ.map((entry) => entry.answer).join("\n");
    expect(AUTO_CLEAR_STORAGE_KEY).toBe("exif-scrub-auto-clear");
    expect(all).toContain("auto-clear choice, stored as 1 or 0");
    expect(all).toContain("Never photo data or filenames");
    expect(all).toContain("off by default");
    expect(all).toContain("timed GPS");
    expect(all).toContain("auxiliary images (depth, gain map, alpha)");
    expect(all).toContain(`${VIDEO_MAX_BYTES / (1024 * 1024)} MB`);
    expect(all).toContain(`${BATCH_WARN_FILES} files`);
    expect(all).toContain(`${BATCH_WARN_BYTES / (1024 * 1024)} MB`);
    const shareSafe = FAQ.find((entry) =>
      entry.question.includes("Share-safe preset"),
    )!.answer;
    expect(shareSafe).toContain("Strip-only formats");
    expect(shareSafe).toContain("have no preset and strip everything");
  });

  it("basics answers define EXIF and name every device route", () => {
    const what = FAQ.find((entry) => entry.question === "What is EXIF data?")!.answer;
    expect(what).toContain("Exchangeable Image File Format");
    expect(what).toContain("second copy of the GPS location");
    const how = FAQ.find((entry) =>
      entry.question.startsWith("How do I see"),
    )!.answer;
    for (const term of [
      "Properties",
      "Details tab",
      "Show Inspector",
      "More info",
      "swipe up",
      "More, then About",
      "More options, then Details",
      "nothing uploaded",
    ]) {
      expect(how).toContain(term);
    }
    // Summary-view honesty: missing there is not proof of absence.
    expect(how).toContain("can still be in the file");
  });
});

describe("structured data and keyword meta (v0.5.13)", () => {
  it("JSON-LD parses and FAQPage matches the FAQ Q&A exactly", () => {
    const graph = structuredData();
    const faqPage = graph.find((node) => node["@type"] === "FAQPage")!;
    const entities = faqPage["mainEntity"] as {
      name: string;
      acceptedAnswer: { text: string };
    }[];
    expect(entities).toHaveLength(FAQ.length);
    entities.forEach((entity, index) => {
      expect(entity.name).toBe(FAQ[index]!.question);
      expect(entity.acceptedAnswer.text).toBe(FAQ[index]!.answer);
    });
  });

  it("WebApplication and HowTo claims are truthful", () => {
    const graph = structuredData();
    const app = graph.find((node) => node["@type"] === "WebApplication")!;
    expect(app["name"]).toBe("exif-scrub");
    expect(app["url"]).toBe("https://enonymous1.github.io/exif-scrub/");
    expect(app["offers"]).toEqual({
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    });
    const features = (app["featureList"] as string[]).join("\n");
    expect(features).toContain("connect-src 'none'");
    expect(features).toContain("Batch queue with verified ZIP download");
    expect(features).not.toMatch(/map/i);

    const howTo = graph.find((node) => node["@type"] === "HowTo")!;
    const steps = howTo["step"] as { name: string; text: string }[];
    expect(steps.map((step) => step.name)).toEqual([
      "Open the photo",
      "Review what it reveals",
      "Choose a preset",
      "Download the cleaned copy",
      "Check the verification",
    ]);
    const stepText = steps.map((step) => step.text).join("\n");
    expect(stepText).toContain("Share-safe");
    expect(stepText).toContain("byte for byte");
    expect(stepText).toContain("never uploaded");
  });

  it("title and meta lead with keywords at sane lengths, canonical kept", () => {
    const title = html.match(/<title>([^<]+)<\/title>/)![1]!;
    expect(title).toContain("EXIF Metadata Remover");
    expect(title).toContain("No Upload");
    expect(title.length).toBeGreaterThanOrEqual(30);
    expect(title.length).toBeLessThanOrEqual(65);

    const description = html.match(
      /name="description"\s*\n?\s*content="([^"]+)"/,
    )![1]!;
    for (const term of ["EXIF", "GPS", "XMP", "IPTC", "No upload"]) {
      expect(description).toContain(term);
    }
    expect(description.length).toBeGreaterThanOrEqual(120);
    expect(description.length).toBeLessThanOrEqual(170);

    expect(html).toContain(
      '<link rel="canonical" href="https://enonymous1.github.io/exif-scrub/" />',
    );
    expect(html).toContain('property="og:title" content="EXIF Metadata Remover');
    expect(html).toContain('name="twitter:title" content="EXIF Metadata Remover');
  });

  it("the only inline script is the JSON-LD data block", () => {
    const scripts = [...html.matchAll(/<script([^>]*)>/g)].map(
      (match) => match[1]!,
    );
    for (const attrs of scripts) {
      const ok =
        attrs.includes('src="theme-init.js"') ||
        attrs.includes('type="module"') ||
        attrs.includes('type="application/ld+json"');
      expect(ok, `unexpected script tag: <script${attrs}>`).toBe(true);
    }
    expect(scripts.filter((attrs) => attrs.includes("ld+json"))).toHaveLength(1);
  });
});
