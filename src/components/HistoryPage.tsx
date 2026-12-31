import { useEffect, useRef, useState } from "react";
import {
  ANATOMY_DESCRIPTIONS,
  anatomyPresetForToolPreset,
  ANATOMY_FOOTNOTES,
  ANATOMY_IFDS,
  ANATOMY_LEGEND,
  ANATOMY_SEGMENTS,
  ANATOMY_TABLE,
  ANATOMY_DETAILS,
  ANATOMY_IFD_DETAILS,
  SAMPLE_SLICES,
  SAMPLE_TOTAL_BYTES,
  sampleResultBytes,
  type SampleSlice,
  type AnatomyBlock,
  type AnatomyPreset,
} from "../lib/anatomy";
import {
  PRESET_DESCRIPTIONS,
  PRESET_LABELS,
  type Preset,
} from "../lib/fields";
import {
  BASICS_CATEGORIES,
  COMPARISON,
  DEVICE_VIEW_STEPS,
  CONCERNS,
  FORMATS,
  formatSupportFooter,
  GOOD_USES,
  SOURCES,
  STRATA_BANDS,
  TIMELINE_CATEGORIES,
  timelineRowsByEra,
  WARTS,
  sourceById,
  type StrataBand,
  type TimelineCategory,
} from "../lib/history";

/* Background & history view. All content is static data from
   lib/history.ts; external source links open in a new tab and are
   never fetched (CSP connect-src 'none' still applies). */

function SourceRefs({ ids }: { ids: string[] }) {
  return (
    <span className="source-refs">
      {ids.map((id) => {
        const index = SOURCES.findIndex((source) => source.id === id);
        return (
          <a key={id} href={`#source-${id}`} aria-label={`Source ${index + 1}: ${sourceById(id).label}`}>
            [{index + 1}]
          </a>
        );
      })}
    </span>
  );
}

/* Catalog cards (What failed v0.5.9, Good uses v0.5.10,
   Privacy concerns v0.5.11): one shared shell so the three
   sections cannot drift apart.
   Hand-drawn stroke glyphs, same approach as the timeline
   category nodes, no icon library. Glyphs are decoration;
   tag, date chip, and footer are real text in reading order. */
