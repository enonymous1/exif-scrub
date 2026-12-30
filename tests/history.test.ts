import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readText } from "./helpers";
import {
  COMPARISON,
  CONCERNS,
  GOOD_USES,
  SOURCES,
  TIMELINE,
  WARTS,
} from "../src/lib/history";
import { hashForView, parseRoute } from "../src/lib/route";

const ROOT = join(__dirname, "..");

describe("hash routing", () => {
  it("parses history deep links and defaults to the tool", () => {
    expect(parseRoute("#/history")).toBe("history");
    expect(parseRoute("#/history/")).toBe("history");
    expect(parseRoute("#/")).toBe("tool");
    expect(parseRoute("")).toBe("tool");
    expect(parseRoute("#main")).toBe("tool");
    expect(parseRoute("#/nonsense")).toBe("tool");
  });

  it("round-trips view hashes", () => {
    expect(parseRoute(hashForView("history"))).toBe("history");
    expect(parseRoute(hashForView("tool"))).toBe("tool");
  });
});

describe("history content guards", () => {
  it("timeline is chronologically sorted", () => {
    const years = TIMELINE.map((entry) => entry.year);
    expect(years).toEqual([...years].sort((a, b) => a - b));
    expect(TIMELINE.length).toBeGreaterThanOrEqual(10);
  });

  it("every entry cites known sources; every source is https and cited", () => {
    const known = new Set(SOURCES.map((source) => source.id));
    const cited = new Set<string>();
    const groups = [TIMELINE, COMPARISON, WARTS, GOOD_USES, CONCERNS];
    for (const group of groups) {
      for (const entry of group) {
        expect(entry.sourceIds.length).toBeGreaterThan(0);
        for (const id of entry.sourceIds) {
          expect(known.has(id), `unknown source id ${id}`).toBe(true);
          cited.add(id);
        }
      }
    }
    for (const source of SOURCES) {
      expect(source.url.startsWith("https://")).toBe(true);
      expect(cited.has(source.id), `source ${source.id} never cited`).toBe(true);
    }
  });

  it("comparison covers all six layers with signed/editable/risk filled", () => {
    expect(COMPARISON.map((row) => row.name)).toEqual([
      "EXIF",
      "IPTC",
      "XMP",
      "ICC profile",
      "PNG text chunks",
      "C2PA Content Credentials",
    ]);
    for (const row of COMPARISON) {
      expect(row.purpose.length).toBeGreaterThan(10);
      expect(row.signed.length).toBeGreaterThan(0);
      expect(row.editable.length).toBeGreaterThan(0);
      expect(row.privacyRisk.length).toBeGreaterThan(0);
    }
  });

  it("every privacy concern maps to a preset mitigation", () => {
    for (const concern of CONCERNS) {
      expect(concern.mitigation).toMatch(/Share-safe|Strip everything|Custom|Edit-only|strip-all/);
    }
  });

  it("date discrepancies are disclosed on-page", () => {
    const text = TIMELINE.map((entry) => `${entry.title} ${entry.body}`).join("\n");
    expect(text).toContain("DC-008-2016");
    expect(text).toContain("2013");
    expect(text).toMatch(/2\.1 \(June 1998\)/);
  });
});

describe("external link guard", () => {
  it("every external anchor in src opens in a new tab safely", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx$/.test(entry.name)) files.push(path);
      }
    };
    walk(join(ROOT, "src"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readText(file);
      // Static href="https://..." anchors: target+rel must be in the tag.
      for (const match of text.matchAll(/<a\s[^>]*href="https?:\/\/[^"]*"[^>]*>/g)) {
        expect(match[0], `${file}: ${match[0]}`).toContain('target="_blank"');
        expect(match[0], `${file}: ${match[0]}`).toContain('rel="noopener noreferrer"');
      }
      // Dynamic href={...} anchors rendering source URLs: same rule.
      for (const match of text.matchAll(/<a\s[^>]*href=\{[^}]*\}[^>]*>/g)) {
        if (match[0].includes("source.url")) {
          expect(match[0]).toContain('target="_blank"');
          expect(match[0]).toContain('rel="noopener noreferrer"');
        }
      }
    }
  });
});
