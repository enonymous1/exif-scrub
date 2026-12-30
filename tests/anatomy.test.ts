import { readFileSync } from "node:fs";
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
  SAMPLE_SLICES,
  SAMPLE_TOTAL_BYTES,
  anatomyPresetForToolPreset,
  sampleResultBytes,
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

  it("bar, legend, swatches, and diagram share saturated tone tokens", () => {
    // Regression guard (v0.5.4 color fix): bar fills used the
    // risk text tints, so kept green read near-black in dark
    // theme and dropped slices showed only gray hatching. Every
    // anatomy surface now draws from --tone, set per state.
    for (const tone of ["keep", "rebuild", "drop", "structural"]) {
      expect(css).toContain(`--tone-${tone}:`);
      expect(css).toContain(`--tone: var(--tone-${tone});`);
    }
    expect(css).toContain(".sample-slice-kept {\n  background: var(--tone);");
    expect(css).toContain("background: var(--tone, var(--surface-muted));");
    expect(css).toContain("stroke: var(--tone, var(--tone-structural));");
    // Removed bytes hatch in the tone color, never gray.
    expect(css).toContain(
      "color-mix(in srgb, var(--tone) 80%, var(--surface))",
    );
    const barCss = css.slice(css.indexOf(".sample-bar {"));
    expect(barCss).not.toContain("var(--risk-");
    expect(css).not.toContain("hatched gray");
  });

  it("tone fills stay visibly colored against the surface in both themes", () => {
    const token = (block: string, name: string) => {
      const match = block.match(new RegExp(`${name}:[ ]*(#[0-9a-f]{6})`));
      if (!match) throw new Error(`missing ${name}`);
      return match[1] as string;
    };
    const luminance = (hex: string) => {
      const channel = (i: number) => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
    };
    const contrast = (a: string, b: string) => {
      const sorted = [luminance(a), luminance(b)].sort((x, y) => y - x);
      const hi = sorted[0] as number;
      const lo = sorted[1] as number;
      return (hi + 0.05) / (lo + 0.05);
    };
    const saturation = (hex: string) => {
      const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return (Math.max(...rgb) - Math.min(...rgb)) / Math.max(...rgb);
    };
    const light = css.slice(0, css.indexOf('[data-theme="dark"]'));
    const dark = css.slice(css.indexOf('[data-theme="dark"]'));
    for (const block of [light, dark]) {
      const surface = token(block, "--surface");
      const fills = ["keep", "rebuild", "drop", "structural"].map((tone) =>
        token(block, `--tone-${tone}`),
      );
      expect(new Set(fills).size).toBe(4);
      for (const fill of fills) {
        expect(contrast(fill, surface)).toBeGreaterThanOrEqual(2.5);
      }
      // Green/amber/red must be saturated hues, not gray washes.
      for (const fill of fills.slice(0, 3)) {
        expect(saturation(fill)).toBeGreaterThanOrEqual(0.6);
      }
    }
  });

  it("slice-list swatch centers on the first label line", () => {
    // Regression guard (v0.5.4 alignment fix): rows reserve two
    // lines, and align-self center put the swatch half a line
    // below its one-line label (measured +11.81px). The swatch
    // now offsets by half a line height minus half its 16px box,
    // matching the legend row's centered pairing.
    expect(css).toContain(
      ".sample-bar-list .anatomy-swatch {\n  margin-top: calc((1lh - 16px) / 2);",
    );
    const listCss = css.slice(
      css.indexOf(".sample-bar-list li {"),
      css.indexOf(".sample-bar-name {"),
    );
    expect(listCss).toContain("align-items: flex-start;");
    expect(listCss).not.toContain("align-self: center;");
    expect(css).toContain(
      ".anatomy-legend li {\n  display: flex;\n  align-items: center;",
    );
  });

  it("slice color follows preset state, not the fixed data tone", () => {
    expect(page).toContain("function sliceTone(");
    expect(page).toContain("tone-${sliceTone(slice, preset)}");
    expect(page).not.toContain("tone-${slice.tone}");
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

describe("definitions expanded in place (v0.5.4)", () => {
  it("table defines every acronym a first-time reader hits", () => {
    const text = ANATOMY_TABLE.map(
      (row) => `${row.block} ${row.contains}`,
    ).join(" ");
    for (const term of [
      "Exchangeable Image File Format",
      "Global Positioning System",
      "Extensible Metadata Platform",
      "International Press Telecommunications Council",
      "International Color Consortium",
      "Start of Scan",
      "0th IFD is the main directory",
      "1st IFD, the second directory",
    ]) {
      expect(text).toContain(term);
    }
    const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    expect(page).toContain("Start");
    expect(page).toContain("JPEG File Interchange Format");
    expect(page).toContain("both claimed the same marker number");
    expect(segment("SOI").states["share-safe"].sub).toBe("Start of Image");
    expect(segment("EOI").states["share-safe"].sub).toBe("End of Image");
  });
});

describe("proportional sample bar matches real bytes (v0.5.4)", () => {
  it("slice sizes sum to the sample and match its segment stream", async () => {
    const { parseJpeg } = await import("../src/lib/jpeg");
    const bytes = new Uint8Array(
      readFileSync(join(ROOT, "tests/fixtures/sample.jpg")),
    );
    expect(bytes.length).toBe(SAMPLE_TOTAL_BYTES);
    expect(
      SAMPLE_SLICES.reduce((sum, slice) => sum + slice.bytes, 0),
    ).toBe(SAMPLE_TOTAL_BYTES);
    const byKind = new Map<string, number>();
    for (const seg of parseJpeg(bytes)) {
      byKind.set(seg.kind, (byKind.get(seg.kind) ?? 0) + (seg.end - seg.start));
    }
    const slice = (label: string) =>
      SAMPLE_SLICES.find((entry) => entry.label === label);
    expect(slice("SOI")?.bytes).toBe(byKind.get("soi"));
    expect(slice("APP0 JFIF")?.bytes).toBe(byKind.get("jfif"));
    expect(slice("APP1 XMP")?.bytes).toBe(byKind.get("xmp"));
    expect(slice("Comment")?.bytes).toBe(byKind.get("comment"));
    expect(slice("APP1 EXIF")?.bytes).toBe(byKind.get("exif"));
    expect(slice("Coding tables")?.bytes).toBe(byKind.get("other"));
    expect(slice("SOS scan")?.bytes).toBe(byKind.get("scan"));
    // No IPTC/ICC slice: the sample carries neither segment.
    expect(byKind.has("iptc")).toBe(false);
    expect(byKind.has("icc")).toBe(false);
  });

  it("per-preset kept bytes match real exports of the sample", async () => {
    const { keepSetForPreset } = await import("../src/lib/fields");
    const { buildExport, readMetadata } = await import(
      "../src/lib/metadata"
    );
    const bytes = new Uint8Array(
      readFileSync(join(ROOT, "tests/fixtures/sample.jpg")),
    );
    const loaded = await readMetadata(bytes, "jpeg");
    for (const preset of PRESETS) {
      const result = buildExport(
        bytes,
        "jpeg",
        loaded,
        keepSetForPreset(loaded.fields, preset),
        {},
      );
      expect(result.bytes.length).toBe(sampleResultBytes(preset));
    }
    const exif = SAMPLE_SLICES.find((entry) => entry.label === "APP1 EXIF");
    expect(exif?.keptBytes["share-safe"]).toBe(274);
    expect(exif?.keptBytes["strip-all"]).toBe(0);
    expect(sampleResultBytes("share-safe")).toBe(22262);
    expect(sampleResultBytes("strip-all")).toBe(21988);
    expect(sampleResultBytes("edit-only")).toBe(SAMPLE_TOTAL_BYTES);
  });

  it("bar markup: proportional flex, header zoom, text alternative", () => {
    const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    const css = readText(join(ROOT, "src/styles.css"));
    expect(page).toContain("flexGrow: slice.bytes");
    expect(page).toContain("Header zoom");
    expect(page).toContain("no IPTC or ICC segment");
    expect(page).toContain("aria-label={`Segment sizes");
    expect(css).toContain(".sample-bar-track {");
    expect(css).toContain("prefers-reduced-motion");
  });
});

describe("segment card detail panel (v0.5.6)", () => {
  it("one detail per segment card", async () => {
    const { ANATOMY_DETAILS } = await import("../src/lib/anatomy");
    expect(ANATOMY_DETAILS.map((d) => d.label)).toEqual(
      ANATOMY_SEGMENTS.map((b) => b.label),
    );
    for (const detail of ANATOMY_DETAILS) {
      expect(detail.fullName.length).toBeGreaterThan(3);
      expect(detail.definition.length).toBeGreaterThan(40);
      expect(detail.always.length).toBeGreaterThan(20);
      expect(detail.commonly.length).toBeGreaterThan(20);
      expect(detail.sampleNote.length).toBeGreaterThan(10);
    }
  });

  it("marker hex and identifiers match the parser constants", async () => {
    const { ANATOMY_DETAILS } = await import("../src/lib/anatomy");
    const { JPEG_MARKERS, SEGMENT_IDENTIFIERS } = await import(
      "../src/lib/jpeg"
    );
    const byLabel = new Map(ANATOMY_DETAILS.map((d) => [d.label, d]));
    expect(byLabel.get("SOI")?.marker).toBe(JPEG_MARKERS.soi);
    expect(byLabel.get("APP0 JFIF")?.marker).toBe(JPEG_MARKERS.app0);
    expect(byLabel.get("APP1 EXIF")?.marker).toBe(JPEG_MARKERS.app1);
    expect(byLabel.get("APP1 XMP")?.marker).toBe(JPEG_MARKERS.app1);
    expect(byLabel.get("APP13 IPTC")?.marker).toBe(JPEG_MARKERS.app13);
    expect(byLabel.get("APP2 ICC")?.marker).toBe(JPEG_MARKERS.app2);
    expect(byLabel.get("SOS scan")?.marker).toBe(JPEG_MARKERS.sos);
    expect(byLabel.get("EOI")?.marker).toBe(JPEG_MARKERS.eoi);
    // Panel shows NUL bytes as the two characters \0; converting
    // back must reproduce the exact identifier the parser matches.
    const actual = (label: string) =>
      byLabel.get(label)?.identifier?.replaceAll("\\0", "\0");
    expect(actual("APP0 JFIF")).toBe(SEGMENT_IDENTIFIERS.jfif);
    expect(actual("APP1 EXIF")).toBe(SEGMENT_IDENTIFIERS.exif);
    expect(actual("APP1 XMP")).toBe(SEGMENT_IDENTIFIERS.xmp);
    expect(actual("APP13 IPTC")).toBe(SEGMENT_IDENTIFIERS.iptc);
    expect(actual("APP2 ICC")).toBe(SEGMENT_IDENTIFIERS.icc);
    for (const label of ["SOI", "SOS scan", "EOI"]) {
      expect(byLabel.get(label)?.identifier).toBeNull();
    }
  });

  it("sample presence matches the slice data and fixture kinds", async () => {
    const { ANATOMY_DETAILS } = await import("../src/lib/anatomy");
    const { parseJpeg } = await import("../src/lib/jpeg");
    const bytes = new Uint8Array(
      readFileSync(join(ROOT, "tests/fixtures/sample.jpg")),
    );
    const kinds = new Set(parseJpeg(bytes).map((seg) => seg.kind));
    const sliceLabels = new Set(SAMPLE_SLICES.map((s) => s.label));
    for (const detail of ANATOMY_DETAILS) {
      if (sliceLabels.has(detail.label)) {
        expect(detail.inSample).toBe(true);
      }
    }
    const byLabel = new Map(ANATOMY_DETAILS.map((d) => [d.label, d]));
    // IPTC and ICC are absent from the sample and must say so.
    expect(kinds.has("iptc")).toBe(false);
    expect(kinds.has("icc")).toBe(false);
    expect(byLabel.get("APP13 IPTC")?.inSample).toBe(false);
    expect(byLabel.get("APP2 ICC")?.inSample).toBe(false);
    expect(byLabel.get("APP13 IPTC")?.sampleNote).toContain("Absent");
    expect(byLabel.get("APP2 ICC")?.sampleNote).toContain("Absent");
    // EOI rides inside the scan slice as its final bytes.
    expect(bytes.at(-2)).toBe(0xff);
    expect(bytes.at(-1)).toBe(0xd9);
    expect(byLabel.get("EOI")?.inSample).toBe(true);
  });

  it("preset outcomes agree with the diagram block tones", async () => {
    const { ANATOMY_DETAILS } = await import("../src/lib/anatomy");
    const keyword: Record<string, string[]> = {
      keep: ["Kept"],
      pixels: ["Kept"],
      rebuild: ["Rebuilt"],
      drop: ["Dropped", "Removed"],
      structural: ["Structural"],
      mixed: ["Rebuilt", "Kept"],
    };
    for (const detail of ANATOMY_DETAILS) {
      const block = segment(detail.label);
      for (const preset of PRESETS) {
        const outcome = detail.outcomes[preset];
        expect(outcome.length).toBeGreaterThan(15);
        const tone = block.states[preset].tone;
        expect(
          (keyword[tone] ?? []).some((word) => outcome.includes(word)),
          `${detail.label} ${preset} tone ${tone}: ${outcome}`,
        ).toBe(true);
      }
    }
  });

  it("cards are buttons in both variants; panel is a labelled region", () => {
    const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    const css = readText(join(ROOT, "src/styles.css"));
    expect(page).toContain('role: "button" as const');
    expect(page).toContain('"aria-expanded": selected === block.label');
    expect(page).toContain('"aria-controls": "anatomy-detail"');
    expect(page).toContain('id="anatomy-detail"');
    expect(page).toContain('role="region"');
    expect(page).toContain("Select a card for its marker bytes or pointer tag");
    expect(page).toContain("record.outcomes[preset]");
    // Both variants share cardProps for segment and IFD cards alike.
    expect(page).toContain("{...cardProps(ifd, selected, onToggle, onEscape)}");
    expect(page).toContain("{...cardProps(block, selected, onToggle, onEscape)}");
    expect(css).toContain(".anatomy-card.selected rect {");
    expect(css).toContain(".anatomy-card:focus-visible rect {");
    expect(css).toContain(".anatomy-detail-outcome {\n  min-height: calc(2lh);");
  });
});

describe("IFD card detail panel (v0.5.7)", () => {
  it("one detail per IFD card, covering both rows exactly once", async () => {
    const { ANATOMY_DETAILS, ANATOMY_IFD_DETAILS } = await import(
      "../src/lib/anatomy"
    );
    expect(ANATOMY_IFD_DETAILS.map((d) => d.label)).toEqual(
      ANATOMY_IFDS.map((b) => b.label),
    );
    const labels = [...ANATOMY_DETAILS, ...ANATOMY_IFD_DETAILS].map(
      (d) => d.label,
    );
    expect(new Set(labels).size).toBe(13);
    for (const detail of ANATOMY_IFD_DETAILS) {
      expect(detail.fullName.length).toBeGreaterThan(3);
      expect(detail.definition.length).toBeGreaterThan(40);
      expect(detail.reachedVia.length).toBeGreaterThan(20);
      expect(detail.structure.length).toBeGreaterThan(20);
      expect(detail.always.length).toBeGreaterThan(20);
      expect(detail.commonly.length).toBeGreaterThan(20);
    }
  });

  it("pointer tags match the tag-name table", async () => {
    const { ANATOMY_IFD_DETAILS } = await import("../src/lib/anatomy");
    const { TAG_NAMES } = await import("../src/lib/exif-tags");
    const byLabel = new Map(ANATOMY_IFD_DETAILS.map((d) => [d.label, d]));
    expect(byLabel.get("Exif IFD")?.pointerTag).toBe(0x8769);
    expect(byLabel.get("GPS IFD")?.pointerTag).toBe(0x8825);
    expect(byLabel.get("MakerNote")?.pointerTag).toBe(0x927c);
    expect(TAG_NAMES["0th"][0x8769]).toBe("ExifTag");
    expect(TAG_NAMES["0th"][0x8825]).toBe("GPSTag");
    expect(TAG_NAMES.Exif[0x927c]).toBe("MakerNote");
    // 0th and 1st IFD are reached by offset, not by tag.
    expect(byLabel.get("0th IFD")?.pointerTag).toBeNull();
    expect(byLabel.get("1st IFD")?.pointerTag).toBeNull();
    expect(byLabel.get("MakerNote")?.structure).toContain("internal-offset");
  });

  it("sample presence and tag counts match the fixture TIFF", async () => {
    const { ANATOMY_IFD_DETAILS } = await import("../src/lib/anatomy");
    const bytes = readFileSync(join(ROOT, "tests/fixtures/sample.jpg"));
    const exifAt = bytes.indexOf(Buffer.from("Exif\0\0", "latin1"));
    expect(exifAt).toBeGreaterThan(0);
    const tiff = exifAt + 6;
    const view = new DataView(bytes.buffer, bytes.byteOffset + tiff);
    const little = view.getUint8(0) === 0x49;
    const u16 = (o: number) => view.getUint16(o, little);
    const u32 = (o: number) => view.getUint32(o, little);
    const readIfd = (off: number) => {
      const count = u16(off);
      const tags = new Map<number, number>();
      for (let k = 0; k < count; k++) {
        const entry = off + 2 + k * 12;
        tags.set(u16(entry), u32(entry + 8));
      }
      return { count, tags, next: u32(off + 2 + count * 12) };
    };
    const zeroth = readIfd(u32(4));
    const exif = readIfd(zeroth.tags.get(0x8769) ?? 0);
    const gps = readIfd(zeroth.tags.get(0x8825) ?? 0);
    const first = readIfd(zeroth.next);
    const byLabel = new Map(ANATOMY_IFD_DETAILS.map((d) => [d.label, d]));
    const counts: Record<string, number> = {
      "0th IFD": zeroth.count,
      "Exif IFD": exif.count,
      "GPS IFD": gps.count,
      "1st IFD": first.count,
    };
    for (const [label, count] of Object.entries(counts)) {
      expect(byLabel.get(label)?.inSample).toBe(true);
      expect(byLabel.get(label)?.sampleNote).toContain(`${count} tags`);
    }
    // MakerNote tag present in the sample Exif IFD.
    expect(exif.tags.has(0x927c)).toBe(true);
    expect(byLabel.get("MakerNote")?.inSample).toBe(true);
    // Thumbnail pointers in the 1st IFD.
    expect(first.tags.has(0x0201)).toBe(true);
    expect(first.tags.has(0x0202)).toBe(true);
  });

  it("preset outcomes agree with the IFD block tones", async () => {
    const { ANATOMY_IFD_DETAILS } = await import("../src/lib/anatomy");
    const keyword: Record<string, string[]> = {
      keep: ["Kept"],
      drop: ["Dropped", "Removed"],
      mixed: ["Rebuilt", "Kept"],
    };
    for (const detail of ANATOMY_IFD_DETAILS) {
      const block = ifd(detail.label);
      for (const preset of PRESETS) {
        const outcome = detail.outcomes[preset];
        expect(outcome.length).toBeGreaterThan(15);
        const tone = block.states[preset].tone;
        expect(
          (keyword[tone] ?? []).some((word) => outcome.includes(word)),
          `${detail.label} ${preset} tone ${tone}: ${outcome}`,
        ).toBe(true);
      }
    }
  });
});
