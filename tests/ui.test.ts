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

describe("nav, brand link, and clear (v0.3.2)", () => {
  const app = readFileSync(join(__dirname, "..", "src", "App.tsx"), "utf8");
  const css = readFileSync(join(__dirname, "..", "src", "styles.css"), "utf8");

  it("top nav has no GitHub link; footer Source remains", () => {
    expect(app).not.toContain('className="topbar-link"');
    expect(css).not.toContain(".topbar-link");
    expect(app).toContain("Source");
    expect(app).toContain('href="https://github.com/enonymous1/exif-scrub"');
  });

  it("brand links home with a relative href and accessible name", () => {
    expect(app).toContain(
      '<a className="brand-link" href="./" aria-label="exif-scrub home">',
    );
    expect(css).toMatch(/\.brand-link \{[^}]*display: flex;/s);
  });

  it("clear button shows when loaded and resets to empty state", () => {
    expect(app).toContain("{loaded && (");
    expect(app).toContain("Clear photo");
    expect(app).toContain("onClick={clearPhoto}");
    expect(app).toContain("URL.revokeObjectURL(previewUrlRef.current)");
    expect(app).toContain('setStatus("Photo cleared. Nothing is loaded.")');
    expect(app).toContain("chooseButtonRef.current?.focus()");
  });

  it("dependency versions match the Dependabot PR #2 set", () => {
    const pkg = JSON.parse(
      readFileSync(join(__dirname, "..", "package.json"), "utf8"),
    ) as { version: string; devDependencies: Record<string, string> };
    expect(pkg.version).toBe("0.3.3");
    expect(pkg.devDependencies).toMatchObject({
      "@types/react": "19.3.4",
      "@types/react-dom": "19.3.0",
      "@vitejs/plugin-react": "6.4.0",
      "playwright-core": "1.66.1",
      typescript: "7.1.2",
      vite: "8.4.6",
      vitest: "5.1.2",
    });
  });
});

describe("field-group disclosure chevron (v0.3.3)", () => {
  const app = readFileSync(join(__dirname, "..", "src", "App.tsx"), "utf8");
  const css = readFileSync(join(__dirname, "..", "src", "styles.css"), "utf8");

  it("every field-group summary carries a decorative chevron", () => {
    const summaries = app.match(/<summary>/g) ?? [];
    const chevrons =
      app.match(/<span className="group-chevron" aria-hidden="true" \/>/g) ?? [];
    expect(summaries.length).toBe(2);
    expect(chevrons.length).toBe(summaries.length);
  });

  it("chevron points right closed, down open, at the right edge", () => {
    expect(css).toMatch(
      /\.group-chevron \{[^}]*margin-left: auto;[^}]*transform: rotate\(-45deg\);/s,
    );
    expect(css).toMatch(
      /\.field-group\[open\] > summary \.group-chevron \{[^}]*transform: rotate\(45deg\);/s,
    );
  });

  it("native marker stays suppressed and motion is reducible", () => {
    expect(css).toMatch(/\.field-group summary \{[^}]*list-style: none;/s);
    expect(css).toContain(".field-group summary::-webkit-details-marker");
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.group-chevron \{\s*transition: none;/s,
    );
  });
});