const CATALOG_GLYPHS: Record<string, React.ReactNode> = {
  blob: (
    <>
      <path d="M12 3c4 0 8 3.4 8 8.2 0 5-3.6 9.8-8.4 9.8C7.2 21 4 17.4 4 12.6 4 7.6 7.6 3 12 3Z" />
      <circle cx="9" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="13.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="10.5" cy="16" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  thumbnail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <rect x="7" y="8.5" width="10" height="7" rx="1" />
      <circle cx="10" cy="11" r="1" fill="currentColor" stroke="none" />
      <path d="m7 15.5 3.5-3 2.5 2 2-1.5 2 2.5" />
    </>
  ),
  rotate: (
    <>
      <rect x="4" y="8" width="13" height="10" rx="2" transform="rotate(-18 10.5 13)" />
      <path d="M15.5 3.5a8.5 8.5 0 0 1 5 6" />
      <path d="M21 5v4.5h-4.5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3.5 2" />
      <path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2" />
    </>
  ),
  text: (
    <>
      <path d="M5 19 10 5l5 14M6.8 14.5h6.4" />
      <path d="m15.5 9.5 4 4M19.5 9.5l-4 4" />
    </>
  ),
  forge: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2" />
      <circle cx="12" cy="15.5" r="1.4" />
    </>
  ),
  copies: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
      <path d="M11 13h6M11 16.5h4" />
    </>
  ),
  rights: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15.5 9.2a4.2 4.2 0 1 0 0 5.6" />
      <path d="m5.5 18.5 13-13" />
    </>
  ),
  aperture: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5 15 9M20.5 12 15 15M12 20.5 9 15M3.5 12 9 9M18 5.5 12.5 9M6 18.5 11.5 15" />
    </>
  ),
  archive: (
    <>
      <rect x="3.5" y="5" width="17" height="5" rx="1" />
      <path d="M5.5 10v8a1.5 1.5 0 0 0 1.5 1.5h10A1.5 1.5 0 0 0 18.5 18v-8" />
      <path d="M9.5 14h5" />
    </>
  ),
  news: (
    <>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H17v14.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 4 18.5Z" />
      <path d="M17 8h2.5A1.5 1.5 0 0 1 21 9.5v9A1.5 1.5 0 0 1 19.5 20H17" />
      <path d="M7 8h6M7 11.5h6M7 15h4" />
    </>
  ),
  recovery: (
    <>
      <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2.5h6L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5Z" />
      <circle cx="12" cy="13" r="3.5" />
      <path d="m10.5 13 1.2 1.2 2-2.2" />
    </>
  ),
  seal: (
    <>
      <circle cx="12" cy="10" r="6" />
      <path d="m9.5 10 2 2 3.5-3.5" />
      <path d="m8.5 15-1.5 5.5L12 18l5 2.5L15.5 15" />
    </>
  ),
  records: (
    <>
      <path d="M6 3.5h8L19 8.5V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5A1 1 0 0 1 6 3.5Z" />
      <path d="M13.5 3.5v5.5H19" />
      <path d="M8.5 13h7M8.5 16.5h5" />
    </>
  ),
  "pin-cluster": (
    <>
      <path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10Z" />
      <circle cx="12" cy="11" r="2.2" />
      <circle cx="4.5" cy="5" r="1" fill="currentColor" stroke="none" />
      <circle cx="19.5" cy="5" r="1" fill="currentColor" stroke="none" />
      <circle cx="19.5" cy="18.5" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  "linked-tags": (
    <>
      <path d="M3.5 3.5h7l10 10-7 7-10-10Z" />
      <circle cx="8" cy="8" r="1.6" />
      <path d="m14.5 14.5 2 2" />
      <circle cx="18.5" cy="18.5" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  "name-tag": (
    <>
      <rect x="3.5" y="7" width="17" height="11" rx="2" />
      <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
      <circle cx="7.5" cy="12.5" r="1.8" />
      <path d="M11.5 11h5.5M11.5 14.5h4" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5.5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3.5v4M16 3.5v4" />
      <circle cx="8" cy="14" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="14" r="1" fill="currentColor" stroke="none" />
      <circle cx="16" cy="14" r="1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="17.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="17.5" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  "crop-frame": (
    <>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <rect x="8" y="8" width="8" height="8" rx="1" strokeDasharray="2.5 2.5" />
    </>
  ),
  "hidden-copy": (
    <>
      <path d="M9 4c3.5 0 7 3 7 7.2 0 4.4-3.2 8.8-7.4 8.8C4.8 20 2.5 16.8 2.5 12.6 2.5 8.2 5.6 4 9 4Z" />
      <path d="M15.5 6.5c2.8.6 5 3.2 5 6.5 0 3.8-2.4 7.4-5.8 8" strokeDasharray="2.5 2.5" />
      <circle cx="8.5" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="11.5" cy="15" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  "history-path": (
    <>
      <path d="M4 19c4 0 4-6 8-6s4-6 8-6" />
      <circle cx="4" cy="19" r="1.8" />
      <circle cx="12" cy="13" r="1.8" />
      <path d="M16.5 4h3.5v3.5" />
      <path d="M20 4l-4.5 4.5" />
    </>
  ),
  prompt: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="m7 9.5 3 2.5-3 2.5M12.5 15H17" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.5 5 6v5.5c0 4.4 2.9 7.6 7 9 4.1-1.4 7-4.6 7-9V6Z" />
      <path d="M12 7v10" />
    </>
  ),
  "jpeg-frame": (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m4.5 17 5-4.5 3.5 3 2.5-2 4 3.5" />
    </>
  ),
  "png-chunks": (
    <>
      <rect x="4" y="4" width="16" height="4.5" rx="1" />
      <rect x="4" y="10" width="16" height="4.5" rx="1" />
      <rect x="4" y="16" width="10" height="4" rx="1" />
    </>
  ),
  "webp-riff": (
    <>
      <rect x="3.5" y="6" width="17" height="12" rx="2" />
      <path d="M3.5 10h17M8 10v8M16 10v8" />
    </>
  ),
  "heic-boxes": (
    <>
      <rect x="4" y="4" width="9" height="9" rx="1.5" />
      <rect x="11" y="11" width="9" height="9" rx="1.5" />
      <path d="M13 8.5h5.5M8.5 13v5.5" strokeDasharray="2.5 2.5" />
    </>
  ),
  "avif-boxes": (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="m9.5 8.5 6 3.5-6 3.5Z" />
    </>
  ),
  "tiff-tags": (
    <>
      <path d="M5 4h11l3 3v13H5Z" />
      <path d="M8 9h8M8 12.5h8M8 16h5" />
      <circle cx="8" cy="9" r="0.6" fill="currentColor" stroke="none" />
    </>
  ),
  "gif-frames": (
    <>
      <rect x="3.5" y="7" width="13" height="11" rx="2" />
      <path d="M7 7V5.5A1.5 1.5 0 0 1 8.5 4h10A1.5 1.5 0 0 1 20 5.5V15a1.5 1.5 0 0 1-1.5 1.5H16.5" />
      <path d="m8.5 10.5 4 2.5-4 2.5Z" />
    </>
  ),
};

interface CatalogItem {
  title: string;
  body: string;
  sourceIds: string[];
  tag: string;
  glyph: string;
  footer: string;
  detail?: string;
  dateChip?: string;
  /** Span both grid columns (privacy capstone only). */
  wide?: boolean | undefined;
}

function CatalogCards({ items }: { items: CatalogItem[] }) {
  return (
    <ul className="catalog-grid">
      {items.map((item) => (
        <li
          key={item.title}
          className={item.wide ? "catalog-card catalog-card-wide" : "catalog-card"}
        >
          <div className="catalog-card-head">
            <span className="catalog-glyph" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                {CATALOG_GLYPHS[item.glyph]}
              </svg>
            </span>
            <h3>{item.title}</h3>
          </div>
          <p className="catalog-tags">
            <span className="catalog-tag">{item.tag}</span>
            {item.dateChip ? (
              <span className="catalog-tag catalog-tag-date">{item.dateChip}</span>
            ) : null}
          </p>
          <p className="catalog-body">
            {item.body} <SourceRefs ids={item.sourceIds} />
          </p>
          {item.detail ? (
            <p className="catalog-detail">{item.detail}</p>
          ) : null}
          <p className="mitigation catalog-footer">{item.footer}</p>
        </li>
      ))}
    </ul>
  );
}

/* JPEG anatomy diagram. Theme-aware via currentColor/CSS variables;
   the table below it carries the same information as text. Block
   states come from lib/anatomy.ts, derived from export behavior. */
interface AnatomyCardProps {
  preset: AnatomyPreset;
  selected: string | null;
  onToggle: (label: string) => void;
  onEscape: () => void;
}

/* All 13 cards are buttons: click, tap, Enter, or Space toggles
   the one detail panel under the diagram.
   Both SVG variants render the same cards; CSS display:none keeps
   the hidden variant out of the tab order. */
function cardProps(
  block: AnatomyBlock,
  selected: string | null,
  onToggle: (label: string) => void,
  onEscape: () => void,
) {
  return {
    role: "button" as const,
    tabIndex: 0,
    "aria-expanded": selected === block.label,
    "aria-controls": "anatomy-detail",
    // No aria-label: the accessible name is the visible card text
    // (label plus state caption), so voice control targets what it
    // sees and axe label-content-name-mismatch stays clean. The
    // hint above the diagram names the interaction.
    "data-anatomy-card": block.label,
    onClick: () => onToggle(block.label),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onToggle(block.label);
      } else if (event.key === "Escape") {
        onEscape();
      }
    },
  };
}

