import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readText } from "./helpers";
import {
  PRESET_DESCRIPTIONS,
  exportDiffSummary,
  groupReasonPlan,
  groupRemovalSummary,
  type MetaField,
  type Preset,
} from "../src/lib/fields";
import {
  AUTO_CLEAR_STORAGE_KEY,
  readStoredAutoClear,
  shouldShowExportBar,
  storeAutoClear,
  type ExportBarState,
} from "../src/lib/ui";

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
  const css = readText(join(__dirname, "..", "src", "styles.css"));
  const app = readText(join(__dirname, "..", "src", "App.tsx"));

  it("tool and history wrappers carry the column gap rhythm", () => {
    expect(css).toMatch(/\.view-stack \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*gap: 1\.25rem;/s);
    expect(app).toContain('className="view-stack" hidden={view !== "tool"}');
    expect(app).toContain('className="view-stack" hidden={view !== "history"}');
  });

  it("hidden still wins over the flex wrapper", () => {
    expect(css).toMatch(/\[hidden\] \{[^}]*display: none !important;/s);
  });

  it("app shell pins header/footer; only main scrolls (v0.3.4)", () => {
    expect(css).toMatch(
      /\.app \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*position: fixed;[^}]*inset: 0;[^}]*height: 100vh;[^}]*height: 100dvh;[^}]*overflow: clip;/s,
    );
    expect(css).toMatch(/html,\s*body \{[^}]*height: 100%;[^}]*overflow: clip;/s);
    expect(css).toMatch(
      /\.main \{[^}]*flex: 1;[^}]*min-height: 0;[^}]*overflow-y: auto;[^}]*scrollbar-gutter: stable;/s,
    );
    expect(css).toMatch(/\.topbar \{[^}]*flex-shrink: 0;/s);
    expect(css).not.toMatch(/\.topbar \{[^}]*position: sticky;/s);
  });

  it("footer padding fits its one line; Source keeps a 44px target", () => {
    expect(css).toMatch(
      /\.footer \{[^}]*padding: 0\.35rem 1\.25rem calc\(0\.35rem \+ env\(safe-area-inset-bottom, 0px\)\);[^}]*flex-shrink: 0;/s,
    );
    expect(css).toMatch(/\.footer p \{[^}]*margin: 0;/s);
    expect(css).toMatch(/\.footer a \{[^}]*min-height: 44px;/s);
  });

  it("export bar offsets above the pinned footer; IO roots at scroller", () => {
    expect(css).toContain("bottom: var(--footer-height, 0px);");
    expect(app).toContain("root: mainRef.current");
    expect(app).toContain('"--footer-height"');
    expect(app).toContain("mainRef.current?.scrollTo({ top: 0 })");
    expect(app).not.toContain("window.scrollTo");
  });
});

