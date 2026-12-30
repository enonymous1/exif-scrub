import type { Preset } from "./fields";

/* Per-preset state of each JPEG block, for the history page anatomy
   diagram. Derived from actual export behavior (lib/fields.ts
   keepSetForPreset + lib/metadata.ts export + lib/jpeg.ts splice):
   - Share-safe keeps low-risk fields only: ICC (low) stays, XMP/IPTC
     (medium or higher) drop, EXIF is rebuilt without high/medium tags.
   - Strip everything keeps nothing: EXIF segment is not emitted at
     all, ICC drops with the other metadata segments. SOI, APP0 JFIF,
     the SOS scan, and EOI are structural and always copied.
   - Edit only keeps every field; with no edits the EXIF segment is
     preserved byte-for-byte. */

export type AnatomyPreset = Exclude<Preset, "custom">;

/**
 * The history anatomy switcher starts from the tool's current
 * preset on each visit, so the diagram teaches the mapping the
 * user just chose. Custom has no single block state (it depends on
 * the per-field selection), so it maps to Share-safe, the default
 * teaching baseline. Switching in history never writes back to the
 * tool; it is a teaching view only.
 */
export function anatomyPresetForToolPreset(preset: Preset): AnatomyPreset {
  return preset === "custom" ? "share-safe" : preset;
}
export type AnatomyTone =
  | "structural"
  | "keep"
  | "rebuild"
  | "mixed"
  | "drop"
  | "pixels";

export interface AnatomyState {
  sub: string;
  tone: AnatomyTone;
}

export interface AnatomyBlock {
  label: string;
  states: Record<AnatomyPreset, AnatomyState>;
}

const same = (sub: string, tone: AnatomyTone): Record<AnatomyPreset, AnatomyState> => ({
  "share-safe": { sub, tone },
  "strip-all": { sub, tone },
  "edit-only": { sub, tone },
});

export const ANATOMY_SEGMENTS: AnatomyBlock[] = [
  { label: "SOI", states: same("Start of Image", "structural") },
  { label: "APP0 JFIF", states: same("basic header, kept", "keep") },
  {
    label: "APP1 EXIF",
    states: {
      "share-safe": { sub: "rebuilt", tone: "rebuild" },
      "strip-all": { sub: "dropped", tone: "drop" },
      "edit-only": { sub: "kept as-is", tone: "keep" },
    },
  },
  {
    label: "APP1 XMP",
    states: {
      "share-safe": { sub: "dropped*", tone: "drop" },
      "strip-all": { sub: "dropped", tone: "drop" },
      "edit-only": { sub: "kept", tone: "keep" },
    },
  },
  {
    label: "APP13 IPTC",
    states: {
      "share-safe": { sub: "dropped*", tone: "drop" },
      "strip-all": { sub: "dropped", tone: "drop" },
      "edit-only": { sub: "kept", tone: "keep" },
    },
  },
  {
    label: "APP2 ICC",
    states: {
      "share-safe": { sub: "kept*", tone: "keep" },
      "strip-all": { sub: "dropped", tone: "drop" },
      "edit-only": { sub: "kept", tone: "keep" },
    },
  },
  { label: "SOS scan", states: same("pixels, byte-identical", "pixels") },
  { label: "EOI", states: same("End of Image", "structural") },
];

