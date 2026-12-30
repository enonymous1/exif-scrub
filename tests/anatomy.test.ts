import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readText } from "./helpers";
import {
  ANATOMY_DESCRIPTIONS,
  ANATOMY_FOOTNOTES,
  ANATOMY_IFDS,
  ANATOMY_LEGEND,
  ANATOMY_SEGMENTS,
  ANATOMY_TABLE,
  anatomyPresetForToolPreset,
  type AnatomyPreset,
} from "../src/lib/anatomy";

const ROOT = join(__dirname, "..");
const PRESETS: AnatomyPreset[] = ["share-safe", "strip-all", "edit-only"];

function segment(label: string) {
  const block = ANATOMY_SEGMENTS.find((entry) => entry.label === label);
  if (!block) throw new Error(`missing segment ${label}`);
  return block;
}
function ifd(label: string) {
  const block = ANATOMY_IFDS.find((entry) => entry.label === label);
  if (!block) throw new Error(`missing IFD ${label}`);
  return block;
}

describe("anatomy per-preset block states", () => {
  it("matches export behavior for the EXIF segment", () => {
    expect(segment("APP1 EXIF").states["share-safe"].tone).toBe("rebuild");
    expect(segment("APP1 EXIF").states["strip-all"]).toEqual({
      sub: "dropped",
      tone: "drop",
    });
    expect(segment("APP1 EXIF").states["edit-only"].tone).toBe("keep");
  });

  it("ICC is kept by Share-safe and Edit only, dropped by Strip everything", () => {
    expect(segment("APP2 ICC").states["share-safe"].tone).toBe("keep");
    expect(segment("APP2 ICC").states["strip-all"].tone).toBe("drop");
    expect(segment("APP2 ICC").states["edit-only"].tone).toBe("keep");
  });

  it("XMP and IPTC drop under Share-safe and Strip, keep under Edit only", () => {
    for (const label of ["APP1 XMP", "APP13 IPTC"]) {
      expect(segment(label).states["share-safe"].tone).toBe("drop");
      expect(segment(label).states["strip-all"].tone).toBe("drop");
      expect(segment(label).states["edit-only"].tone).toBe("keep");
    }
  });

  it("structural blocks and pixels never change", () => {
    for (const label of ["SOI", "EOI"]) {
      for (const preset of PRESETS) {
        expect(segment(label).states[preset].tone).toBe("structural");
      }
    }
    for (const preset of PRESETS) {
      expect(segment("APP0 JFIF").states[preset].tone).toBe("keep");
      expect(segment("SOS scan").states[preset].tone).toBe("pixels");
    }
  });

  it("IFDs: mixed/removed under Share-safe, all removed under Strip, all kept under Edit only", () => {
    expect(ifd("0th IFD").states["share-safe"].tone).toBe("mixed");
    expect(ifd("Exif IFD").states["share-safe"].tone).toBe("mixed");
    for (const label of ["GPS IFD", "MakerNote", "1st IFD"]) {
      expect(ifd(label).states["share-safe"].tone).toBe("drop");
    }
    for (const block of ANATOMY_IFDS) {
      expect(block.states["strip-all"].tone).toBe("drop");
      expect(block.states["edit-only"].tone).toBe("keep");
    }
  });

  it("every block, footnote, description, and table row covers all presets", () => {
    for (const block of [...ANATOMY_SEGMENTS, ...ANATOMY_IFDS]) {
      for (const preset of PRESETS) {
        expect(block.states[preset].sub.length).toBeGreaterThan(0);
      }
    }
    for (const preset of PRESETS) {
      expect(ANATOMY_FOOTNOTES[preset].length).toBeGreaterThan(20);
      expect(ANATOMY_DESCRIPTIONS[preset].length).toBeGreaterThan(50);
    }
    for (const row of ANATOMY_TABLE) {
      for (const preset of PRESETS) {
        expect(row.states[preset].length).toBeGreaterThan(0);
      }
    }
  });

  it("legend names kept, rebuilt, dropped, and structural", () => {
    expect(ANATOMY_LEGEND.map((item) => item.tone)).toEqual([
      "keep",
      "rebuild",
      "drop",
      "structural",
    ]);
    const labels = ANATOMY_LEGEND.map((item) => item.label).join(" ");
    expect(labels).toContain("Kept");
    expect(labels).toContain("Rebuilt");
    expect(labels).toContain("Dropped");
    expect(labels).toContain("Structural");
  });
});

