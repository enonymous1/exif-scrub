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

/* ------------------------------------------------------------------ */
/* Segment card detail panel (v0.5.6)                                  */
/* ------------------------------------------------------------------ */

/**
 * One detail record per segment card in the diagram (IFD cards
 * have their own records at the end of this file, v0.5.7). Marker codes and identifier strings are
 * guard-tested against the parser constants in lib/jpeg.ts, sample
 * presence against the sample slice data above, and each preset
 * outcome against the block state tone, so the panel cannot drift
 * from the diagram, bar, or table. Field lists were source-checked
 * 2026-12-30: JFIF header order (version, density unit, X/Y
 * density, thumbnail width/height), IPTC in Photoshop resource
 * 0x0404, ICC chunk sequence/total bytes after the identifier and
 * the 128-byte profile header with acsp signature, and the SOS
 * scan header layout (component count, per-component selectors,
 * spectral selection, successive approximation).
 */
export interface AnatomyDetail {
  /** Diagram card label this record belongs to. */
  label: string;
  fullName: string;
  definition: string;
  /** Second marker byte; the marker is FF followed by this byte. */
  marker: number;
  /** Payload identifier shown with NUL bytes as \0, or null. */
  identifier: string | null;
  always: string;
  commonly: string;
  /** In the fictional sample file, per the slice data above. */
  inSample: boolean;
  sampleNote: string;
  outcomes: Record<AnatomyPreset, string>;
}

const keptEveryPreset = (what: string): Record<AnatomyPreset, string> => ({
  "share-safe": what,
  "strip-all": what,
  "edit-only": what,
});