export const ANATOMY_IFDS: AnatomyBlock[] = [
  {
    label: "0th IFD",
    states: {
      "share-safe": { sub: "make, model, orientation", tone: "mixed" },
      "strip-all": { sub: "removed", tone: "drop" },
      "edit-only": { sub: "kept as-is", tone: "keep" },
    },
  },
  {
    label: "Exif IFD",
    states: {
      "share-safe": { sub: "exposure kept · serials removed", tone: "mixed" },
      "strip-all": { sub: "removed", tone: "drop" },
      "edit-only": { sub: "kept as-is", tone: "keep" },
    },
  },
  {
    label: "GPS IFD",
    states: {
      "share-safe": { sub: "removed", tone: "drop" },
      "strip-all": { sub: "removed", tone: "drop" },
      "edit-only": { sub: "kept", tone: "keep" },
    },
  },
  {
    label: "MakerNote",
    states: {
      "share-safe": { sub: "removed", tone: "drop" },
      "strip-all": { sub: "removed", tone: "drop" },
      "edit-only": { sub: "kept", tone: "keep" },
    },
  },
  {
    label: "1st IFD",
    states: {
      "share-safe": { sub: "thumbnail removed", tone: "drop" },
      "strip-all": { sub: "thumbnail removed", tone: "drop" },
      "edit-only": { sub: "thumbnail kept", tone: "keep" },
    },
  },
];

export const ANATOMY_LEGEND: { tone: AnatomyTone; label: string }[] = [
  { tone: "keep", label: "Kept" },
  { tone: "rebuild", label: "Rebuilt (part kept, part removed)" },
  { tone: "drop", label: "Dropped" },
  { tone: "structural", label: "Structural (always copied)" },
];

export const ANATOMY_FOOTNOTES: Record<AnatomyPreset, string> = {
  "share-safe":
    "* XMP/IPTC/ICC follow your field selections; Share-safe drops XMP/IPTC and keeps ICC color.",
  "strip-all":
    "Strip everything drops every metadata segment, ICC color included; structure, the JFIF header, and pixels remain.",
  "edit-only":
    "Edit only keeps every segment; only fields you edit change, the rest stays byte-for-byte.",
};

export const ANATOMY_DESCRIPTIONS: Record<AnatomyPreset, string> = {
  "share-safe":
    "A JPEG is a sequence of segments. Share-safe rebuilds the APP1 EXIF segment keeping camera settings and removing GPS, MakerNote, and the embedded thumbnail; drops XMP and IPTC segments; keeps the ICC color profile; and copies the compressed SOS pixel data byte for byte.",
  "strip-all":
    "A JPEG is a sequence of segments. Strip everything drops the APP1 EXIF, XMP, IPTC, and ICC segments entirely, so no metadata remains; only the structural markers, the JFIF header, and the compressed SOS pixel data, copied byte for byte, are left.",
  "edit-only":
    "A JPEG is a sequence of segments. Edit only keeps every segment, EXIF with GPS, MakerNote, and thumbnail included, plus XMP, IPTC, and ICC; only fields you edit change, and the compressed SOS pixel data is copied byte for byte.",
};

export interface AnatomyTableRow {
  block: string;
  contains: string;
  states: Record<AnatomyPreset, string>;
}

export const ANATOMY_TABLE: AnatomyTableRow[] = [
  {
    block: "APP1 EXIF: 0th/Exif IFD",
    contains:
      "EXIF (Exchangeable Image File Format) camera tags; 0th IFD is the main directory, Exif IFD the settings sub-directory: make, model, orientation, exposure, timestamps, serials",
    states: {
      "share-safe": "Rebuilt: settings kept, identity/time removed",
      "strip-all": "Removed with the whole EXIF segment",
      "edit-only": "Kept; only your edits change",
    },
  },
  {
    block: "APP1 EXIF: GPS IFD",
    contains:
      "GPS (Global Positioning System) sub-directory: latitude, longitude, altitude, direction, fix time",
    states: {
      "share-safe": "Removed",
      "strip-all": "Removed",
      "edit-only": "Kept",
    },
  },
  {
    block: "APP1 EXIF: MakerNote",
    contains:
      "MakerNote: a proprietary vendor blob inside EXIF, often a second serial copy",
    states: {
      "share-safe": "Removed",
      "strip-all": "Removed",
      "edit-only": "Kept",
    },
  },
  {
    block: "APP1 EXIF: 1st IFD",
    contains:
      "1st IFD, the second directory: embedded thumbnail preview copy",
    states: {
      "share-safe": "Removed",
      "strip-all": "Removed",
      "edit-only": "Kept",
    },
  },
  {
    block: "APP1 XMP",
    contains:
      "XMP (Extensible Metadata Platform): descriptions, rights, edit history, mirrored GPS",
    states: {
      "share-safe": "Dropped",
      "strip-all": "Dropped",
      "edit-only": "Kept",
    },
  },
  {
    block: "APP13 IPTC",
    contains:
      "IPTC (International Press Telecommunications Council) newsroom fields in APP13: creator, credit, copyright, caption",
    states: {
      "share-safe": "Dropped (keep via Custom for credit)",
      "strip-all": "Dropped, credit and copyright included",
      "edit-only": "Kept",
    },
  },
  {
    block: "APP2 ICC",
    contains:
      "ICC (International Color Consortium) color profile: how pixel values map to real colors",
    states: {
      "share-safe": "Kept, so colors stay correct",
      "strip-all": "Dropped; colors may shift",
      "edit-only": "Kept",
    },
  },
  {
    block: "SOS scan",
    contains: "SOS (Start of Scan): the compressed pixels themselves",
    states: {
      "share-safe": "Copied byte-identical, verified",
      "strip-all": "Copied byte-identical, verified",
      "edit-only": "Copied byte-identical, verified",
    },
  },
];