describe("nav, brand link, and clear (v0.3.2)", () => {
  const app = readText(join(__dirname, "..", "src", "App.tsx"));
  const css = readText(join(__dirname, "..", "src", "styles.css"));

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
    expect(app).toContain("{(loaded || batchItems) && (");
    expect(app).toContain("Clear photo");
    expect(app).toContain("onClick={() => clearPhoto()}");
    expect(app).toContain("URL.revokeObjectURL(previewUrlRef.current)");
    expect(app).toContain('message = "Photo cleared. Nothing is loaded."');
    expect(app).toContain("requestAnimationFrame(() => chooseButtonRef.current?.focus())");
  });

  it("dependency versions match the Dependabot PR #2 set", () => {
    const pkg = JSON.parse(
      readText(join(__dirname, "..", "package.json")),
    ) as { version: string; devDependencies: Record<string, string> };
    expect(pkg.version).toBe("0.6.18");
    // Footer and report version strings move with the package.
    expect(app).toContain("exif-scrub v0.6.18");
    expect(app).toContain('version: "0.6.18"');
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
  const app = readText(join(__dirname, "..", "src", "App.tsx"));
  const css = readText(join(__dirname, "..", "src", "styles.css"));

  it("every field-group summary carries a decorative chevron", () => {
    // Field-group summaries plus the FAQ entry summary (v0.6.18
    // hybrid disclosure reuses the chevron): the verification panel
    // kept-fields summary (v0.5.2) stays a plain disclosure.
    const summaries = app.match(/<summary>\s*<h[24]>/g) ?? [];
    const chevrons =
      app.match(/<span className="group-chevron" aria-hidden="true" \/>/g) ?? [];
    expect(summaries.length).toBe(3);
    expect(chevrons.length).toBe(summaries.length);
  });

  it("chevron points right closed, down open, at the right edge", () => {
    expect(css).toMatch(
      /\.group-chevron \{[^}]*margin-left: auto;[^}]*transform: rotate\(-45deg\);/s,
    );
    expect(css).toMatch(
      /\.field-group\[open\] > summary \.group-chevron,\s*\.faq-entry\[open\] > summary \.group-chevron \{[^}]*transform: rotate\(45deg\);/s,
    );
  });

  it("native marker stays suppressed and motion is reducible", () => {
    expect(css).toMatch(/\.field-group summary,\s*\.faq-entry summary \{[^}]*list-style: none;/s);
    expect(css).toContain(".field-group summary::-webkit-details-marker");
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.group-chevron \{\s*transition: none;/s,
    );
  });
});

describe("audit recommendations (v0.3.4)", () => {
  const app = readText(join(__dirname, "..", "src", "App.tsx"));
  const css = readText(join(__dirname, "..", "src", "styles.css"));

  it("toggle visible label always reads Keep, matching its accessible name", () => {
    expect(app).toContain('aria-label={`Keep ${field.label}`}');
    expect(app).toContain("<span>Keep</span>");
    expect(app).not.toContain('kept ? "Keep" : "Remove"');
    // Display-only rows keep the past-tense state tags.
    expect(app).toContain('{kept ? "Kept" : "Removed"}');
    expect(PRESET_DESCRIPTIONS.custom).not.toContain("Keep/Remove");
  });

  it("group titles are h2 headings inside summary, visually reset", () => {
    expect(app).toContain("<h2>{group}</h2>");
    expect(app).toContain("<h2>Add a field</h2>");
    expect(css).toMatch(
      /\.field-group summary h2 \{[^}]*margin: 0;[^}]*font-size: inherit;/s,
    );
  });

  it("expand/collapse all controls every group including Add a field", () => {
    expect(app).toContain("Expand all");
    expect(app).toContain("Collapse all");
    expect(app).toContain("onClick={expandAllGroups}");
    expect(app).toContain("onClick={collapseAllGroups}");
    expect(app).toContain("open={!collapsedGroups.has(group)}");
    expect(app).toContain("open={addFieldOpen}");
    expect(app).toContain("disabled={allGroupsOpen}");
    expect(app).toContain("disabled={allGroupsClosed}");
  });

  it("export diff line renders above the export actions", () => {
    const diffAt = app.indexOf('className="export-diff"');
    const actionsAt = app.indexOf('className="export-actions"');
    expect(diffAt).toBeGreaterThan(-1);
    expect(actionsAt).toBeGreaterThan(diffAt);
    expect(app).toContain("{exportDiff.label}");
  });
});

describe("export diff summary (v0.3.4)", () => {
  const fields = [
    field("a"),
    field("b"),
    field("c"),
    field("file", { group: "File" }),
  ];

  it("counts metadata only, kept plus removed equals the total", () => {
    const keep = new Set(["a", "file"]);
    const diff = exportDiffSummary(fields, (f) => keep.has(f.id));
    expect(diff).toEqual({ removed: 2, kept: 1, added: 0, label: "2 removed, 1 kept" });
  });

  it("presets read as all kept and all removed", () => {
    expect(exportDiffSummary(fields, () => true).label).toBe("0 removed, 3 kept");
    expect(exportDiffSummary(fields, (f) => f.group === "File").label).toBe(
      "3 removed, 0 kept",
    );
  });

  it("added fields are reported separately", () => {
    expect(exportDiffSummary(fields, () => true, 2).label).toBe(
      "0 removed, 3 kept, 2 added",
    );
  });
});