export const ANATOMY_DETAILS: AnatomyDetail[] = [
  {
    label: "SOI",
    fullName: "Start of Image",
    definition:
      "The two bytes that open every JPEG. File-type detection reads them as the JPEG magic number; a file without them is not a JPEG.",
    marker: 0xd8,
    identifier: null,
    always: "Nothing. It is a flag, not a container: no length, no payload.",
    commonly: "Followed by APP0 JFIF or APP1 EXIF as the first segment.",
    inSample: true,
    sampleNote: "Present, 2 B, the first slice in the bar above.",
    outcomes: keptEveryPreset(
      "Structural: copied unchanged under every preset.",
    ),
  },
  {
    label: "APP0 JFIF",
    fullName: "JPEG File Interchange Format",
    definition:
      "The basic JPEG header. It says how to read pixel density and may carry a small uncompressed thumbnail. An extension variant starts JFXX instead and carries a thumbnail in another form.",
    marker: 0xe0,
    identifier: "JFIF\\0",
    always:
      "A 14-byte header after the identifier, in order: JFIF version (usually 1.1 or 1.2), density unit (none, dots per inch, or dots per centimeter), X density, Y density, thumbnail width, thumbnail height.",
    commonly:
      "Zero thumbnail dimensions and no thumbnail in camera and phone files; density often 72 by 72, or 1 by 1 for aspect ratio only. No identity or location data, but a JFIF thumbnail, when present, is a second image copy like the EXIF thumbnail.",
    inSample: true,
    sampleNote: "Present, 18 B, header only with no thumbnail.",
    outcomes: keptEveryPreset(
      "Kept byte-for-byte under every preset, Strip everything included.",
    ),
  },
  {
    label: "APP1 EXIF",
    fullName: "Exchangeable Image File Format",
    definition:
      "The camera metadata block. After the identifier sits a TIFF structure: byte order (II little-endian or MM big-endian), the number 42, and an offset to the 0th IFD. The IFD row under the diagram shows its directories.",
    marker: 0xe1,
    identifier: "Exif\\0\\0",
    always:
      "The TIFF structure; in practice a 0th IFD (make, model, orientation, resolution, software, date and time, artist, copyright) and usually an Exif IFD (exposure, ISO, focal length, timestamps, serials, MakerNote pointer).",
    commonly:
      "A GPS IFD, an Interop IFD, a MakerNote vendor blob, and a 1st IFD with an embedded thumbnail. One segment holds at most about 64 KB, so thumbnail and MakerNote compete for that space.",
    inSample: true,
    sampleNote: "Present, 4,126 B, 15.4% of the sample file.",
    outcomes: {
      "share-safe":
        "Rebuilt keeping low-risk camera settings only; in the sample, 4,126 B down to 274 B.",
      "strip-all": "Dropped: no EXIF segment is emitted at all.",
      "edit-only":
        "Kept byte-for-byte unless you edit a field, then rebuilt with only that change.",
    },
  },
  {
    label: "APP1 XMP",
    fullName: "Extensible Metadata Platform",
    definition:
      "Adobe's XML metadata packet. It shares the APP1 marker with EXIF and is told apart by its identifier, a namespace URI ending in a NUL byte. Oversized packets continue in extension segments.",
    marker: 0xe1,
    identifier: "http://ns.adobe.com/xap/1.0/\\0",
    always:
      "An RDF/XML packet, usually wrapped in xpacket processing instructions with padding so editors can rewrite it in place.",
    commonly:
      "Description, creator, rights, rating, label, edit history, and EXIF/GPS values mirrored by editors, which is why scrubbing EXIF alone can leave location behind.",
    inSample: true,
    sampleNote: "Present, 569 B, 2.1% of the sample file.",
    outcomes: {
      "share-safe": "Dropped, mirrored GPS and edit history included.",
      "strip-all": "Dropped with every other metadata segment.",
      "edit-only": "Kept. Its contents are displayed in the tool, not edited.",
    },
  },
  {
    label: "APP13 IPTC",
    fullName: "International Press Telecommunications Council",
    definition:
      "Newsroom metadata, carried inside Photoshop image resource blocks. The IPTC data itself lives in resource 0x0404, as record and dataset tagged fields.",
    marker: 0xed,
    identifier: "Photoshop 3.0\\0",
    always:
      "Photoshop resource blocks; IPTC datasets when present, such as headline, caption, byline, credit, copyright, keywords, and location shown.",
    commonly:
      "Credit and caption fields from newsroom workflows. Removing the segment removes legitimate credit along with anything sensitive, which is the trade-off to weigh.",
    inSample: false,
    sampleNote:
      "Absent: the fictional sample has no IPTC segment, so the bar above shows none.",
    outcomes: {
      "share-safe": "Dropped. Keep it via Custom when credit matters.",
      "strip-all": "Dropped, credit and copyright included.",
      "edit-only": "Kept as written.",
    },
  },
  {
    label: "APP2 ICC",
    fullName: "International Color Consortium profile",
    definition:
      "The color profile: how pixel values map to real colors. After the identifier come two bytes, this chunk's sequence number and the total chunk count, because a profile can split across several APP2 segments.",
    marker: 0xe2,
    identifier: "ICC_PROFILE\\0",
    always:
      "A 128-byte profile header (size, preferred color management module, version, device class, color space, profile connection space, creation date, and the signature acsp) plus a tag table.",
    commonly:
      "An sRGB or Display P3 profile from phones and cameras, sometimes a small matrix profile, sometimes a large lookup-table profile. It describes color behavior, not the photographer; its creation date is the profile's, not the photo's.",
    inSample: false,
    sampleNote:
      "Absent: the fictional sample has no ICC segment, so the bar above shows none.",
    outcomes: {
      "share-safe": "Kept, so colors stay correct after scrubbing.",
      "strip-all": "Dropped; colors may shift on wide-gamut photos.",
      "edit-only": "Kept as written.",
    },
  },
  {
    label: "SOS scan",
    fullName: "Start of Scan",
    definition:
      "Where the compressed pixels begin. A short scan header (component count, per-component ID and Huffman table selectors, spectral selection, successive approximation) is followed by entropy-coded data until EOI.",
    marker: 0xda,
    identifier: null,
    always:
      "The pixels, compressed. No metadata fields. Inside the data, FF 00 byte stuffing stops compressed bytes faking a marker, and restart markers FF D0 to FF D7 may appear. The coding tables just before it (quantization, Huffman, frame header) are their own slice in the bar above.",
    commonly:
      "Most of the file: 80% of the small sample here, a smaller share of a large photo as metadata stays roughly fixed.",
    inSample: true,
    sampleNote: "Present, 21,379 B, 80.0% of the sample file.",
    outcomes: keptEveryPreset(
      "Kept byte-identical under every preset and verified by re-parsing the export; the tool never re-encodes.",
    ),
  },
  {
    label: "EOI",
    fullName: "End of Image",
    definition:
      "The two bytes that close the JPEG. Anything after them is trailing data some tools append and most readers ignore.",
    marker: 0xd9,
    identifier: null,
    always: "Nothing. It is a flag, not a container: no length, no payload.",
    commonly:
      "The last two bytes of the file. The parser treats SOS through end of file as the scan, so EOI and any trailing bytes ride inside that copied range.",
    inSample: true,
    sampleNote: "Present as the final bytes of the scan slice.",
    outcomes: keptEveryPreset(
      "Structural: copied unchanged under every preset.",
    ),
  },
];

