import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readText } from "./helpers";
import {
  BASICS_CATEGORIES,
  COMPARISON,
  DEVICE_VIEW_STEPS,
  CONCERN_TAGS,
  CONCERNS,
  FAILURE_CONSEQUENCES,
  FORMAT_COMPRESSIONS,
  FORMATS,
  formatSupportFooter,
  GOOD_USE_TAGS,
  GOOD_USES,
  SOURCES,
  STRATA_BANDS,
  TIMELINE,
  TIMELINE_CATEGORIES,
  TIMELINE_ERAS,
  TIMELINE_FORMAT_MARKERS,
  timelineByEra,
  timelineRowsByEra,
  WARTS,
} from "../src/lib/history";
import { hashForView, parseRoute } from "../src/lib/route";
import { ANATOMY_IFDS, SAMPLE_SLICES } from "../src/lib/anatomy";
import {
  ALL_FORMAT_ORDER,
  FORMAT_LABELS,
  FORMAT_ORDER,
  MATRIX_ROWS,
  SUPPORT_ACTIONS,
  supportFor,
} from "../src/lib/format";
import { classifyField, GROUP_ORDER, keepSetForPreset, type MetaField } from "../src/lib/fields";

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

  it("era grouping covers all 13 entries exactly once, in range", () => {
    const grouped = timelineByEra();
    expect(grouped.map((group) => group.era.label)).toEqual([
      "1980s and 1990s: containers and cameras",
      "2000s: layers and phones",
      "2010s: consequences",
      "2020s: provenance",
    ]);
    const flat = grouped.flatMap((group) => group.entries);
    expect(flat).toHaveLength(13);
    expect(flat).toEqual(TIMELINE);
    for (const { era, entries } of grouped) {
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.year).toBeGreaterThanOrEqual(era.fromYear);
        expect(entry.year).toBeLessThanOrEqual(era.toYear);
      }
    }
    expect(TIMELINE_ERAS).toHaveLength(4);
  });

  it("format markers derive from FORMATS, interleaved after same-year entries", () => {
    expect(TIMELINE_FORMAT_MARKERS).toHaveLength(7);
    expect(TIMELINE_FORMAT_MARKERS.map((m) => m.format).sort()).toEqual(
      FORMATS.map((e) => e.format).sort(),
    );
    for (const marker of TIMELINE_FORMAT_MARKERS) {
      const card = FORMATS.find((e) => e.format === marker.format)!;
      expect(marker.year).toBe(card.year);
      expect(marker.label).toBe(FORMAT_LABELS[marker.format]);
      expect(marker.text).toBe(
        `${card.year} \u00b7 ${FORMAT_LABELS[marker.format]} arrives (file format).`,
      );
      expect(marker.buttonLabel).toBe(
        `${FORMAT_LABELS[marker.format]} details in The file formats`,
      );
      // No carrier, compression, or privacy claim in marker copy.
      expect(`${marker.text} ${marker.buttonLabel}`).not.toMatch(
        /chunk|segment|offset|GPS|privacy|lossy|lossless|palette|container/i,
      );
    }
    expect(new Set(TIMELINE_FORMAT_MARKERS.map((m) => m.buttonLabel)).size).toBe(7);
    const grouped = timelineRowsByEra();
    const rows = grouped.flatMap((g) => g.rows);
    expect(rows.filter((row) => row.kind === "entry")).toHaveLength(13);
    expect(rows.filter((row) => row.kind === "format")).toHaveLength(7);
    for (const { era, rows: eraRows } of grouped) {
      const years = eraRows.map((row) => row.year);
      expect(years).toEqual([...years].sort((a, b) => a - b));
      for (const row of eraRows) {
        expect(row.year).toBeGreaterThanOrEqual(era.fromYear);
        expect(row.year).toBeLessThanOrEqual(era.toYear);
      }
    }
    expect(TIMELINE_ERAS[0]!.fromYear).toBe(1980);
    // Same-year rule: 2010 and 2019 markers follow that year's entries.
    for (const year of [2010, 2019]) {
      const sameYear = rows.filter((row) => row.year === year);
      expect(sameYear[sameYear.length - 1]!.kind).toBe("format");
      expect(sameYear.slice(0, -1).every((row) => row.kind === "entry")).toBe(true);
    }
    const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    expect(page).toContain("seven photo file formats this tool reads");
    expect(page).toContain('jumpToSection("history-formats")');
    expect(page).toContain('id="history-formats"');
    const css = readText(join(ROOT, "src/styles.css"));
    const markerCss = css.slice(
      css.indexOf(".timeline-format-marker"),
      css.indexOf(".source-refs {"),
    );
    expect(markerCss).not.toMatch(/--cat-|--tone-|--risk-/);
  });

  it("every entry has a known category; all three are used", () => {
    const known = new Set(TIMELINE_CATEGORIES.map((category) => category.id));
    const counts = new Map<string, number>();
    for (const entry of TIMELINE) {
      expect(known.has(entry.category), entry.title).toBe(true);
      counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1);
    }
    expect(counts.get("exif")).toBe(8);
    expect(counts.get("layer")).toBe(3);
    expect(counts.get("practice")).toBe(2);
  });

  it("legend, era headings, and SR category names render", () => {
    const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    expect(page).toContain('aria-label="Timeline entry categories"');
    expect(page).toContain("TIMELINE_CATEGORIES.map");
    expect(page).toContain('<h3 className="timeline-era-label">');
    expect(page).toContain("visually-hidden");
    const css = readText(join(ROOT, "src/styles.css"));
    // Category hues must not reuse the anatomy tone tokens.
    for (const token of ["--cat-exif", "--cat-layer", "--cat-practice"]) {
      expect(css).toContain(token);
    }
    expect(css).not.toMatch(/\.timeline-node-(exif|layer|practice) \{[^}]*--tone-/);
  });

  it("every entry cites known sources; every source is https and cited", () => {
    const known = new Set(SOURCES.map((source) => source.id));
    const cited = new Set<string>();
    const groups = [TIMELINE, COMPARISON, WARTS, GOOD_USES, CONCERNS, DEVICE_VIEW_STEPS, FORMATS];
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

describe("strata stack (v0.5.8)", () => {
  it("band set matches COMPARISON; file bands keep table order", () => {
    expect(new Set(STRATA_BANDS.map((band) => band.name))).toEqual(
      new Set(COMPARISON.map((row) => row.name)),
    );
    expect(STRATA_BANDS).toHaveLength(COMPARISON.length);
    const fileNames = STRATA_BANDS.filter((b) => b.placement === "file").map((b) => b.name);
    expect(fileNames).toEqual(["EXIF", "IPTC", "XMP", "ICC profile"]);
    expect(fileNames).toEqual(
      COMPARISON.map((row) => row.name).filter((name) => fileNames.includes(name)),
    );
    expect(STRATA_BANDS.filter((b) => b.placement === "seal").map((b) => b.name)).toEqual([
      "C2PA Content Credentials",
    ]);
    expect(STRATA_BANDS.filter((b) => b.placement === "detached").map((b) => b.name)).toEqual([
      "PNG text chunks",
    ]);
    // Only the seal band's table row is signed.
    for (const band of STRATA_BANDS) {
      const row = COMPARISON.find((entry) => entry.name === band.name);
      expect(row, band.name).toBeTruthy();
      expect(row?.signed.startsWith("Yes"), band.name).toBe(band.placement === "seal");
      expect(band.role.length, band.name).toBeGreaterThan(15);
    }
  });

  it("accuracy caveats are present in band copy and caption", () => {
    const byName = new Map(STRATA_BANDS.map((band) => [band.name, band.role]));
    expect(byName.get("C2PA Content Credentials")).toContain("JUMBF box");
    expect(byName.get("C2PA Content Credentials")).toContain("signed over the content");
    // Short enough that the seal band stays one line on desktop
    // like every other band (it wrapped Signed to a second line
    // at the original 84 characters).
    expect(byName.get("C2PA Content Credentials")?.length).toBeLessThan(70);
    expect(byName.get("ICC profile")).toContain("not a claim about the scene");
    // Band copy names the chunk types; the detached container
    // label carries the "in PNG files instead" caveat, so the
    // band must not repeat it.
    expect(byName.get("PNG text chunks")).toContain("tEXt");
    expect(byName.get("PNG text chunks")).toContain("zTXt");
    expect(byName.get("PNG text chunks")).toContain("iTXt");
    expect(byName.get("PNG text chunks")).toContain("eXIf");
    expect(byName.get("PNG text chunks")).not.toContain("instead");
    const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    expect(page).toContain("In PNG files instead");
    expect(page).toContain("GPS written here and here: scrubbing one leaves the other.");
    expect(page).toContain("No single file carries all six layers");
    expect(page).toContain("carries EXIF and XMP only");
    expect(page).toContain("One photo file, several layers at once");
    // Caption sample claim tied to the measured slice data: the
    // sample stream has EXIF and XMP slices, no IPTC or ICC.
    const labels = SAMPLE_SLICES.map((slice) => slice.label);
    expect(labels).toContain("APP1 EXIF");
    expect(labels).toContain("APP1 XMP");
    expect(labels.some((label) => label.includes("IPTC"))).toBe(false);
    expect(labels.some((label) => label.includes("ICC"))).toBe(false);
  });

  it("strata CSS uses no anatomy tone or timeline category tokens", () => {
    const css = readText(join(ROOT, "src/styles.css"));
    const strataCss = [...css.matchAll(/\.strata[^{]*\{[^}]*\}/g)]
      .map((match) => match[0])
      .join("\n");
    expect(strataCss.length).toBeGreaterThan(500);
    expect(strataCss).not.toMatch(/--tone-|--cat-|--risk-/);
    // The GPS duplication rail is dashed slate structure.
    expect(strataCss).toContain(".strata-rail");
    expect(strataCss).toContain("border-left: 3px dashed var(--muted)");
    // The rail itself reaches the duplication note (bottom tick
    // is the elbow); the note carries no stub of its own, which
    // read as stray dashes disconnected from the rail.
    expect(strataCss).toContain(".strata-rail-tick");
    expect(strataCss).not.toContain(".strata-duplication::before");
    // Full-width text: no width cap on the figure or its caption.
    expect(strataCss).not.toMatch(/max-width/);
  });
});

describe("what failed card grid (v0.5.9)", () => {
  it("eight cards, closed consequence set, one response each", () => {
    expect(WARTS).toHaveLength(8);
    const known = new Set<string>(FAILURE_CONSEQUENCES);
    const glyphs = new Set<string>();
    for (const wart of WARTS) {
      expect(known.has(wart.consequence), wart.title).toBe(true);
      expect(wart.response.length, wart.title).toBeGreaterThan(20);
      expect(wart.response, wart.title).toMatch(
        /Share-safe|Strip everything|Custom|Edit-only|verification panel|tool warns/,
      );
      // Response extracted, not repeated in the body.
      expect(wart.body, wart.title).not.toContain(wart.response);
      glyphs.add(wart.glyph);
    }
    expect(glyphs.size).toBe(8);
    const counts = new Map<string, number>();
    for (const wart of WARTS) counts.set(wart.consequence, (counts.get(wart.consequence) ?? 0) + 1);
    expect(counts.get("Leak")).toBe(2);
    expect(counts.get("Wrong display")).toBe(2);
    expect(counts.get("Lost credit")).toBe(2);
    expect(counts.get("Forgeable")).toBe(1);
    expect(counts.get("Stale copy")).toBe(1);
  });

  it("date chips only on the two dated entries", () => {
    const chipped = WARTS.filter((wart) => wart.dateChip);
    expect(chipped.map((wart) => wart.dateChip)).toEqual([
      "Fixed in Exif 2.31, 2016",
      "Fixed in Exif 3.0, 2023",
    ]);
  });

  it("response lines match shipped preset behavior", () => {
    const byGlyph = new Map(WARTS.map((wart) => [wart.glyph, wart]));
    const ifd = (label: string) => ANATOMY_IFDS.find((block) => block.label === label);
    // MakerNote and thumbnail: Share-safe drops, Edit-only keeps.
    expect(ifd("MakerNote")?.states["share-safe"].tone).toBe("drop");
    expect(ifd("MakerNote")?.states["edit-only"].tone).toBe("keep");
    expect(byGlyph.get("blob")?.response).toContain("Share-safe removes the whole MakerNote");
    expect(ifd("1st IFD")?.states["share-safe"].sub).toContain("thumbnail removed");
    expect(byGlyph.get("thumbnail")?.response).toContain("drops the 1st IFD thumbnail");
    // Orientation is low risk, so Share-safe keeps it; the tool
    // warns on removal (copy present in App).
    expect(classifyField("Orientation", "Exposure & image").risk).toBe("low");
    const app = readText(join(ROOT, "src/App.tsx"));
    expect(app).toContain("Orientation is marked for removal");
    expect(byGlyph.get("rotate")?.response).toContain("warns before you remove it");
    // Timestamps medium: Share-safe removes, Edit-only keeps.
    expect(classifyField("DateTimeOriginal", "Dates & software").risk).toBe("medium");
    // Attribution vs location under presets, via the real keep set:
    // Share-safe drops both, Edit-only keeps both, and a Custom
    // keep set can keep Artist while dropping GPS.
    const field = (id: string, name: string, group: string): MetaField => ({
      id,
      group,
      name,
      label: name,
      value: "x",
      risk: classifyField(name, group).risk,
      riskReason: "",
      removal: { kind: "exif-tag", ifd: "0th", tag: 0 },
    });
    const fields = [
      field("artist", "Artist", "Description & rights"),
      field("gps", "GPSLatitude", "Location (GPS)"),
      field("orientation", "Orientation", "Exposure & image"),
    ];
    const shareSafe = keepSetForPreset(fields, "share-safe");
    expect(shareSafe.has("artist")).toBe(false);
    expect(shareSafe.has("gps")).toBe(false);
    expect(shareSafe.has("orientation")).toBe(true);
    const editOnly = keepSetForPreset(fields, "edit-only");
    expect(editOnly.has("artist")).toBe(true);
    expect(byGlyph.get("rights")?.response).toContain("Edit-only and Custom keep attribution");
    expect(byGlyph.get("text")?.response).toContain("Custom or Edit-only keeps credit");
  });

  it("card CSS: grid, anchored response, no borrowed color tokens", () => {
    const css = readText(join(ROOT, "src/styles.css"));
    const cardCss = [...css.matchAll(/\.catalog[^{]*\{[^}]*\}/g)]
      .map((match) => match[0])
      .join("\n");
    expect(cardCss.length).toBeGreaterThan(500);
    expect(cardCss).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(cardCss).toContain("margin-top: auto !important");
    expect(cardCss).not.toMatch(/--tone-|--cat-|--risk-/);
    expect(cardCss).not.toMatch(/max-width/);
    const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    // One shared shell for both catalogs: parity is structural.
    expect(page).toContain("<CatalogCards");
    expect(page).toContain("tag: wart.consequence");
    expect(page).toContain("tag: use.benefit");
    expect(page).not.toContain("NoteList");
    expect(page).not.toContain("failure-");
    expect(page).toContain('aria-hidden="true"');
  });
});

describe("good uses card grid (v0.5.10)", () => {
  it("six cards, closed benefit set, one footer each, glyphs unique", () => {
    expect(GOOD_USES).toHaveLength(6);
    const known = new Set<string>(GOOD_USE_TAGS);
    const glyphs = new Set<string>();
    for (const use of GOOD_USES) {
      expect(known.has(use.benefit), use.title).toBe(true);
      expect(use.footer.length, use.title).toBeGreaterThan(20);
      // Footer extracted, not repeated in the body.
      expect(use.body, use.title).not.toContain(use.footer);
      expect(use.sourceIds.length, use.title).toBeGreaterThan(0);
      glyphs.add(use.glyph);
    }
    expect(glyphs.size).toBe(6);
    // Every benefit tag is used exactly once; no consequence
    // tag leaks into the benefit set.
    expect(GOOD_USES.map((use) => use.benefit).sort()).toEqual(
      [...GOOD_USE_TAGS].sort(),
    );
    for (const tag of GOOD_USE_TAGS) {
      expect(FAILURE_CONSEQUENCES).not.toContain(tag);
    }
    // Glyph keys do not collide with the failure glyphs.
    for (const wart of WARTS) expect(glyphs.has(wart.glyph)).toBe(false);
  });

  it("footer tool ties match shipped behavior", () => {
    const byGlyph = new Map(GOOD_USES.map((use) => [use.glyph, use]));
    // Exposure settings low risk, serials high risk, via the
    // real classifier and keep set.
    expect(classifyField("FNumber", "Exposure & image").risk).toBe("low");
    expect(classifyField("BodySerialNumber", "Camera & lens").risk).toBe("high");
    const field = (id: string, name: string, group: string): MetaField => ({
      id,
      group,
      name,
      label: name,
      value: "x",
      risk: classifyField(name, group).risk,
      riskReason: "",
      removal: { kind: "exif-tag", ifd: "0th", tag: 0 },
    });
    const shareSafe = keepSetForPreset(
      [
        field("fnumber", "FNumber", "Exposure & image"),
        field("serial", "BodySerialNumber", "Camera & lens"),
        field("gps", "GPSLatitude", "Location (GPS)"),
      ],
      "share-safe",
    );
    expect(shareSafe.has("fnumber")).toBe(true);
    expect(shareSafe.has("serial")).toBe(false);
    expect(shareSafe.has("gps")).toBe(false);
    expect(byGlyph.get("aperture")?.footer).toContain(
      "Share-safe keeps them while removing location",
    );
    expect(byGlyph.get("recovery")?.footer).toContain(
      "Share-safe removes them from shared copies",
    );
    // Entries with no tool tie state the practice plainly and
    // invent no preset or feature claim.
    for (const glyph of ["archive", "news", "seal", "records"]) {
      expect(byGlyph.get(glyph)?.footer, glyph).not.toMatch(
        /Share-safe|Strip everything|Custom|Edit-only|this tool/,
      );
    }
  });
});

describe("privacy concerns card grid (v0.5.11)", () => {
  it("nine cards, closed tag set, glyphs unique across catalogs", () => {
    expect(CONCERNS).toHaveLength(9);
    const known = new Set<string>(CONCERN_TAGS);
    const glyphs = new Set<string>();
    for (const concern of CONCERNS) {
      expect(known.has(concern.risk), concern.title).toBe(true);
      expect(concern.mitigation.length, concern.title).toBeGreaterThan(20);
      expect(concern.mitigation, concern.title).toMatch(
        /Share-safe|Strip everything|Custom|Edit-only|strip-all/,
      );
      // Tier prefix lives in the tag, not duplicated in footer.
      expect(concern.mitigation, concern.title).not.toMatch(
        /^(High|Medium|Low) risk:/,
      );
      expect(concern.body, concern.title).not.toContain(concern.mitigation);
      glyphs.add(concern.glyph);
    }
    expect(glyphs.size).toBe(9);
    const counts = new Map<string, number>();
    for (const concern of CONCERNS)
      counts.set(concern.risk, (counts.get(concern.risk) ?? 0) + 1);
    expect(counts.get("High risk")).toBe(5);
    expect(counts.get("Medium risk")).toBe(2);
    expect(counts.get("Medium to high risk")).toBe(1);
    expect(counts.get("Every risk above")).toBe(1);
    // Glyph keys collide with neither sibling catalog.
    for (const wart of WARTS) expect(glyphs.has(wart.glyph)).toBe(false);
    for (const use of GOOD_USES) expect(glyphs.has(use.glyph)).toBe(false);
  });

  it("exactly one wide card, the children capstone, last", () => {
    const wide = CONCERNS.filter((concern) => concern.wide);
    expect(wide).toHaveLength(1);
    expect(wide[0]!.title).toBe("Children and school locations");
    expect(CONCERNS[CONCERNS.length - 1]).toBe(wide[0]);
    expect(wide[0]!.risk).toBe("Every risk above");
    expect(wide[0]!.glyph).toBe("shield");
    // Stronger recommendation, no invented tier word in footer.
    expect(wide[0]!.mitigation).toContain("Strip everything");
    expect(wide[0]!.mitigation).not.toMatch(/(High|Medium|Low) risk/);
  });

  it("tier tags match the real classifier", () => {
    const byGlyph = new Map(CONCERNS.map((concern) => [concern.glyph, concern]));
    const high: [string, string, string][] = [
      ["pin-cluster", "GPSLatitude", "Location (GPS)"],
      ["linked-tags", "BodySerialNumber", "Camera & identity"],
      ["name-tag", "Artist", "Camera & identity"],
      ["crop-frame", "Thumbnail", "Other metadata"],
      ["hidden-copy", "MakerNote", "Camera & identity"],
    ];
    for (const [glyph, name, group] of high) {
      expect(classifyField(name, group).risk, name).toBe("high");
      expect(byGlyph.get(glyph)?.risk, glyph).toBe("High risk");
    }
    expect(classifyField("DateTimeOriginal", "Dates & software").risk).toBe("medium");
    expect(byGlyph.get("calendar")?.risk).toBe("Medium risk");
    expect(classifyField("UserComment", "Description & rights").risk).toBe("medium");
    expect(byGlyph.get("prompt")?.risk).toBe("Medium risk");
    // XMP mixed, asserted both ways: document IDs and mirrored
    // GPS classify high, unrecognized history fields medium.
    expect(classifyField("DocumentID", "XMP").risk).toBe("high");
    expect(classifyField("GPSLatitude", "XMP").risk).toBe("high");
    expect(classifyField("History", "XMP").risk).toBe("medium");
    expect(byGlyph.get("history-path")?.risk).toBe("Medium to high risk");
  });

  it("shared shell, wide span rule, token ban unchanged", () => {
    const css = readText(join(ROOT, "src/styles.css"));
    const cardCss = [...css.matchAll(/\.catalog[^{]*\{[^}]*\}/g)]
      .map((match) => match[0])
      .join("\n");
    expect(cardCss).toContain(".catalog-card-wide");
    expect(cardCss).toContain("grid-column: 1 / -1");
    // Footer anchoring applies to all nine cards via the shell.
    expect(cardCss).toContain("margin-top: auto !important");
    expect(cardCss).not.toMatch(/--tone-|--cat-|--risk-/);
    expect(cardCss).not.toMatch(/max-width/);
    const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    expect(page).toContain("tag: concern.risk");
    expect(page).toContain("footer: concern.mitigation");
    expect(page).toContain("wide: concern.wide");
    expect(page).toContain("catalog-card-wide");
    expect(page).not.toContain("note-list");
    expect(css).not.toContain(".note-list");
  });
});

describe("the basics (v0.6.1)", () => {
  it("category rows are the real display groups, risks backed by classifier", () => {
    expect(BASICS_CATEGORIES.map((row) => row.group)).toEqual(
      GROUP_ORDER.filter((group) => group !== "File"),
    );
    for (const row of BASICS_CATEGORIES) {
      expect(row.plain.length, row.group).toBeGreaterThan(10);
      expect(row.examples.length, row.group).toBeGreaterThan(10);
      expect(row.representatives.length, row.group).toBeGreaterThan(0);
      for (const rep of row.representatives) {
        expect(classifyField(rep.name, row.group).risk, `${row.group} ${rep.name}`).toBe(rep.risk);
      }
      // Mixed wording only where representatives actually mix.
      const risks = new Set(row.representatives.map((rep) => rep.risk));
      if (risks.size > 1) expect(row.risk, row.group).toMatch(/to high|higher/);
    }
    // The honest extras a thin primer omits stay named.
    const all = BASICS_CATEGORIES.map((row) => `${row.group} ${row.examples}`).join("\n");
    for (const term of ["MakerNote", "serial", "second copy of GPS", "Byline", "before any crop"]) {
      expect(all).toContain(term);
    }
  });

  it("device steps cover four platforms with vendor sources and caveats", () => {
    expect(DEVICE_VIEW_STEPS.map((device) => device.platform)).toEqual([
      "Windows",
      "macOS",
      "iPhone",
      "Android",
    ]);
    const byPlatform = new Map(DEVICE_VIEW_STEPS.map((d) => [d.platform, d]));
    expect(byPlatform.get("Windows")?.steps).toContain("Details tab");
    expect(byPlatform.get("macOS")?.steps).toContain("Show Inspector");
    expect(byPlatform.get("macOS")?.steps).toContain("More info");
    expect(byPlatform.get("macOS")?.shows).toContain("fraction");
    expect(byPlatform.get("iPhone")?.steps).toContain("swipe up");
    expect(byPlatform.get("Android")?.steps).toContain("More");
    expect(byPlatform.get("Android")?.steps).toContain("Details");
    expect(byPlatform.get("Android")?.shows).toContain("vary by maker");
    for (const device of DEVICE_VIEW_STEPS) {
      expect(device.sourceIds.length, device.platform).toBeGreaterThan(0);
      expect(device.shows.length, device.platform).toBeGreaterThan(30);
    }
    const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    expect(page).toContain("Exchangeable Image File Format");
    expect(page).toContain("checked against vendor documentation");
    expect(page).toContain("2026-12-30");
    expect(page).toContain("menus vary by version");
    expect(page).toContain('jumpToSection("history-privacy")');
    expect(page).toContain('jumpToSection("history-good")');
    // Ninth chip, first in the bar, section before the timeline.
    expect(page).toContain('{ id: "history-basics", label: "The basics" }');
    expect(page.indexOf("history-basics")).toBeLessThan(page.indexOf("history-timeline"));
    expect(page.indexOf("<BasicsSection />")).toBeLessThan(page.indexOf("<TimelineSection />"));
  });

  it("basics CSS: no borrowed tokens, no width cap, device grid stacks", () => {
    const css = readText(join(ROOT, "src/styles.css"));
    const basicsCss = [...css.matchAll(/\.basics[^{]*\{[^}]*\}/g)]
      .map((match) => match[0])
      .join("\n");
    expect(basicsCss.length).toBeGreaterThan(300);
    expect(basicsCss).not.toMatch(/--tone-|--cat-|--risk-/);
    expect(basicsCss).not.toMatch(/max-width/);
    expect(basicsCss).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
  });
});

describe("the file formats (v0.6.4)", () => {
  it("one entry per supported format, exactly once", () => {
    expect(FORMATS).toHaveLength(7);
    expect(new Set(FORMATS.map((e) => e.format))).toEqual(new Set(FORMAT_ORDER));
  });

  it("footer equals the supportFor derivation, clause states no level", () => {
    for (const entry of FORMATS) {
      expect(formatSupportFooter(entry)).toBe(
        `In exif-scrub: ${FORMAT_LABELS[entry.format]} is ${SUPPORT_ACTIONS[supportFor(entry.format)]}. ${entry.clause}`,
      );
      expect(entry.clause, entry.format).not.toMatch(
        /view only|view and strip|view, edit|read-only|strip-only/,
      );
      expect(entry.body, entry.format).not.toMatch(/view only|view and strip/);
    }
    // JPEG wide card points at Anatomy instead of repeating it.
    const jpeg = FORMATS.find((e) => e.format === "jpeg")!;
    expect(jpeg.clause).toContain("Anatomy");
  });

  it("closed compression tags, year chips in range, one wide JPEG", () => {
    const known = new Set<string>(FORMAT_COMPRESSIONS);
    for (const entry of FORMATS) {
      expect(known.has(entry.compression), entry.format).toBe(true);
      expect(entry.year, entry.format).toBeGreaterThanOrEqual(1980);
      expect(entry.year, entry.format).toBeLessThanOrEqual(2026);
      expect(entry.dateChip, entry.format).toContain(String(entry.year));
      expect(entry.browser, entry.format).toMatch(/^Browsers: /);
      expect(entry.carrier.length, entry.format).toBeGreaterThan(10);
    }
    const wide = FORMATS.filter((e) => e.wide);
    expect(wide).toHaveLength(1);
    expect(wide[0]!.format).toBe("jpeg");
    expect(FORMATS[0]).toBe(wide[0]);
  });

  it("carrier layers exist in COMPARISON; glyphs unique across catalogs", () => {
    const layerNames = new Set(COMPARISON.map((row) => row.name));
    const glyphs = new Set<string>();
    for (const entry of FORMATS) {
      expect(entry.layers.length, entry.format).toBeGreaterThan(0);
      for (const layer of entry.layers) {
        expect(layerNames.has(layer), `${entry.format} layer ${layer}`).toBe(true);
      }
      glyphs.add(entry.glyph);
    }
    expect(glyphs.size).toBe(7);
    for (const item of [...WARTS, ...GOOD_USES, ...CONCERNS]) {
      expect(glyphs.has(item.glyph), item.glyph).toBe(false);
    }
  });

  it("matrix rows derive from supportFor, one row per format", () => {
    expect(MATRIX_ROWS.map((row) => row.format)).toEqual(ALL_FORMAT_ORDER);
    for (const row of MATRIX_ROWS) {
      expect(row.support).toBe(supportFor(row.format));
      expect(row.edit).toBe(row.support === "full" ? "Yes" : "No");
      if (row.support === "read-only") expect(row.exportText).toBe("Read-only");
      if (row.support === "full") expect(row.exportText).toBe("Lossless, per-field");
    }
    const app = readText(join(ROOT, "src/App.tsx"));
    expect(app).toContain("MATRIX_ROWS.map");
    expect(app).not.toContain("HEIC / AVIF / TIFF");
    // Pointer lines: matrix note and read-only state.
    expect(app.match(/The file formats/g)).toHaveLength(2);
    expect(app).toContain('href="#/history"');
  });

  it("section sits after Layers, before What failed, neutral tokens", () => {
    const page = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    const layers = page.indexOf('id="history-alternatives"');
    const formats = page.indexOf('id="history-formats"');
    const warts = page.indexOf('id="history-warts"');
    expect(layers).toBeGreaterThan(-1);
    expect(formats).toBeGreaterThan(layers);
    expect(warts).toBeGreaterThan(formats);
    expect(page).toContain("footer: formatSupportFooter(entry)");
    expect(page).toContain("checked against MDN 2026-12-31");
    const css = readText(join(ROOT, "src/styles.css"));
    const cardCss = [...css.matchAll(/\.catalog[^{]*\{[^}]*\}/g)]
      .map((m) => m[0])
      .join("\n");
    expect(cardCss).toContain(".catalog-detail");
    expect(cardCss).not.toMatch(/--tone-|--cat-|--risk-/);
    expect(cardCss).not.toMatch(/max-width/);
  });
});