/* ------------------------------------------------------------------ */
/* Proportional segment bar (v0.5.4)                                   */
/* ------------------------------------------------------------------ */

/**
 * The fictional sample file (tests/fixtures/sample.jpg, the same
 * metadata the in-browser sample carries) cut into its real
 * segments, in file order. Sizes are guard-tested against the
 * fixture and against real preset exports of it, so the bar cannot
 * drift from the truth: Share-safe rebuilds the 4,126 B EXIF
 * segment down to 274 B (thumbnail and identity tags gone) and
 * drops XMP and the comment; Strip everything removes all three;
 * Edit only keeps the file whole. The sample carries no IPTC or
 * ICC segment, so the bar shows none; the diagram above shows
 * where they would sit. Segment order here is the sample's real
 * order (XMP and comment before EXIF), not the diagram's tidy one.
 */
export interface SampleSlice {
  label: string;
  bytes: number;
  /** Bytes remaining under each preset; 0 means dropped. */
  keptBytes: Record<AnatomyPreset, number>;
  tone: AnatomyTone;
}

export const SAMPLE_TOTAL_BYTES = 26711;

export const SAMPLE_SLICES: SampleSlice[] = [
  {
    label: "SOI",
    bytes: 2,
    keptBytes: { "share-safe": 2, "strip-all": 2, "edit-only": 2 },
    tone: "structural",
  },
  {
    label: "APP0 JFIF",
    bytes: 18,
    keptBytes: { "share-safe": 18, "strip-all": 18, "edit-only": 18 },
    tone: "keep",
  },
  {
    label: "APP1 XMP",
    bytes: 569,
    keptBytes: { "share-safe": 0, "strip-all": 0, "edit-only": 569 },
    tone: "drop",
  },
  {
    label: "Comment",
    bytes: 28,
    keptBytes: { "share-safe": 0, "strip-all": 0, "edit-only": 28 },
    tone: "drop",
  },
  {
    label: "APP1 EXIF",
    bytes: 4126,
    keptBytes: { "share-safe": 274, "strip-all": 0, "edit-only": 4126 },
    tone: "rebuild",
  },
  {
    label: "Coding tables",
    bytes: 589,
    keptBytes: { "share-safe": 589, "strip-all": 589, "edit-only": 589 },
    tone: "structural",
  },
  {
    label: "SOS scan",
    bytes: 21379,
    keptBytes: { "share-safe": 21379, "strip-all": 21379, "edit-only": 21379 },
    tone: "pixels",
  },
];

/** Resulting file size under a preset, from the slice data. */
export function sampleResultBytes(preset: AnatomyPreset): number {
  return SAMPLE_SLICES.reduce(
    (sum, slice) => sum + slice.keptBytes[preset],
    0,
  );
}