/* ------------------------------------------------------------------ */
/* IFD card detail panel (v0.5.7)                                      */
/* ------------------------------------------------------------------ */

/**
 * One detail record per IFD card in the second diagram row. IFDs
 * have no marker bytes, so the panel shows how each directory is
 * reached instead: the TIFF header offset (0th IFD), pointer tags
 * in the parent directory (ExifTag 0x8769, GPSTag 0x8825,
 * MakerNote 0x927C, guard-tested against the tag-name table in
 * lib/exif-tags.ts), or the next-IFD offset (1st IFD). Sample
 * presence and tag counts are guard-tested against the sample
 * fixture's TIFF structure, and each preset outcome against the
 * block state tone. The 12-byte entry structure (tag, type,
 * count, value or offset) is the TIFF/EXIF standard layout the
 * own writer in lib/exif-writer.ts emits.
 */
export interface AnatomyIfdDetail {
  /** Diagram card label this record belongs to. */
  label: string;
  fullName: string;
  definition: string;
  /** Pointer tag in the parent IFD, or null when reached by offset. */
  pointerTag: number | null;
  reachedVia: string;
  structure: string;
  always: string;
  commonly: string;
  /** In the fictional sample file, per its TIFF structure. */
  inSample: boolean;
  sampleNote: string;
  outcomes: Record<AnatomyPreset, string>;
}

const ENTRY_STRUCTURE =
  "A 2-byte entry count, then one 12-byte entry per tag (2-byte tag ID, 2-byte type, 4-byte value count, 4-byte value or offset to it), then a 4-byte offset to the next IFD, or zero when there is none. Values longer than 4 bytes live elsewhere in the block and are pointed to.";