describe("group risk-reason dedupe (v0.3.4)", () => {
  const gps = "Location data can pinpoint where the photo was taken.";
  const identity = "Identifies the person, device, or place behind the photo.";
  const unknown =
    "Unrecognized field, treated as medium risk rather than assumed safe.";

  it("modal reason per tier goes to the intro, repeats render once", () => {
    const fields = [
      field("a", { risk: "high", riskReason: gps }),
      field("b", { risk: "high", riskReason: gps }),
      field("c", { risk: "high", riskReason: identity }),
      field("d", { risk: "medium", riskReason: unknown }),
      field("e", { risk: "medium", riskReason: unknown }),
    ];
    const plan = groupReasonPlan(fields);
    expect(plan.intro).toEqual([
      { risk: "high", reason: gps },
      { risk: "medium", reason: unknown },
    ]);
    // Only the differing field keeps its own line.
    expect([...plan.fieldReasonIds]).toEqual(["c"]);
  });

  it("every unique sentence survives exactly once per group", () => {
    const fields = [
      field("a", { risk: "high", riskReason: gps }),
      field("b", { risk: "high", riskReason: identity }),
      field("c", { risk: "high", riskReason: identity }),
      field("d", { risk: "high", riskReason: gps }),
      field("e", { risk: "low", riskReason: "Basic file facts." }),
    ];
    const plan = groupReasonPlan(fields);
    const rendered = [
      ...plan.intro.map((entry) => entry.reason),
      ...fields
        .filter((f) => plan.fieldReasonIds.has(f.id))
        .map((f) => f.riskReason),
    ];
    expect(new Set(rendered).size).toBe(rendered.length);
    expect(new Set(rendered)).toEqual(
      new Set(fields.map((f) => f.riskReason)),
    );
  });

  it("empty group plans nothing", () => {
    const plan = groupReasonPlan([]);
    expect(plan.intro).toEqual([]);
    expect(plan.fieldReasonIds.size).toBe(0);
  });
});

describe("link target sizes (2026-12-29 audit)", () => {
  const css = readText(join(__dirname, "..", "src", "styles.css"));
  const rule = (selector: string) => {
    const match = css.match(
      new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " \\{([^}]*)\\}"),
    );
    return match?.[1] ?? "";
  };

  it("brand and source-list links are 44px targets", () => {
    expect(rule(".brand-link")).toContain("min-height: 44px");
    expect(rule(".source-list a")).toContain("min-height: 44px");
  });

  it("inline links get padding past the 24px floor, layout-cancelled", () => {
    expect(rule("a")).toContain("padding-block: 0.22rem");
    expect(rule("a")).toContain("margin-block: -0.22rem");
  });

  it("component links reset the inline margin so chrome heights hold", () => {
    for (const selector of [
      ".brand-link",
      ".nav-link",
      ".footer a",
      ".skip-link",
      ".history-cta",
      ".source-list a",
    ]) {
      expect(rule(selector), selector).toContain("margin-block: 0");
    }
  });
});