function AnatomyDiagram({ preset, selected, onToggle, onEscape }: AnatomyCardProps) {
  const blocks = ANATOMY_SEGMENTS;
  const ifds = ANATOMY_IFDS;
  const boxW = 118;
  const gap = 8;
  const width = blocks.length * boxW + (blocks.length - 1) * gap;
  return (
    <svg
      className="anatomy-svg anatomy-wide"
      viewBox={`0 0 ${width} 210`}
      role="group"
      aria-labelledby="anatomy-title anatomy-desc"
    >
      <title id="anatomy-title">Anatomy of a JPEG file and its EXIF block</title>
      <desc id="anatomy-desc">{ANATOMY_DESCRIPTIONS[preset]}</desc>
      {blocks.map((block, i) => (
        <g
          key={block.label}
          className={`anatomy-box anatomy-card tone-${block.states[preset].tone}${selected === block.label ? " selected" : ""}`}
          {...cardProps(block, selected, onToggle, onEscape)}
        >
          <rect x={i * (boxW + gap)} y={8} width={boxW} height={58} rx={9} />
          <text x={i * (boxW + gap) + boxW - 11} y={22} textAnchor="middle" className="anatomy-card-mark" aria-hidden="true">
            {selected === block.label ? "\u2212" : "+"}
          </text>
          <text x={i * (boxW + gap) + boxW / 2} y={34} textAnchor="middle" className="anatomy-label">
            {block.label}
          </text>
          <text x={i * (boxW + gap) + boxW / 2} y={53} textAnchor="middle" className="anatomy-sub">
            {block.states[preset].sub}
          </text>
        </g>
      ))}
      {/* Connector from APP1 EXIF down to the IFD row. */}
      <path
        d={`M ${2 * (boxW + gap) + boxW / 2} 66 V 92 H ${width / 2}`}
        className="anatomy-connector"
        fill="none"
      />
      <text x={width / 2} y={110} textAnchor="middle" className="anatomy-caption">
        Inside APP1 EXIF: a TIFF structure of tag directories (IFDs)
      </text>
      {ifds.map((ifd, i) => {
        const w = 190;
        const total = ifds.length * w + (ifds.length - 1) * gap;
        const x = (width - total) / 2 + i * (w + gap);
        return (
          <g
            key={ifd.label}
            className={`anatomy-box anatomy-card tone-${ifd.states[preset].tone}${selected === ifd.label ? " selected" : ""}`}
            {...cardProps(ifd, selected, onToggle, onEscape)}
          >
            <rect x={x} y={122} width={w} height={58} rx={9} />
            <text x={x + w - 11} y={136} textAnchor="middle" className="anatomy-card-mark" aria-hidden="true">
              {selected === ifd.label ? "\u2212" : "+"}
            </text>
            <text x={x + w / 2} y={148} textAnchor="middle" className="anatomy-label">
              {ifd.label}
            </text>
            <text x={x + w / 2} y={167} textAnchor="middle" className="anatomy-sub">
              {ifd.states[preset].sub}
            </text>
          </g>
        );
      })}
      <text x={width / 2} y={202} textAnchor="middle" className="anatomy-caption">
        {ANATOMY_FOOTNOTES[preset]}
      </text>
    </svg>
  );
}

/* Stacked anatomy for narrow screens: same blocks, vertical stack,
   no sideways scrolling. CSS shows exactly one of the two diagrams. */
function AnatomyDiagramStacked({ preset, selected, onToggle, onEscape }: AnatomyCardProps) {
  const width = 360;
  const rowH = 46;
  const gap = 6;
  const captionH = 34;
  const blocksH = ANATOMY_SEGMENTS.length * (rowH + gap);
  const ifdsY = blocksH + captionH;
  const ifdsH = ANATOMY_IFDS.length * (rowH + gap);
  const height = ifdsY + ifdsH + 26 + 18 * 3;
  const footnote = ANATOMY_FOOTNOTES[preset];
  const footnoteLines: string[] = [];
  for (const word of footnote.split(" ")) {
    const last = footnoteLines[footnoteLines.length - 1];
    if (last && last.length + word.length + 1 <= 48) {
      footnoteLines[footnoteLines.length - 1] = `${last} ${word}`;
    } else {
      footnoteLines.push(word);
    }
  }
  const row = (block: AnatomyBlock, y: number, indent: number) => (
    <g
      key={`${block.label}-${y}`}
      className={`anatomy-box anatomy-card tone-${block.states[preset].tone}${selected === block.label ? " selected" : ""}`}
      {...cardProps(block, selected, onToggle, onEscape)}
    >
      <rect x={indent} y={y} width={width - indent} height={rowH} rx={9} />
      <text x={indent + 14} y={y + rowH / 2 + 5} className="anatomy-label">
        {block.label}
      </text>
      <text
        x={width - 14}
        y={y + rowH / 2 + 4}
        textAnchor="end"
        className="anatomy-sub"
      >
        {block.states[preset].sub}
      </text>
      <text x={width - 11} y={y + 16} textAnchor="middle" className="anatomy-card-mark" aria-hidden="true">
        {selected === block.label ? "\u2212" : "+"}
      </text>
    </g>
  );
  return (
    <svg
      className="anatomy-svg anatomy-stacked"
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-labelledby="anatomy-title-stacked anatomy-desc-stacked"
    >
      <title id="anatomy-title-stacked">
        Anatomy of a JPEG file and its EXIF block
      </title>
      <desc id="anatomy-desc-stacked">{ANATOMY_DESCRIPTIONS[preset]}</desc>
      {ANATOMY_SEGMENTS.map((block, i) => row(block, i * (rowH + gap), 0))}
      <text x={width / 2} y={blocksH + 22} textAnchor="middle" className="anatomy-caption">
        Inside APP1 EXIF: TIFF tag directories (IFDs)
      </text>
      {ANATOMY_IFDS.map((ifd, i) => row(ifd, ifdsY + i * (rowH + gap), 28))}
      {footnoteLines.map((line, i) => (
        <text
          key={line}
          x={width / 2}
          y={ifdsY + ifdsH + 24 + i * 18}
          textAnchor="middle"
          className="anatomy-caption"
        >
          {line}
        </text>
      ))}
    </svg>
  );
}

/* Proportional segment bar: the fictional sample file cut into its
   real segments, widths by byte size, in file order. Removed bytes
   stay in place hatched in their tone color so the toggle shows
   what vanishes
   without the bar resizing; the EXIF slice shows its rebuilt size
   as the solid part. A header zoom repeats everything before the
   SOS scan at a readable scale. Sizes come from lib/anatomy.ts and
   are guard-tested against the sample fixture and real exports. */
/* Bar color follows the slice state under the selected preset,
   matching the legend: structural slices stay slate, fully kept
   slices are green (even XMP under Edit only), a rebuilt slice
   is amber, and a dropped slice is red. The fixed slice.tone in
   lib/anatomy.ts names the Share-safe outcome for the data
   guards; it is not the display color. */
function sliceTone(slice: SampleSlice, preset: AnatomyPreset): string {
  if (slice.tone === "structural") return "structural";
  const kept = slice.keptBytes[preset];
  if (kept === 0) return "drop";
  if (kept < slice.bytes) return "rebuild";
  return "keep";
}