export const ANATOMY_IFD_DETAILS: AnatomyIfdDetail[] = [
  {
    label: "0th IFD",
    fullName: "Main image directory (Image File Directory 0)",
    definition:
      "The main EXIF directory, and the root of the TIFF structure: the other directories hang off pointer tags inside it or off the offset after it. Despite the name it is the first directory in the file.",
    pointerTag: null,
    reachedVia:
      "The TIFF header inside APP1 EXIF: byte order (II or MM), the number 42, then a 4-byte offset to this directory, counted from the start of the TIFF header.",
    structure: ENTRY_STRUCTURE,
    always:
      "In practice: make, model, orientation, X/Y resolution, resolution unit, software, and date and time. The pointer tags to the Exif and GPS directories also live here when those exist.",
    commonly:
      "Image description, artist, copyright, host computer, and white point. Make, model, software, artist, and timestamps are identity and time data, which is why this directory is rebuilt rather than kept whole.",
    inSample: true,
    sampleNote:
      "Present with 14 tags, including the Exif and GPS pointer tags.",
    outcomes: {
      "share-safe":
        "Rebuilt: orientation and resolution kept, make, model, software, artist, and timestamps removed.",
      "strip-all": "Removed with the whole EXIF segment.",
      "edit-only":
        "Kept byte-for-byte unless you edit a field, then rebuilt with only that change.",
    },
  },
  {
    label: "Exif IFD",
    fullName: "Exchangeable Image File Format settings directory",
    definition:
      "The camera-settings sub-directory: how the photo was taken. It is where most low-risk exposure data sits, next to some of the most identifying tags in the file.",
    pointerTag: 0x8769,
    reachedVia:
      "Pointer tag 0x8769 (ExifTag) in the 0th IFD; its value is the offset of this directory.",
    structure: ENTRY_STRUCTURE,
    always:
      "In practice: EXIF version, date and time original and digitized, exposure time, f-number, ISO, focal length, flash, metering mode, and pixel dimensions.",
    commonly:
      "Body and lens serial numbers, lens make and model, unique image ID, user comment, and the MakerNote pointer tag. Serials and the unique ID are high risk even though the exposure settings beside them are low risk.",
    inSample: true,
    sampleNote:
      "Present with 22 tags, including a fictional serial and MakerNote.",
    outcomes: {
      "share-safe":
        "Rebuilt: exposure, ISO, and focal length kept; serials, unique image ID, timestamps, and MakerNote removed.",
      "strip-all": "Removed with the whole EXIF segment.",
      "edit-only":
        "Kept byte-for-byte unless you edit a field, then rebuilt with only that change.",
    },
  },
  {
    label: "GPS IFD",
    fullName: "Global Positioning System directory",
    definition:
      "The location sub-directory. Every tag in it describes where or when the photo was taken, so there is no low-risk subset to keep.",
    pointerTag: 0x8825,
    reachedVia:
      "Pointer tag 0x8825 (GPSTag) in the 0th IFD; its value is the offset of this directory.",
    structure: ENTRY_STRUCTURE,
    always:
      "When present: GPS version, latitude and longitude as degrees, minutes, and seconds rationals with hemisphere refs, and usually altitude with its ref.",
    commonly:
      "Direction, speed, destination coordinates, fix timestamp and date, and processing method. A mirrored copy often also sits in XMP, which Share-safe drops at the same time.",
    inSample: true,
    sampleNote:
      "Present with 10 tags at Null Island, 0 degrees latitude and longitude, a fictional location.",
    outcomes: {
      "share-safe": "Removed whole, pointer tag included.",
      "strip-all": "Removed with the whole EXIF segment.",
      "edit-only": "Kept as written; the tool displays it, not edits it.",
    },
  },
  {
    label: "MakerNote",
    fullName: "Manufacturer note (proprietary vendor blob)",
    definition:
      "One tag reserved for the camera maker to fill with undocumented binary data. It is not a directory the standard defines; vendors often put a private tag structure, shutter counts, focus data, and a second copy of the body serial inside.",
    pointerTag: 0x927c,
    reachedVia:
      "Tag 0x927C (MakerNote) in the Exif IFD, type UNDEFINED; its value is an offset to the vendor bytes. Some vendors start with a maker name, others with a private header.",
    structure:
      "Vendor-defined. Internal offsets may be counted from the start of the TIFF header, the start of the MakerNote, or somewhere else, and the convention differs by maker, which is the internal-offset caveat: rewriting surrounding EXIF can leave its pointers dangling.",
    always:
      "Nothing the standard requires; contents are whatever the maker chose to record.",
    commonly:
      "A second serial copy, shutter count, lens data, and focus points. Clearing the named serial tag while leaving MakerNote can leave the serial recoverable, so it is removed wholesale rather than field by field.",
    inSample: true,
    sampleNote:
      "Present in the sample Exif IFD as fictional vendor bytes.",
    outcomes: {
      "share-safe": "Removed whole, never parsed field by field.",
      "strip-all": "Removed with the whole EXIF segment.",
      "edit-only":
        "Kept byte-for-byte; after other edits its internal offsets may not line up, as disclosed.",
    },
  },
  {
    label: "1st IFD",
    fullName: "Thumbnail directory (Image File Directory 1)",
    definition:
      "The second directory in the TIFF chain, describing an embedded thumbnail: a complete small preview copy of the photo inside the metadata block.",
    pointerTag: null,
    reachedVia:
      "The next-IFD offset after the 0th IFD entries; zero means no thumbnail directory. It is chained, not pointed to by a tag.",
    structure: ENTRY_STRUCTURE,
    always:
      "When present: compression, resolution tags, and either JPEG interchange format offset and length pointing at a small JPEG, or strip offsets for uncompressed thumbnail rows.",
    commonly:
      "A 160 by 120 JPEG preview. It can show the photo before cropping or editing, and it survives tools that scrub tags but forget the thumbnail, which is why removal drops this whole directory.",
    inSample: true,
    sampleNote:
      "Present with 6 tags pointing at an embedded thumbnail copy.",
    outcomes: {
      "share-safe": "Removed whole, thumbnail bytes included.",
      "strip-all": "Removed with the whole EXIF segment.",
      "edit-only": "Kept as written, thumbnail included.",
    },
  },
];