describe("anatomy switcher markup guards", () => {
  const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
  const css = readText(join(ROOT, "src/styles.css"));

  it("switcher is real buttons with aria-pressed and a live description", () => {
    expect(page).toContain('aria-label="Anatomy preset"');
    expect(page).toContain("aria-pressed={preset === key}");
    expect(page).toContain('aria-live="polite"');
    expect(page).toContain("ANATOMY_LEGEND.map");
    expect(page).toContain("anatomy-swatch");
  });

  it("table third column follows the selected preset", () => {
    expect(page).toContain("What {PRESET_LABELS[preset]} does to each block");
    expect(page).toContain("row.states[preset]");
  });

  it("anatomy intro runs full container width (no ch cap anywhere)", () => {
    expect(page).toContain('className="anatomy-intro"');
    expect(css).not.toMatch(/max-width:\s*[0-9]+ch/);
  });

  it("kept blocks have their own tone distinct from structural", () => {
    expect(css).toContain(".anatomy-box.tone-keep rect");
    expect(css).toContain(".anatomy-swatch.tone-keep");
  });
});

describe("anatomy switcher syncs with tool preset (v0.5.2)", () => {
  it("starts from the tool preset; Custom maps to Share-safe", () => {
    expect(anatomyPresetForToolPreset("share-safe")).toBe("share-safe");
    expect(anatomyPresetForToolPreset("strip-all")).toBe("strip-all");
    expect(anatomyPresetForToolPreset("edit-only")).toBe("edit-only");
    // Custom has no single block state; Share-safe is the baseline.
    expect(anatomyPresetForToolPreset("custom")).toBe("share-safe");
  });

  it("history switching never writes back to the tool", () => {
    const history = readText(join(ROOT, "src", "components", "HistoryPage.tsx"));
    const app = readText(join(ROOT, "src", "App.tsx"));
    // Sync is one-way: tool preset flows in as a prop, the anatomy
    // switcher only sets its own local state.
    expect(app).toContain("toolPreset={preset}");
    expect(history).toContain(
      "if (active) setPreset(anatomyPresetForToolPreset(toolPreset));",
    );
    expect(history).not.toContain("applyPreset");
    expect(history).not.toContain("setKeep");
  });
});

describe("anatomy table geometry is reserved (v0.5.3)", () => {
  it("fixed layout with declared column widths, no content sizing", () => {
    const css = readText(join(ROOT, "src", "styles.css"));
    const history = readText(
      join(ROOT, "src", "components", "HistoryPage.tsx"),
    );
    // Auto layout redistributed columns by longest state text on
    // preset toggle; fixed layout plus colgroup widths pin them.
    expect(css).toContain(".anatomy-table {\n  table-layout: fixed;\n}");
    expect(css).toContain(".anatomy-col-block {\n  width: 20%;\n}");
    expect(css).toContain(".anatomy-col-contains {\n  width: 44%;\n}");
    expect(css).toContain(".anatomy-col-state {\n  width: 36%;\n}");
    expect(history).toContain('className="history-table anatomy-table"');
    expect(history).toContain('<col className="anatomy-col-state" />');
    // Narrow-screen row and description reserves keep heights
    // constant when state text wraps differently per preset.
    expect(css).toContain("height: calc(2lh + 1.1rem + 2px);");
    expect(css).toContain("min-height: calc(3lh + 1px);");
  });
});
