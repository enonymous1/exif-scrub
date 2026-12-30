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
  { label: "SOI", states: same("start", "structural") },
  { label: "APP0 JFIF", states: same("kept", "keep") },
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
  { label: "EOI", states: same("end", "structural") },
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
    contains: "Make, model, orientation, exposure, timestamps, serials",
    states: {
      "share-safe": "Rebuilt: settings kept, identity/time removed",
      "strip-all": "Removed with the whole EXIF segment",
      "edit-only": "Kept; only your edits change",
    },
  },
  {
    block: "APP1 EXIF: GPS IFD",
    contains: "Latitude, longitude, altitude, direction, fix time",
    states: {
      "share-safe": "Removed",
      "strip-all": "Removed",
      "edit-only": "Kept",
    },
  },
  {
    block: "APP1 EXIF: MakerNote",
    contains: "Proprietary vendor blob, often a second serial copy",
    states: {
      "share-safe": "Removed",
      "strip-all": "Removed",
      "edit-only": "Kept",
    },
  },
  {
    block: "APP1 EXIF: 1st IFD",
    contains: "Embedded thumbnail preview",
    states: {
      "share-safe": "Removed",
      "strip-all": "Removed",
      "edit-only": "Kept",
    },
  },
  {
    block: "APP1 XMP",
    contains: "Descriptions, rights, edit history, mirrored GPS",
    states: {
      "share-safe": "Dropped",
      "strip-all": "Dropped",
      "edit-only": "Kept",
    },
  },
  {
    block: "APP13 IPTC",
    contains: "Creator, credit, copyright, caption",
    states: {
      "share-safe": "Dropped (keep via Custom for credit)",
      "strip-all": "Dropped, credit and copyright included",
      "edit-only": "Kept",
    },
  },
  {
    block: "APP2 ICC",
    contains: "Color profile",
    states: {
      "share-safe": "Kept, so colors stay correct",
      "strip-all": "Dropped; colors may shift",
      "edit-only": "Kept",
    },
  },
  {
    block: "SOS scan",
    contains: "Compressed pixels",
    states: {
      "share-safe": "Copied byte-identical, verified",
      "strip-all": "Copied byte-identical, verified",
      "edit-only": "Copied byte-identical, verified",
    },
  },
];