describe("audit recommendations (v0.5.2)", () => {
  const app = readText(join(__dirname, "..", "src", "App.tsx"));
  const history = readText(
    join(__dirname, "..", "src", "components", "HistoryPage.tsx"),
  );
  const css = readText(join(__dirname, "..", "src", "styles.css"));

  it("history contents entries all point at real section headings", () => {
    const contents = [...history.matchAll(/\{ id: "(history-[a-z-]+)", label:/g)].map(
      (match) => match[1],
    );
    expect(contents).toHaveLength(10);
    for (const id of contents) {
      expect(history).toContain(`<h2 id="${id}" tabIndex={-1}>`);
    }
    // Buttons, not anchors: the hash is the router and must not move.
    expect(history).toContain('aria-label="History contents"');
    expect(history).not.toMatch(/href="#history-/);
    expect(css).toMatch(/\.history-contents button \{[^}]*min-height: 44px;/s);
  });

  it("history contents bar is sticky, single-copy, no hamburger (v0.5.12)", () => {
    // One nav copy only; the hamburger duplicate was rejected.
    expect(history.match(/aria-label="History contents"/g)).toHaveLength(1);
    expect(history).not.toMatch(/hamburger/i);
    // Nav is a direct child of the article, after the intro header
    // closes, so sticky range spans the whole page.
    const headerClose = history.indexOf("</header>");
    const navUse = history.indexOf("<HistoryContents active={active} />");
    expect(headerClose).toBeGreaterThan(-1);
    expect(navUse).toBeGreaterThan(headerClose);
    // Sticky at the top of the scroller with a solid background.
    expect(css).toMatch(
      /\.history-contents \{[^}]*position: sticky;[^}]*top: 0;[^}]*background: var\(--bg\);/s,
    );
    // Jump landings and focus clear the 61px bar plus clearance.
    expect(css).toMatch(
      /\.history-section h2 \{[^}]*scroll-margin-top: 76px;/s,
    );
    expect(css).toContain(".history-section :is(a, button, summary, [tabindex])");
    // Mobile: single scrolling row, chips never shrink or wrap.
    expect(css).toMatch(
      /@media \(max-width: 860px\) \{\s*\.history-contents ul \{[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto;/s,
    );
    expect(css).toMatch(/\.history-contents li \{[^}]*flex: none;/s);
    // Active section: observer against the scroller, aria-current,
    // active chip kept visible in the scroll row, reduced motion.
    expect(history).toContain('rootMargin: "-76px 0px -70% 0px"');
    expect(history).toContain('aria-current={entry.id === activeId ? "true" : undefined}');
    expect(history).toContain("prefers-reduced-motion: reduce");
    expect(css).toMatch(/\.history-contents button\.active \{/);
  });

  it("per-view scroll positions are recorded and restored", () => {
    expect(app).toContain("scrollPositionsRef");
    expect(app).toContain(
      "scrollPositionsRef.current[currentViewRef.current]",
    );
    expect(app).toContain(
      "mainRef.current?.scrollTo({ top: scrollPositionsRef.current[view] });",
    );
    // Restore runs in a layout effect so clamped scroll events from
    // the swapped content cannot overwrite the saved position.
    expect(app).toContain("useLayoutEffect(() => {");
    // A dropped/pasted photo starts the tool at the top.
    expect(app.match(/scrollPositionsRef\.current\.tool = 0;/g)).toHaveLength(2);
  });

  it("mobile footer is one line; Source keeps its 44px target", () => {
    expect(app).toContain('className="footer-tagline"');
    expect(css).toMatch(
      /@media \(max-width: 860px\) \{\s*\.footer \{[^}]*\}\s*\.footer-tagline \{\s*display: none;/s,
    );
    expect(css).toMatch(/\.footer a \{[^}]*min-height: 44px;/s);
  });

  it("skip links to fields and export render when a photo is loaded", () => {
    expect(app).toContain("Skip to fields");
    expect(app).toContain("Skip to export");
    expect(app).toContain('{(loaded || batchItems) && view === "tool" && (');
    expect(css).toMatch(/\.skip-link:focus \{\s*top: 0;/s);
  });

  it("mobile export bar preset cycles the card presets", () => {
    expect(app).toContain("const cyclePreset = () => {");
    expect(app).toContain('"share-safe",\n      "strip-all",\n      "edit-only",');
    expect(app).toContain('className="export-bar-preset-button"');
    expect(app).toContain("Activate to change preset.");
    expect(css).toMatch(
      /\.export-bar-preset-button \{[^}]*min-height: 44px;/s,
    );
    // Strip-only formats have no presets to cycle.
    expect(app).toContain('support === "strip-only" ? (');
  });

  it("verification panel lists kept fields from the shared count", () => {
    expect(app).toContain('className="kept-fields-details"');
    expect(app).toContain("verification.keptPresent.map(");
    expect(app).toContain(
      "{verification.keptPresent.length} kept fields confirmed present",
    );
    expect(css).toMatch(
      /\.kept-fields-details summary \{[^}]*min-height: 44px;/s,
    );
  });
});

describe("GPS coordinate copy line (v0.5.2)", () => {
  const app = readText(join(__dirname, "..", "src", "App.tsx"));
  const css = readText(join(__dirname, "..", "src", "styles.css"));

  it("renders in the Location group with copy and live confirmation", () => {
    expect(app).toContain('group === "Location (GPS)"');
    expect(app).toContain("combinedCoordinates(fields)");
    expect(app).toContain("Copy coordinates");
    expect(app).toContain("navigator.clipboard.writeText(text)");
    expect(app).toContain('setCopyStatus("Coordinates copied.")');
    expect(app).toContain('aria-live="polite"');
    expect(css).toMatch(/\.gps-copy-button \{[^}]*min-height: 44px;/s);
  });

  it("clipboard failure shows selectable text; no map link anywhere", () => {
    expect(app).toContain("gps-coordinate-fallback");
    expect(app).toContain(
      "Copy failed. Select the coordinates and copy them manually.",
    );
    expect(app).not.toMatch(/google\.com\/maps|openstreetmap|maps\.apple/);
  });
});

describe("optional auto-clear after download (v0.6.9)", () => {
  const app = readText(join(__dirname, "..", "src", "App.tsx"));

  it("defaults off and only a stored 1 opts in", () => {
    expect(readStoredAutoClear(null)).toBe(false);
    expect(readStoredAutoClear({ getItem: () => null })).toBe(false);
    expect(readStoredAutoClear({ getItem: () => "0" })).toBe(false);
    expect(readStoredAutoClear({ getItem: () => "yes" })).toBe(false);
    expect(readStoredAutoClear({ getItem: () => "1" })).toBe(true);
    expect(
      readStoredAutoClear({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBe(false);
  });

  it("persists the preference alone, never photo data", () => {
    const stored = new Map<string, string>();
    const storage = {
      setItem: (key: string, value: string) => void stored.set(key, value),
    };
    storeAutoClear(storage, true);
    expect([...stored]).toEqual([[AUTO_CLEAR_STORAGE_KEY, "1"]]);
    storeAutoClear(storage, false);
    expect([...stored]).toEqual([[AUTO_CLEAR_STORAGE_KEY, "0"]]);
  });

  it("toggle sits in both export cards, hidden for read-only single files", () => {
    expect(app).toContain("Auto-clear after download");
    expect(app.match(/\{autoClearToggle\}/g)).toHaveLength(1);
    expect(app).toContain("{support !== \"read-only\" && autoClearToggle}");
    expect(app).toContain("readStoredAutoClear(window.localStorage)");
  });

  it("clears only on single and batch ZIP success", () => {
    expect(app.match(/if \(autoClear\) clearPhoto/g)).toHaveLength(2);
    const report = app.slice(app.indexOf("const exportReport"), app.indexOf("const batchSummaries"));
    const row = app.slice(app.indexOf("const downloadBatchItem"), app.indexOf("const autoClearToggle"));
    const batch = app.slice(app.indexOf("const downloadBatch"), app.indexOf("const openBatchItem"));
    expect(report).not.toContain("autoClear");
    expect(row).not.toContain("autoClear");
    // Cancel and empty outcomes precede the only batch clear, which
    // sits in the downloaded-ZIP branch.
    expect(batch.indexOf("outcome.cancelled")).toBeLessThan(batch.indexOf("clearPhoto"));
    expect(batch.indexOf("outcome.parts")).toBeLessThan(batch.indexOf("clearPhoto"));
  });
});
