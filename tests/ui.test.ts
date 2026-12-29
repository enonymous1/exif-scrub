import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PRESET_DESCRIPTIONS,
  groupRemovalSummary,
  type MetaField,
  type Preset,
} from "../src/lib/fields";
import { shouldShowExportBar, type ExportBarState } from "../src/lib/ui";

function field(id: string, extra: Partial<MetaField> = {}): MetaField {
  return {
    id,
    group: "Other metadata",
    name: id,
    label: id,
    value: "x",
    risk: "medium",
    riskReason: "",
    removal: { kind: "exif-tag", ifd: "0th", tag: 1 },
    ...extra,
  };
}

describe("preset descriptions (judgment call 3)", () => {
  it("covers every preset including custom, in plain language", () => {
    const presets: Preset[] = ["share-safe", "strip-all", "edit-only", "custom"];
    for (const preset of presets) {
      const text = PRESET_DESCRIPTIONS[preset];
      expect(text.length).toBeGreaterThan(20);
      expect(text.endsWith(".")).toBe(true);
    }
  });

  it("share-safe says what goes and what stays", () => {
    expect(PRESET_DESCRIPTIONS["share-safe"]).toContain("removes");
    expect(PRESET_DESCRIPTIONS["share-safe"]).toContain("keeps camera settings");
  });

  it("strip-all warns that copyright goes too", () => {
    expect(PRESET_DESCRIPTIONS["strip-all"]).toContain("copyright");
  });
});

describe("group removal summaries (judgment call 2)", () => {
  const fields = [field("a"), field("b"), field("c")];

  it("counts removed against the displayed rows", () => {
    const keep = new Set(["a"]);
    const summary = groupRemovalSummary(fields, (f) => keep.has(f.id));
    expect(summary).toEqual({ removed: 2, total: 3, label: "2 of 3 removed" });
  });

  it("edit-only reads 0 removed, strip-all reads all removed", () => {
    expect(groupRemovalSummary(fields, () => true).label).toBe("0 of 3 removed");
    expect(groupRemovalSummary(fields, () => false).label).toBe("3 of 3 removed");
  });

  it("empty group is 0 of 0", () => {
    expect(groupRemovalSummary([], () => true).label).toBe("0 of 0 removed");
  });
});

describe("sticky export bar visibility (judgment call 1)", () => {
  const base: ExportBarState = {
    loaded: true,
    exportable: true,
    toolView: true,
    exportCardVisible: false,
  };

  it("shows when loaded, exportable, on the tool, card scrolled away", () => {
    expect(shouldShowExportBar(base)).toBe(true);
  });

  it("hides while the real export card is on screen (no duplicate CTA)", () => {
    expect(shouldShowExportBar({ ...base, exportCardVisible: true })).toBe(false);
  });

  it("hides with no photo, on read-only formats, and on history", () => {
    expect(shouldShowExportBar({ ...base, loaded: false })).toBe(false);
    expect(shouldShowExportBar({ ...base, exportable: false })).toBe(false);
    expect(shouldShowExportBar({ ...base, toolView: false })).toBe(false);
  });
});

describe("layout spacing and sticky footer (v0.3.1)", () => {
  const css = readFileSync(join(__dirname, "..", "src", "styles.css"), "utf8");
  const app = readFileSync(join(__dirname, "..", "src", "App.tsx"), "utf8");

  it("tool and history wrappers carry the column gap rhythm", () => {
    expect(css).toMatch(/\.view-stack \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*gap: 1\.25rem;/s);
    expect(app).toContain('className="view-stack" hidden={view !== "tool"}');
    expect(app).toContain('className="view-stack" hidden={view !== "history"}');
  });

  it("hidden still wins over the flex wrapper", () => {
    expect(css).toMatch(/\[hidden\] \{[^}]*display: none !important;/s);
  });

  it("footer sticks to the viewport bottom on short pages", () => {
    expect(css).toMatch(/\.app \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*min-height: 100dvh;/s);
    expect(css).toMatch(/\.main \{[^}]*flex: 1;[^}]*width: 100%;/s);
  });
});