function sliceState(slice: SampleSlice, preset: AnatomyPreset): string {
  const kept = slice.keptBytes[preset];
  if (kept === 0) return "dropped";
  if (kept < slice.bytes) {
    return `rebuilt to ${kept.toLocaleString()} B`;
  }
  return "kept";
}

function SampleBar({ preset }: { preset: AnatomyPreset }) {
  const header = SAMPLE_SLICES.filter((slice) => slice.label !== "SOS scan");
  const result = sampleResultBytes(preset);
  const removed = SAMPLE_TOTAL_BYTES - result;
  const renderSlice = (slice: SampleSlice) => {
    const keptPct = (slice.keptBytes[preset] / slice.bytes) * 100;
    return (
      <div
        key={slice.label}
        className={`sample-slice tone-${sliceTone(slice, preset)}`}
        style={{ flexGrow: slice.bytes }}
        title={`${slice.label}: ${slice.bytes.toLocaleString()} B, ${sliceState(slice, preset)}`}
      >
        <div
          className="sample-slice-kept"
          style={{ width: `${keptPct}%` }}
        />
      </div>
    );
  };
  return (
    <figure className="sample-bar">
      <figcaption>
        The fictional sample file, cut by segment size (
        {SAMPLE_TOTAL_BYTES.toLocaleString()} B total, real file order).
        Metadata is the thin slices at the front; the pixels are the
        rest. This sample has no IPTC or ICC segment, so none is shown.
      </figcaption>
      <div
        className="sample-bar-track"
        role="img"
        aria-label={`Segment sizes in the ${SAMPLE_TOTAL_BYTES.toLocaleString()} byte sample: ${SAMPLE_SLICES.map(
          (slice) =>
            `${slice.label} ${slice.bytes.toLocaleString()} bytes, ${sliceState(slice, preset)}`,
        ).join("; ")}. Resulting file ${result.toLocaleString()} bytes.`}
      >
        {SAMPLE_SLICES.map(renderSlice)}
      </div>
      <p className="sample-bar-zoom-label">
        Header zoom: everything before the SOS scan, same proportions
      </p>
      <div className="sample-bar-track zoom" aria-hidden="true">
        {header.map(renderSlice)}
      </div>
      <ul className="sample-bar-list">
        {SAMPLE_SLICES.map((slice) => {
          const pct = (slice.bytes / SAMPLE_TOTAL_BYTES) * 100;
          return (
            <li key={slice.label}>
              <span
                className={`anatomy-swatch tone-${sliceTone(slice, preset)}`}
                aria-hidden="true"
              />
              <span>
                <span className="sample-bar-name">{slice.label}</span>{" "}
                {slice.bytes.toLocaleString()} B (
                {pct < 0.1 ? "under 0.1" : pct.toFixed(1)}%):{" "}
                {sliceState(slice, preset)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="sample-bar-result" aria-live="polite">
        {PRESET_LABELS[preset]} result: {result.toLocaleString()} B
        {removed > 0
          ? `, ${removed.toLocaleString()} B removed, pixels untouched.`
          : ", nothing removed."}
      </p>
    </figure>
  );
}

/* Detail panel for the selected card, under the diagram. Segment
   content from ANATOMY_DETAILS, IFD content from
   ANATOMY_IFD_DETAILS; the outcome line follows the preset
   switcher live, so toggling presets while reading a card
   updates panel, card color, bar, and table together. The outcome
   reserves two lines so preset toggles cannot shift the panel. */
function AnatomyDetailPanel({
  label,
  preset,
  onClose,
}: {
  label: string;
  preset: AnatomyPreset;
  onClose: () => void;
}) {
  const detail = ANATOMY_DETAILS.find((entry) => entry.label === label);
  const ifdDetail = ANATOMY_IFD_DETAILS.find(
    (entry) => entry.label === label,
  );
  const block =
    ANATOMY_SEGMENTS.find((entry) => entry.label === label) ??
    ANATOMY_IFDS.find((entry) => entry.label === label);
  const record = detail ?? ifdDetail;
  if (!record || !block) return null;
  return (
    <div
      id="anatomy-detail"
      className={`anatomy-detail tone-${block.states[preset].tone}`}
      role="region"
      aria-label={`${record.label} ${detail ? "segment" : "directory"} details`}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="anatomy-detail-head">
        <h3>
          {record.label}: {record.fullName}
        </h3>
        <button
          type="button"
          className="button anatomy-detail-close"
          onClick={onClose}
          aria-label={`Close ${record.label} details`}
        >
          Close
        </button>
      </div>
      <p>{record.definition}</p>
      <dl className="anatomy-detail-facts">
        {detail ? (
          <>
            <div>
              <dt>Marker</dt>
              <dd>
                <code>
                  {`FF ${detail.marker.toString(16).toUpperCase().padStart(2, "0")}`}
                </code>
              </dd>
            </div>
            <div>
              <dt>Identifier</dt>
              <dd>
                {detail.identifier ? (
                  <code>{detail.identifier}</code>
                ) : (
                  "None: no payload follows the marker."
                )}
              </dd>
            </div>
          </>
        ) : ifdDetail ? (
          <>
            <div>
              <dt>Pointer tag</dt>
              <dd>
                {ifdDetail.pointerTag !== null ? (
                  <code>
                    {`0x${ifdDetail.pointerTag.toString(16).toUpperCase().padStart(4, "0")}`}
                  </code>
                ) : (
                  "None: reached by offset, not by tag."
                )}
              </dd>
            </div>
            <div>
              <dt>Reached via</dt>
              <dd>{ifdDetail.reachedVia}</dd>
            </div>
            <div>
              <dt>Structure</dt>
              <dd>{ifdDetail.structure}</dd>
            </div>
          </>
        ) : null}
        <div>
          <dt>In the sample</dt>
          <dd>{record.sampleNote}</dd>
        </div>
      </dl>
      <p>
        <strong>Always contains:</strong> {record.always}
      </p>
      <p>
        <strong>Commonly contains:</strong> {record.commonly}
      </p>
      <p className="anatomy-detail-outcome" aria-live="polite">
        <strong>{PRESET_LABELS[preset]}:</strong> {record.outcomes[preset]}
      </p>
    </div>
  );
}

function AnatomySection({
  toolPreset,
  active,
}: {
  toolPreset: Preset;
  active: boolean;
}) {
  const [preset, setPreset] = useState<AnatomyPreset>(() =>
    anatomyPresetForToolPreset(toolPreset),
  );
  /* Each visit to history starts the switcher from the tool's
     current preset (Custom maps to Share-safe; see
     anatomyPresetForToolPreset). Switching here is a teaching
     view only and never writes back to the tool preset or the
     loaded photo. */
  const [selected, setSelected] = useState<string | null>(null);
  const toggleCard = (label: string) =>
    setSelected((current) => (current === label ? null : label));
  const closeDetail = () => {
    const label = selected;
    setSelected(null);
    if (label) {
      // Return focus to the visible variant of the card that
      // opened the panel (the hidden SVG variant is display:none).
      const cards = document.querySelectorAll(
        `[data-anatomy-card="${label}"]`,
      );
      for (const card of cards) {
        if ((card as HTMLElement).getClientRects().length > 0) {
          (card as HTMLElement).focus();
          break;
        }
      }
    }
  };
  useEffect(() => {
    if (active) setPreset(anatomyPresetForToolPreset(toolPreset));
    // Sync on arrival only, not when the tool preset changes while
    // history is already open (it cannot: the tool is hidden).
  }, [active]);
  return (
    <section className="card history-section" aria-labelledby="history-anatomy">
      <h2 id="history-anatomy" tabIndex={-1}>Anatomy of a JPEG</h2>
      <p className="anatomy-intro">
        A JPEG is a sequence of marker segments. Metadata lives in the
        APPn segments before the compressed pixel data (the SOS scan),
        which is why metadata can be removed or rebuilt without touching
        image quality: exif-scrub splices segments and copies the scan
        byte for byte, then re-parses the result to prove it. SOI (Start
        of Image) and EOI (End of Image) bookend the file, APP0 carries
        JFIF (JPEG File Interchange Format), the basic header, and APP1
        appears twice because EXIF and XMP are separate standards that
        both claimed the same marker number, told apart by the name at
        the start of each segment. Pick a preset to see what it does to
        each block.
      </p>
      <div className="preset-row anatomy-presets" role="group" aria-label="Anatomy preset">
        {(Object.keys(PRESET_LABELS) as AnatomyPreset[]).map((key) => (
          <button
            key={key}
            type="button"
            className={preset === key ? "button preset active" : "button preset"}
            aria-pressed={preset === key}
            onClick={() => setPreset(key)}
          >
            {PRESET_LABELS[key]}
          </button>
        ))}
      </div>
      <p className="preset-description" aria-live="polite">
        {PRESET_DESCRIPTIONS[preset]}
      </p>
      <ul className="anatomy-legend" aria-label="Diagram color legend">
        {ANATOMY_LEGEND.map((item) => (
          <li key={item.tone}>
            <span className={`anatomy-swatch tone-${item.tone}`} aria-hidden="true" />
            {item.label}
          </li>
        ))}
      </ul>
      <SampleBar preset={preset} />
      <p className="anatomy-hint">
        Select a card for its marker bytes or pointer tag, contents,
        and sample presence. The outcome follows the preset above.
      </p>
      <div className="anatomy-scroll" tabIndex={0} aria-label="JPEG anatomy diagram">
        <AnatomyDiagram
          preset={preset}
          selected={selected}
          onToggle={toggleCard}
          onEscape={closeDetail}
        />
        <AnatomyDiagramStacked
          preset={preset}
          selected={selected}
          onToggle={toggleCard}
          onEscape={closeDetail}
        />
      </div>
      {selected ? (
        <AnatomyDetailPanel
          label={selected}
          preset={preset}
          onClose={closeDetail}
        />
      ) : null}
      <div className="table-scroll" tabIndex={0}>
        <table className="history-table anatomy-table">
          <caption>What {PRESET_LABELS[preset]} does to each block</caption>
          {/* Fixed layout with declared column widths: auto layout
              redistributed columns by the longest state text, so
              toggling presets visibly resized the table. */}
          <colgroup>
            <col className="anatomy-col-block" />
            <col className="anatomy-col-contains" />
            <col className="anatomy-col-state" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Block</th>
              <th scope="col">Contains</th>
              <th scope="col">{PRESET_LABELS[preset]}</th>
            </tr>
          </thead>
          <tbody>
            {ANATOMY_TABLE.map((row) => (
              <tr key={row.block}>
                <td>{row.block}</td>
                <td>{row.contains}</td>
                <td>{row.states[preset]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* Category glyphs: hand-drawn inline SVG, no icon library.
   Shape differs per category so color is never the only signal;
   the entry heading also names the category for screen readers. */
function CategoryGlyph({ category }: { category: TimelineCategory }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  };
  if (category === "exif") {
    // Document: a published specification.
    return (
      <svg {...common}>
        <path d="M7 3h7l4 4v14H7z" />
        <path d="M14 3v4h4" />
        <path d="M10 12h5M10 16h5" />
      </svg>
    );
  }
  if (category === "layer") {
    // Stacked layers: another metadata system beside Exif.
    return (
      <svg {...common}>
        <path d="M12 3l9 5-9 5-9-5z" />
        <path d="M3 13l9 5 9-5" />
      </svg>
    );
  }
  // Phone: practice changed around the standard.
  return (
    <svg {...common}>
      <rect x="7" y="2.5" width="10" height="19" rx="2" />
      <path d="M11 18.5h2" />
    </svg>
  );
}

/* The basics (v0.6.1): beginner front door. Category rows come
   from BASICS_CATEGORIES, guard-tied to the tool's display groups
   and representative risks. Down-page jumps are buttons for the
   same hash-router reason as the contents chips. */
function jumpToSection(id: string) {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start" });
}

function BasicsSection() {
  return (
    <section className="card history-section" aria-labelledby="history-basics">
      <h2 id="history-basics" tabIndex={-1}>The basics</h2>
      <p>
        EXIF stands for <strong>Exchangeable Image File Format</strong>.
        It is information a camera or phone writes inside the photo
        file itself, next to the picture: where and when the photo
        was taken, which camera made it, how the shot was set up,
        and sometimes who owns it. You cannot see it by looking at
        the picture, but anyone who receives the original file can
        read it. Related layers called XMP and IPTC can repeat some
        of the same facts, including a second copy of the location.
      </p>
      <h3>What a photo can carry</h3>
      <p className="scroll-hint" aria-hidden="true">Table scrolls sideways on narrow screens.</p>
      <div className="table-scroll" tabIndex={0}>
        <table className="history-table basics-table">
          <caption>Metadata categories in plain words, with typical privacy risk</caption>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">In plain words</th>
              <th scope="col">Examples</th>
              <th scope="col">Typical risk</th>
            </tr>
          </thead>
          <tbody>
            {BASICS_CATEGORIES.map((row) => (
              <tr key={row.group}>
                <th scope="row">{row.group}</th>
                <td>{row.plain}</td>
                <td>{row.examples}</td>
                <td>{row.risk}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="history-note">
        These are the same groups the tool shows when you load a
        photo. Risk is typical, not a promise about any one field:
        a caption can name a place, and a timestamp can place you
        somewhere. Share-safe removes the high and medium rows and
        keeps the low ones.
      </p>
      <h3>Why it matters, both ways</h3>
      <p>
        Kept on purpose, metadata is useful: it sorts your archive,
        proves credit and copyright, records how a shot was made,
        and can help recover a lost camera. Shared by accident, the
        same fields can reveal a home address, a school run, a
        device serial number, or the part of a photo you cropped
        out. The{" "}
        <button type="button" className="basics-jump" onClick={() => jumpToSection("history-privacy")}>
          Privacy concerns
        </button>{" "}
        and{" "}
        <button type="button" className="basics-jump" onClick={() => jumpToSection("history-good")}>
          Good uses
        </button>{" "}
        sections below cover both directions in full. The short
        version: keep the original private, and share a cleaned
        copy.
      </p>
      <h3>How to see it on your device</h3>
      <ul className="basics-devices">
        {DEVICE_VIEW_STEPS.map((device) => (
          <li key={device.platform}>
            <h4>{device.platform}</h4>
            <p>
              {device.steps} <SourceRefs ids={device.sourceIds} />
            </p>
            <p className="basics-device-shows">{device.shows}</p>
          </li>
        ))}
      </ul>
      <p className="history-note">
        Device steps checked against vendor documentation
        2026-12-30; menus vary by version, most of all on Android.
        Every built-in viewer shows a summary, so a field missing
        there can still be in the file. For the full list, drop the
        photo into the <a href="#/">tool view</a>: it reads the
        file in your browser and uploads nothing.
      </p>
    </section>
  );
}

function TimelineSection() {
  return (
    <section className="card history-section" aria-labelledby="history-timeline">
      <h2 id="history-timeline" tabIndex={-1}>Timeline</h2>
      <p>
        Filled nodes are metadata events. Hollow markers show when
        the seven photo file formats this tool reads arrived, so the
        containers appear in time order beside the layers that
        live in them.
      </p>
      <ul className="timeline-legend" aria-label="Timeline entry categories">
        {TIMELINE_CATEGORIES.map((category) => (
          <li key={category.id}>
            <span className={`timeline-node timeline-node-${category.id}`}>
              <CategoryGlyph category={category.id} />
            </span>
            {category.label}
          </li>
        ))}
      </ul>
      <div className="timeline">
        {timelineRowsByEra().map(({ era, rows }) => (
          <div key={era.id} className="timeline-era">
            <h3 className="timeline-era-label">{era.label}</h3>
            <ol className="timeline-entries">
              {rows.map((row) =>
                row.kind === "format" ? (
                  <li
                    key={`format-${row.marker.format}`}
                    className="timeline-format-marker"
                  >
                    <span className="timeline-marker-dot" aria-hidden="true" />
                    <span>{row.marker.text}</span>{" "}
                    <button
                      type="button"
                      className="timeline-marker-jump"
                      onClick={() => jumpToSection("history-formats")}
                    >
                      {row.marker.buttonLabel}
                    </button>
                  </li>
                ) : (
                  <li
                    key={`${row.entry.year}-${row.entry.title}`}
                    className="timeline-entry"
                  >
                    <span
                      className={`timeline-node timeline-node-${row.entry.category}`}
                      aria-hidden="true"
                    >
                      <CategoryGlyph category={row.entry.category} />
                    </span>
                    <p className="timeline-date">{row.entry.dateLabel}</p>
                    <div>
                      <h4>
                        <span className="visually-hidden">
                          {TIMELINE_CATEGORIES.find(
                            (category) => category.id === row.entry.category,
                          )?.label}
                          :{" "}
                        </span>
                        {row.entry.title}
                      </h4>
                      <p>
                        {row.entry.body} <SourceRefs ids={row.entry.sourceIds} />
                      </p>
                    </div>
                  </li>
                ),
              )}
            </ol>
          </div>
        ))}
        <span className="timeline-end" aria-hidden="true" />
      </div>
      <p className="history-note">
        The pattern to notice: capability arrived first, consequences
        later. GPS (1997) preceded phone-location privacy thinking by a
        decade; timezones took until 2016; non-ASCII text until 2023.
        The format was never designed for publication. It was designed
        for a camera and its owner&apos;s computer, and the web inherited it.
      </p>
    </section>
  );
}

/* Contents list: buttons, not anchors. The hash is the router, so
   an in-page href would rewrite it and risk bouncing views (the
   v0.2.1 lesson); buttons scroll the section heading into view
   inside the app-shell scroller and move focus to it. */
const HISTORY_CONTENTS: { id: string; label: string }[] = [
  { id: "history-basics", label: "The basics" },
  { id: "history-timeline", label: "Timeline" },
  { id: "history-anatomy", label: "Anatomy" },
  { id: "history-alternatives", label: "Layers" },
  { id: "history-formats", label: "Formats" },
  { id: "history-warts", label: "What failed" },
  { id: "history-good", label: "Good uses" },
  { id: "history-privacy", label: "Privacy" },
  { id: "history-what-to-do", label: "What to do" },
  { id: "history-sources", label: "Sources" },
];

function HistoryContents({ active }: { active: boolean }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  /* Active-section highlight (v0.5.12): one IntersectionObserver
     against the .main scroller, same pattern as the mobile export
     bar. The rootMargin band starts below the sticky bar (76px)
     and ends 70% up the scroller, so the section crossing the top
     of the reading area is the current one. */
  useEffect(() => {
    if (!active) return;
    const scroller = navRef.current?.closest(".main");
    const sections = HISTORY_CONTENTS.map((entry) =>
      document.getElementById(entry.id)?.closest("section"),
    ).filter((section): section is HTMLElement => section != null);
    if (!scroller || sections.length === 0) return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const heading = entry.target.querySelector("h2[id]");
          if (!heading) continue;
          if (entry.isIntersecting) visible.add(heading.id);
          else visible.delete(heading.id);
        }
        const current = HISTORY_CONTENTS.find((entry) =>
          visible.has(entry.id),
        );
        if (current) setActiveId(current.id);
      },
      { root: scroller, rootMargin: "-76px 0px -70% 0px", threshold: 0 },
    );
    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  }, [active]);

  /* Keep the active chip visible in the mobile scroll row without
     scrolling the page: adjust only the list's own scrollLeft. */
  useEffect(() => {
    const list = listRef.current;
    if (!list || !activeId || list.scrollWidth <= list.clientWidth) return;
    const chip = list.querySelector<HTMLElement>(
      `[data-contents-id="${activeId}"]`,
    );
    if (!chip) return;
    const listBox = list.getBoundingClientRect();
    const chipBox = chip.getBoundingClientRect();
    if (chipBox.left >= listBox.left && chipBox.right <= listBox.right) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    list.scrollTo({
      left:
        list.scrollLeft +
        (chipBox.left - listBox.left) -
        (listBox.width - chipBox.width) / 2,
      behavior: reduced ? "auto" : "smooth",
    });
  }, [activeId]);

  return (
    <nav
      ref={navRef}
      className="history-contents"
      aria-label="History contents"
    >
      <ul ref={listRef}>
        {HISTORY_CONTENTS.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              data-contents-id={entry.id}
              className={entry.id === activeId ? "active" : undefined}
              aria-current={entry.id === activeId ? "true" : undefined}
              onClick={() => {
                setActiveId(entry.id);
                const target = document.getElementById(entry.id);
                target?.focus({ preventScroll: true });
                target?.scrollIntoView({ block: "start" });
              }}
            >
              {entry.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* Strata stack (v0.5.8): HTML rows in one file outline, so the
   text is the text alternative and mobile stacks naturally.
   Neutral slate only: anatomy green/amber/red and timeline
   blue/violet/pink already mean other things on this page, so
   meaning rides on labels, glyphs, and structure. Signed and
   risk text derive from the COMPARISON row for each band. */
function StrataGlyph({ signed }: { signed: boolean }) {
  return signed ? (
    <svg className="strata-glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="10" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M9.2 10.2l2 2 3.6-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.5 15.5L7 21l5-2.4L17 21l-1.5-5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg className="strata-glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="15.5" r="1.6" fill="currentColor" />
    </svg>
  );
}

function StrataBandRow({ band }: { band: StrataBand }) {
  const row = COMPARISON.find((entry) => entry.name === band.name);
  const signed = row?.signed.startsWith("Yes") ?? false;
  const risk = row?.privacyRisk.split(":")[0] ?? "";
  const duplicatesGps = band.name === "EXIF" || band.name === "XMP";
  return (
    <li className={`strata-band strata-band-${band.placement}`}>
      <span className="strata-band-main">
        <strong className="strata-band-name">{band.name}</strong>
        <span className="strata-band-role">{band.role}</span>
        {duplicatesGps && <span className="strata-dup-tag">GPS lives here</span>}
      </span>
      <span className="strata-band-meta">
        <span className="strata-signed">
          <StrataGlyph signed={signed} />
          {signed ? "Signed" : "Unsigned"}
        </span>
        <span className="strata-risk">Privacy risk: {risk}</span>
      </span>
    </li>
  );
}

function LayersStrata() {
  const fileBands = STRATA_BANDS.filter((band) => band.placement === "file");
  const sealBand = STRATA_BANDS.find((band) => band.placement === "seal");
  const detachedBand = STRATA_BANDS.find((band) => band.placement === "detached");
  return (
    <figure
      className="strata"
      aria-label="One photo file carrying several metadata layers at once: EXIF, IPTC, XMP, and an ICC profile as unsigned bands, a signed C2PA seal attached, and PNG text chunks shown apart because they belong in PNG files instead."
    >
      <div className="strata-file">
        <p className="strata-file-label">One photo file, several layers at once</p>
        {/* The dashed rail runs down the left of the EXIF to XMP
            bands with a tick into each GPS band, then continues
            to an elbow tick at the duplication note directly under
            XMP, so the note reads as tied to those two rows, not
            as a caption under the whole stack. */}
        <div className="strata-stack">
          <div className="strata-rail-group">
            <span className="strata-rail" aria-hidden="true">
              <span className="strata-rail-tick" />
            </span>
            <ul className="strata-bands">
              {fileBands.slice(0, 3).map((band) => (
                <StrataBandRow key={band.name} band={band} />
              ))}
            </ul>
          </div>
          <p className="strata-duplication">
            GPS written here and here: scrubbing one leaves the other.
          </p>
          <ul className="strata-bands strata-bands-tail">
            {fileBands.slice(3).map((band) => (
              <StrataBandRow key={band.name} band={band} />
            ))}
          </ul>
          {sealBand && (
            <ul className="strata-bands strata-seal-bands">
              <StrataBandRow band={sealBand} />
            </ul>
          )}
        </div>
      </div>
      {detachedBand && (
        <div className="strata-detached">
          <p className="strata-detached-label">In PNG files instead</p>
          <ul className="strata-bands">
            <StrataBandRow band={detachedBand} />
          </ul>
        </div>
      )}
      <figcaption className="strata-caption">
        No single file carries all six layers, and the fictional sample
        photo on this page carries EXIF and XMP only. The table below
        has the detail for each layer.
      </figcaption>
    </figure>
  );
}

export function HistoryPage({
  headingRef,
  toolPreset,
  active,
}: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  toolPreset: Preset;
  active: boolean;
}) {
  return (
    <article className="history">
      <header className="intro">
        <h1 ref={headingRef} tabIndex={-1}>
          Background &amp; history: how photos learned to talk
        </h1>
        <p>
          EXIF metadata was designed in 1995 so cameras and computers could
          agree about a photo. It now rides along on nearly every image
          shared online, carrying location, identity, and history its
          subjects never typed. This page traces how that happened, what
          the alternatives are, where the format failed, and what to do
          about it. Researched 2026-12-14; numbered references point to
          the sources at the end.
        </p>
      </header>

      {/* Direct child of the article, not the intro header: a sticky
          element cannot travel outside its parent box, and the bar
          must stick for the whole page (v0.5.12). */}
      <HistoryContents active={active} />

      <BasicsSection />

      <TimelineSection />

      <AnatomySection toolPreset={toolPreset} active={active} />

      <section className="card history-section" aria-labelledby="history-alternatives">
        <h2 id="history-alternatives" tabIndex={-1}>Alternatives, really layers</h2>
        <p>
          These systems are not replacements for each other; a single file
          commonly carries several at once, duplicating the same facts.
          The dividing line that matters: EXIF, IPTC, XMP, ICC, and PNG
          text are <strong>unsigned claims</strong> anyone can edit, while
          C2PA is a <strong>signed provenance manifest</strong> whose
          tampering is detectable. <SourceRefs ids={["c2pa-spec"]} />
        </p>
        <LayersStrata />
        <p className="scroll-hint" aria-hidden="true">Table scrolls sideways on narrow screens.</p>
        <div className="table-scroll" tabIndex={0}>
          <table className="history-table comparison-table">
            <caption>Metadata layers compared</caption>
            <thead>
              <tr>
                <th scope="col">Layer</th>
                <th scope="col">Purpose</th>
                <th scope="col">Written by</th>
                <th scope="col">Signed?</th>
                <th scope="col">Editable / strippable?</th>
                <th scope="col">Privacy risk</th>
                <th scope="col">Ref</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON.map((row) => (
                <tr key={row.name}>
                  <th scope="row">{row.name}</th>
                  <td>{row.purpose}</td>
                  <td>{row.writtenBy}</td>
                  <td>{row.signed}</td>
                  <td>{row.editable}</td>
                  <td>{row.privacyRisk}</td>
                  <td><SourceRefs ids={row.sourceIds} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card history-section" aria-labelledby="history-formats">
        <h2 id="history-formats" tabIndex={-1}>The file formats</h2>
        <p>
          Seven photo containers, one honesty rule. The support levels on
          the tool view are not a ranking of formats and not a to-do
          list order: they follow how each container stores metadata
          and whether that metadata can be rewritten without
          touching pixels, then proven by re-parsing the export.
          Where a container keeps metadata in separate segments,
          chunks, or extension blocks, scrubbing is safe. Where
          metadata items are located by offset tables, scrubbing
          ships only when in-place zeroing is proven against real
          decoders. Where the tags are the file structure itself,
          the rebuild is whitelist-only, and a file outside the
          whitelist is labeled read-only instead of quietly
          re-encoded. The layers
          above are what rides inside; these are the boxes.
        </p>
        <CatalogCards
          items={FORMATS.map((entry) => ({
            title: entry.title,
            body: `${entry.body} Metadata carrier: ${entry.carrier}.`,
            sourceIds: entry.sourceIds,
            tag: entry.compression,
            glyph: entry.glyph,
            footer: formatSupportFooter(entry),
            detail: entry.browser,
            dateChip: entry.dateChip,
            wide: entry.wide,
          }))}
        />
        <p className="history-note">
          MP4 and MOV are video, not photo formats, so they get no
          card or timeline marker above. Dates and metadata boxes
          are zeroed in place; size, media bytes, and chunk
          offsets never move. Timed data is kept and disclosed;
          fragmented, encrypted, and over-512 MB files are
          inspect-only.
        </p>
        <p className="history-note">
          Browser support checked against MDN 2026-12-31; support
          moves, most of all for AVIF and HEIC, so treat those lines
          as a dated snapshot. Format history dates are stable
          facts. The support line on each card is derived from the
          same function that drives the dropzone pills and the
          format matrix, so the three cannot disagree.
        </p>
      </section>

      <section className="card history-section" aria-labelledby="history-warts">
        <h2 id="history-warts" tabIndex={-1}>What failed</h2>
        <CatalogCards
          items={WARTS.map((wart) => ({
            ...wart,
            tag: wart.consequence,
            footer: wart.response,
          }))}
        />
      </section>

      <section className="card history-section" aria-labelledby="history-good">
        <h2 id="history-good" tabIndex={-1}>Good uses today</h2>
        <p>
          Metadata is not the enemy. Undisclosed metadata is. Kept
          deliberately, it earns its place:
        </p>
        <CatalogCards
          items={GOOD_USES.map((use) => ({
            ...use,
            tag: use.benefit,
          }))}
        />
      </section>

      <section className="card history-section" aria-labelledby="history-privacy">
        <h2 id="history-privacy" tabIndex={-1}>Privacy concerns, mapped to the presets</h2>
        <CatalogCards
          items={CONCERNS.map((concern) => ({
            ...concern,
            tag: concern.risk,
            footer: concern.mitigation,
            wide: concern.wide,
          }))}
        />
      </section>

      <section className="card history-section" aria-labelledby="history-what-to-do">
        <h2 id="history-what-to-do" tabIndex={-1}>What to do</h2>
        <ol className="advice-list">
          <li>
            <strong>Keep two copies.</strong> A private original with full
            metadata (your archive, your record) and a scrubbed copy for
            sharing. Scrubbing is one-way; archiving is not.
          </li>
          <li>
            <strong>Check before you share, not after.</strong> Especially
            direct file sends, marketplace listings, personal blogs, and
            anything showing children or a home.
          </li>
          <li>
            <strong>Don't rely on platform stripping.</strong> It varies
            by service, changes without notice, and does nothing for the
            file you email or host yourself.
          </li>
          <li>
            <strong>Mind the rights trade-off.</strong> Strip everything
            also removes creator, credit, and copyright. When attribution
            matters, use Edit-only or Custom to keep IPTC/XMP credit
            while removing GPS and serials.{" "}
            <SourceRefs ids={["iptc-standard"]} />
          </li>
          <li>
            <strong>Verify the export.</strong> A scrub you cannot check
            is a hope. The <a href="#/">tool view</a> re-parses every
            exported file and reports removed fields confirmed gone and
            pixels byte-identical. Use the Share-safe preset as the
            default and read the verification panel.
          </li>
        </ol>
        <p>
          <a className="button primary history-cta" href="#/">
            Open the tool
          </a>
        </p>
      </section>

      <section className="card history-section" aria-labelledby="history-sources">
        <h2 id="history-sources" tabIndex={-1}>Sources</h2>
        <p className="history-note">
          Researched 2026-12-14, format sources added 2026-12-31. Primary sources preferred; where
          secondary sources conflicted (GPS introduction version, Exif
          2.31 year), the timeline notes say so and follow CIPA's
          document numbers. External links open in a new tab; this page
          itself makes no network requests.
        </p>
        <ol className="source-list">
          {SOURCES.map((source) => (
            <li key={source.id} id={`source-${source.id}`}>
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                {source.label}
              </a>
            </li>
          ))}
        </ol>
      </section>
    </article>
  );
}
