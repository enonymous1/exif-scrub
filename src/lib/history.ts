/* Background & history content, as typed data so tests can guard it:
   timeline chronology, every entry sourced, every source https.
   Researched 2026-12-14 against the primary sources listed below.
   Two date discrepancies found in secondary sources are resolved in
   the timeline notes (GPS version; Exif 2.31 year). */

import {
  FORMAT_LABELS,
  FORMAT_ORDER,
  SUPPORT_ACTIONS,
  supportFor,
  type ImageFormat,
} from "./format";

export interface Source {
  id: string;
  label: string;
  url: string;
}

export const SOURCES: Source[] = [
  {
    id: "cipa-standards",
    label: "CIPA Standards List: Exif Version 3.1 (CIPA DC-008-Translation-2026, published 2026-01-30)",
    url: "https://www.cipa.jp/e/std/std-sec.html",
  },
  {
    id: "cipa-history",
    label: "CIPA Standards Update History: DC-008 publication dates (2.3 in 2010, 3.0 in 2023, 3.1 in 2026)",
    url: "https://www.cipa.jp/e/std/history_sec.html",
  },
  {
    id: "exiftool-gps",
    label: "ExifTool Tag Names: GPS Tags (GPS IFD structure and tag IDs)",
    url: "https://exiftool.org/TagNames/GPS.html",
  },
  {
    id: "iptc-standard",
    label: "IPTC Photo Metadata Standard (Core + Extension schemas, built on legacy IPTC-IIM, implemented in XMP)",
    url: "https://iptc.org/standards/photo-metadata/iptc-standard/",
  },
  {
    id: "adobe-xmp",
    label: "Adobe XMP Specifications: ISO 16684-1 data model, serialization, core properties",
    url: "https://developer.adobe.com/xmp/docs/xmp-specifications/",
  },
  {
    id: "adobe-xmp-intro",
    label: "Adobe: XMP (Extensible Metadata Platform), ISO standard 16684-1 since early 2012",
    url: "https://developer.adobe.com/xmp/docs/",
  },
  {
    id: "c2pa-spec",
    label: "C2PA Technical Specification: Content Credentials, signed manifests and tamper-evidence",
    url: "https://spec.c2pa.org/specifications/specifications/2.3/specs/ContentCredentials.html",
  },
  {
    id: "png-spec",
    label: "W3C Portable Network Graphics (PNG) Specification: tEXt/zTXt/iTXt text chunks, eXIf, iCCP",
    url: "https://www.w3.org/TR/2023/WD-png-3-20230720/",
  },
  {
    id: "microsoft-image-properties",
    label: "Microsoft Learn: ImageProperties (camera, date taken, latitude and longitude properties Windows exposes)",
    url: "https://learn.microsoft.com/en-us/uwp/api/windows.storage.fileproperties.imageproperties?view=winrt-26100",
  },
  {
    id: "apple-preview-inspector",
    label: "Apple Support: View information about PDFs and images in Preview on Mac (Tools, Show Inspector, More info)",
    url: "https://support.apple.com/en-il/guide/preview/prvw9c94f0a4/mac",
  },
  {
    id: "apple-iphone-photo-info",
    label: "Apple Support: See photo and video information on iPhone (swipe up or tap the info button)",
    url: "https://support.apple.com/en-bw/guide/iphone/iph0edb9c18f/ios",
  },
  {
    id: "google-photos-about",
    label: "Google Photos Help: photo information on Android (open the photo, tap More, then About)",
    url: "https://support.google.com/photos/answer/15532903?co=GENIE.Platform%3DAndroid",
  },
  {
    id: "jpeg-spec",
    label: "ITU-T Recommendation T.81: JPEG still-image compression standard (1992)",
    url: "https://www.itu.int/rec/T-REC-T.81/en",
  },
  {
    id: "webp-rfc",
    label: "IETF RFC 9649: WebP Image Format (RIFF container, VP8/VP8L, EXIF and XMP chunks)",
    url: "https://www.rfc-editor.org/rfc/rfc9649.html",
  },
  {
    id: "gif-spec",
    label: "CompuServe GIF89a Specification: comment, plain-text, and application extensions",
    url: "https://www.w3.org/Graphics/GIF/spec-gif89a.txt",
  },
  {
    id: "tiff-spec",
    label: "Library of Congress: TIFF (Tagged Image File Format) 6.0 format description",
    url: "https://www.loc.gov/preservation/digital/formats/fdd/fdd000022.shtml",
  },
  {
    id: "heif-iso",
    label: "ISO/IEC 23008-12: High Efficiency Image File Format (HEIF), standard landing page, full text paywalled",
    url: "https://www.iso.org/standard/66067.html",
  },
  {
    id: "avif-spec",
    label: "Alliance for Open Media: AV1 Image File Format (AVIF) specification",
    url: "https://aomediacodec.github.io/av1-avif/v1.2.0.html",
  },
  {
    id: "mdn-image-formats",
    label: "MDN Web Docs: Image file type and format guide (browser support, checked 2026-12-31)",
    url: "https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Image_types",
  },
];

export function sourceById(id: string): Source {
  const source = SOURCES.find((entry) => entry.id === id);
  if (!source) throw new Error(`unknown source id: ${id}`);
  return source;
}

/* The basics (v0.6.1): a beginner front door at the top of the
   history page. Category rows are the tool's real display groups
   (GROUP_ORDER in lib/fields.ts, minus File facts) in plain words,
   guard-tied to the groups and to representative field risks so
   the beginner table cannot drift from what the tool shows. */
export interface BasicsCategory {
  /** Exact display group name from GROUP_ORDER. */
  group: string;
  plain: string;
  examples: string;
  /** Typical risk wording; mixed groups say so. */
  risk: string;
  /** Representative fields whose classifier risk backs the wording. */
  representatives: { name: string; risk: "high" | "medium" | "low" }[];
}

export const BASICS_CATEGORIES: BasicsCategory[] = [
  {
    group: "Location (GPS)",
    plain: "Where the photo was taken",
    examples: "Latitude, longitude, altitude, direction, fix time",
    risk: "High",
    representatives: [{ name: "GPSLatitude", risk: "high" }],
  },
  {
    group: "Camera & identity",
    plain: "Which camera, and whose",
    examples: "Make, model, lens, serial numbers, owner name, MakerNote",
    risk: "Medium to high",
    representatives: [
      { name: "Model", risk: "medium" },
      { name: "BodySerialNumber", risk: "high" },
    ],
  },
  {
    group: "Dates & software",
    plain: "When, and what touched it since",
    examples: "Date taken, date edited, timezone offset, editing software",
    risk: "Medium",
    representatives: [{ name: "DateTimeOriginal", risk: "medium" }],
  },
  {
    group: "Exposure & image",
    plain: "How the shot was taken",
    examples: "Aperture, shutter speed, ISO, focal length, orientation, dimensions",
    risk: "Low",
    representatives: [{ name: "FNumber", risk: "low" }],
  },
  {
    group: "Description & rights",
    plain: "Words people added",
    examples: "Caption, title, keywords, copyright, artist credit",
    risk: "Medium, higher with names or contact details",
    representatives: [
      { name: "ImageDescription", risk: "medium" },
      { name: "CopyrightNotice", risk: "high" },
    ],
  },
  {
    group: "XMP",
    plain: "A second, software-written packet",
    examples: "Creator, edit history, document IDs, a second copy of GPS",
    risk: "Medium to high",
    representatives: [
      { name: "History", risk: "medium" },
      { name: "DocumentID", risk: "high" },
    ],
  },
  {
    group: "IPTC",
    plain: "The editorial layer",
    examples: "Byline, credit, caption, keywords, location shown",
    risk: "Medium to high",
    representatives: [
      { name: "Caption", risk: "medium" },
      { name: "Byline", risk: "high" },
    ],
  },
  {
    group: "Color profile",
    plain: "How colors should be shown",
    examples: "ICC profile name and rendering data",
    risk: "Low",
    representatives: [{ name: "ICCProfile", risk: "low" }],
  },
  {
    group: "Thumbnail",
    plain: "A small preview inside the file",
    examples: "Embedded JPEG preview, often made before any crop",
    risk: "High",
    representatives: [{ name: "Thumbnail", risk: "high" }],
  },
  {
    group: "Other metadata",
    plain: "Anything the tool cannot name",
    examples: "Unknown tags and extra segments, listed rather than hidden",
    risk: "Medium",
    representatives: [{ name: "MysteryTag", risk: "medium" }],
  },
];

export interface DeviceViewStep {
  platform: string;
  steps: string;
  shows: string;
  sourceIds: string[];
}

/* How to view steps, checked against vendor documentation
   2026-12-30. Built-in viewers show a summary, never the whole
   file, so each row says what it leaves out. */
export const DEVICE_VIEW_STEPS: DeviceViewStep[] = [
  {
    platform: "Windows",
    steps:
      "In File Explorer, right-click the photo, choose Properties, then open the Details tab and scroll to the Camera and GPS sections.",
    shows:
      "A summary: date taken, camera maker and model, exposure settings, and GPS when Windows reads it. Fields Windows does not list can still be in the file, and typing into a value here edits the file, so look without clicking into values.",
    sourceIds: ["microsoft-image-properties"],
  },
  {
    platform: "macOS",
    steps:
      "Open the photo in Preview, choose Tools, then Show Inspector, and open the More info pane. Its tabs split the data into EXIF, GPS, IPTC, and TIFF views.",
    shows:
      "The fuller built-in route. Finder Get Info shows only a fraction by comparison. A GPS tab appears when the photo carries location data.",
    sourceIds: ["apple-preview-inspector"],
  },
  {
    platform: "iPhone",
    steps:
      "Open the photo in Photos, then swipe up on it or tap the info button.",
    shows:
      "The device, date and time, lens and camera details, file size, and a map when a location was saved. It is a summary, not the full field list.",
    sourceIds: ["apple-iphone-photo-info"],
  },
  {
    platform: "Android",
    steps:
      "In Google Photos, open the photo, tap More (the three dots), then About. On Samsung phones, Gallery uses More options, then Details. Swiping up on the photo often opens the same panel.",
    shows:
      "Date, location when saved, and some file and camera details. Menus and fields vary by maker and app version more than on the other platforms.",
    sourceIds: ["google-photos-about"],
  },
];

export type TimelineCategory = "exif" | "layer" | "practice";

export const TIMELINE_CATEGORIES: { id: TimelineCategory; label: string }[] = [
  { id: "exif", label: "Exif release" },
  { id: "layer", label: "Other metadata layer" },
  { id: "practice", label: "Era and practice" },
];

export interface TimelineEntry {
  /** Sortable year (era entries use their start year). */
  year: number;
  category: TimelineCategory;
  dateLabel: string;
  title: string;
  body: string;
  sourceIds: string[];
}

export const TIMELINE: TimelineEntry[] = [
  {
    year: 1995,
    category: "exif",
    dateLabel: "October 1995",
    title: "Exif 1.0: a camera convenience",
    body: "JEIDA (the Japan Electronic Industries Development Association, later part of JEITA) publishes the first Exchangeable Image File Format. It borrows TIFF's tag-directory structure and defines basic tags (make, model, orientation, capture time) so early digital cameras and the software reading their cards could agree on what a photo was. No GPS, no privacy model: the imagined reader was your own computer.",
    sourceIds: ["cipa-standards"],
  },
  {
    year: 1997,
    category: "exif",
    dateLabel: "November 1997",
    title: "Exif 2.0: GPS and thumbnails arrive",
    body: "Version 2.0 adds the GPS Info IFD (a whole sub-directory for latitude, longitude, altitude, and fix time), sRGB color space, and compressed embedded thumbnails. GPS in 1997 meant a professional camera paired with an external receiver. Location was a specialist feature, designed decades before every phone would fill it in by default. Note: some secondary sources credit the GPS IFD to 2.1 (June 1998), which documented the structure further; CIPA's own version overview places its introduction in 2.0.",
    sourceIds: ["cipa-standards", "exiftool-gps"],
  },
  {
    year: 2001,
    category: "layer",
    dateLabel: "2001",
    title: "Adobe XMP: metadata as XML",
    body: "Adobe introduces the Extensible Metadata Platform: metadata as an RDF/XML packet that can carry almost any schema (descriptions, rights, edit history, ratings) inside JPEG, TIFF, PNG, and more, or in a sidecar file. Where Exif is a fixed tag dictionary written by the camera, XMP is an extensible container written by software. It later becomes ISO 16684-1 (2012).",
    sourceIds: ["adobe-xmp", "adobe-xmp-intro"],
  },
  {
    year: 2002,
    category: "exif",
    dateLabel: "April 2002",
    title: "Exif 2.2: Exif Print",
    body: "JEITA's 2.2 ('Exif Print') adds print-output rendering tags so printers could reproduce a scene as the camera intended. It is a good specimen of the era's priorities: the standard optimized for getting photos off the camera and onto paper, not for what happens when a photo is published to the world.",
    sourceIds: ["cipa-standards"],
  },
  {
    year: 2004,
    category: "layer",
    dateLabel: "2004",
    title: "IPTC Core: the editorial layer",
    body: "The IPTC Photo Metadata Standard's Core schema (first released October 2004, on the legacy of the older IPTC-IIM binary block) standardizes the fields a person adds: creator, credit line, copyright notice, caption, keywords, location shown. News agencies and stock libraries adopt it because rights and attribution need to travel with the file. Modern IPTC is implemented as XMP properties, so the same information can exist in two blocks at once.",
    sourceIds: ["iptc-standard"],
  },
  {
    year: 2007,
    category: "practice",
    dateLabel: "2007 onward",
    title: "The smartphone era: GPS by default",
    body: "Phones put a GPS receiver, a camera, and an internet connection in one device, and camera apps begin writing precise coordinates into every photo unless location permission is turned off. A tag designed for surveying gear becomes a home address attached to family snapshots. Nothing in the format changed; everything about who writes it, and who can read it, did.",
    sourceIds: ["exiftool-gps"],
  },
  {
    year: 2010,
    category: "exif",
    dateLabel: "26 April 2010",
    title: "Exif 2.3: lens and ISO detail",
    body: "CIPA and JEITA jointly publish 2.3 (CIPA DC-008-2010), merging Exif Print into the main specification and adding revised ISO speed tags and lens information, including lens serial numbers. The standard keeps getting better at identifying exactly which hardware took a photo.",
    sourceIds: ["cipa-history"],
  },
  {
    year: 2010,
    category: "practice",
    dateLabel: "2010s",
    title: "Platforms start stripping: unevenly",
    body: "As geotagging risks become public knowledge, major social and messaging platforms begin removing most metadata from uploaded photos. That protects users by default, but it is inconsistent (some services keep more than others, and direct file sharing and personal blogs usually keep everything), and it also destroys the copyright and credit fields photographers rely on. 'The platform probably stripped it' is not a privacy strategy.",
    sourceIds: ["iptc-standard"],
  },
  {
    year: 2016,
    category: "exif",
    dateLabel: "July 2016",
    title: "Exif 2.31: timezones, at last",
    body: "Version 2.31 (CIPA DC-008-2016 / JEITA CP-3451D) adds OffsetTime, OffsetTimeOriginal, and OffsetTimeDigitized. For the first two decades, a capture time had no timezone at all, so software guessed, and travel photos sorted wrong. Date note: some sources say 'revised to 2.31 in July 2013'; that conflates the 2013 corrigendum of the 2.3 document (DC-008-2012) with 2.31 itself, whose document number is DC-008-2016.",
    sourceIds: ["cipa-standards", "cipa-history"],
  },
  {
    year: 2019,
    category: "exif",
    dateLabel: "May 2019",
    title: "Exif 2.32: composite images",
    body: "Version 2.32 adds tags for composite and multi-frame images, acknowledging that phone 'photos' are increasingly computational merges rather than single exposures, a theme the provenance standards would soon take up.",
    sourceIds: ["cipa-standards"],
  },
  {
    year: 2021,
    category: "layer",
    dateLabel: "2021 onward",
    title: "C2PA Content Credentials: signed provenance",
    body: "The Coalition for Content Provenance and Authenticity publishes a specification for cryptographically signed manifests: assertions about origin and edits, bound to the file's bytes, so tampering is detectable. It answers a different question from Exif: not 'what settings did the camera claim?' but 'who signed this history, and has it changed since?' A C2PA camera still writes Exif; the layers coexist.",
    sourceIds: ["c2pa-spec"],
  },
  {
    year: 2023,
    category: "exif",
    dateLabel: "29 May 2023",
    title: "Exif 3.0: UTF-8 text",
    body: "Version 3.0 (CIPA DC-008-2023) adds a UTF-8 data type for text fields. It took 28 years for the standard to properly support names and descriptions outside ASCII, a reminder that metadata formats age in public, one compatibility constraint at a time.",
    sourceIds: ["cipa-history"],
  },
  {
    year: 2026,
    category: "exif",
    dateLabel: "30 January 2026",
    title: "Exif 3.1: still evolving",
    body: "The current edition, CIPA DC-008-Translation-2026, is Exif 3.1. The format that predates the consumer web is still maintained, and every phone still writes it.",
    sourceIds: ["cipa-standards"],
  },
];

export interface TimelineEra {
  id: string;
  label: string;
  fromYear: number;
  toYear: number;
}

/* Era separators adapted from the AdminLTE timeline date pills
   (audit 2026-12-30): four movements instead of feed days. */
export const TIMELINE_ERAS: TimelineEra[] = [
  { id: "1980s-1990s", label: "1980s and 1990s: containers and cameras", fromYear: 1980, toYear: 1999 },
  { id: "2000s", label: "2000s: layers and phones", fromYear: 2000, toYear: 2009 },
  { id: "2010s", label: "2010s: consequences", fromYear: 2010, toYear: 2019 },
  { id: "2020s", label: "2020s: provenance", fromYear: 2020, toYear: 2029 },
];

export function timelineByEra(): { era: TimelineEra; entries: TimelineEntry[] }[] {
  return TIMELINE_ERAS.map((era) => ({
    era,
    entries: TIMELINE.filter(
      (entry) => entry.year >= era.fromYear && entry.year <= era.toYear,
    ),
  }));
}

export interface ComparisonRow {
  name: string;
  purpose: string;
  writtenBy: string;
  signed: string;
  editable: string;
  privacyRisk: string;
  sourceIds: string[];
}

export const COMPARISON: ComparisonRow[] = [
  {
    name: "EXIF",
    purpose: "Camera and capture telemetry: exposure, lens, orientation, timestamps, GPS, thumbnail",
    writtenBy: "Camera or phone at capture; copied by editors",
    signed: "No",
    editable: "Yes: any tool can rewrite or strip it",
    privacyRisk: "High: GPS, serials, exact time, embedded thumbnail",
    sourceIds: ["cipa-standards", "exiftool-gps"],
  },
  {
    name: "IPTC",
    purpose: "Editorial and rights fields: creator, credit, copyright, caption, keywords, location shown",
    writtenBy: "Photographer, editor, or news system",
    signed: "No",
    editable: "Yes, and often duplicated in IIM + XMP copies",
    privacyRisk: "Medium: names, contact info, typed locations",
    sourceIds: ["iptc-standard"],
  },
  {
    name: "XMP",
    purpose: "Extensible XML container: IPTC fields, ratings, edit history, app settings, mirrored EXIF/GPS",
    writtenBy: "Editors and asset managers (Adobe-originated, ISO 16684-1)",
    signed: "No",
    editable: "Yes: plain XML text in the file or a sidecar",
    privacyRisk: "Medium–high: history, file paths, duplicated GPS",
    sourceIds: ["adobe-xmp"],
  },
  {
    name: "ICC profile",
    purpose: "Color interpretation: how pixel values map to actual colors",
    writtenBy: "Camera, editor, or OS color pipeline",
    signed: "No",
    editable: "Removable, but colors may shift without it",
    privacyRisk: "Low: profile name can occasionally embed a username",
    sourceIds: ["png-spec"],
  },
  {
    name: "PNG text chunks",
    purpose: "Free-form key/value text (tEXt/zTXt/iTXt), plus eXIf for embedded Exif",
    writtenBy: "Exporters, screenshot tools, AI image generators",
    signed: "No",
    editable: "Yes: chunk removal is lossless",
    privacyRisk: "Medium: author, software, AI generation prompts",
    sourceIds: ["png-spec"],
  },
  {
    name: "C2PA Content Credentials",
    purpose: "Signed provenance: who created/edited the asset, with what, including AI use",
    writtenBy: "C2PA-enabled cameras, editors, generators",
    signed: "Yes: X.509-signed, hash-bound manifest",
    editable: "Removable; editing invalidates the signature",
    privacyRisk: "Low–medium: signer identity and edit history by design",
    sourceIds: ["c2pa-spec"],
  },
];

/* Strata stack (v0.5.8, audit 2026-12-30): the layers table rows
   read as alternatives, so the figure above it shows coexistence
   spatially. Band set and file-band order are guard-tested against
   COMPARISON so figure and table cannot drift. PNG text cannot
   exist in a JPEG, so its band is detached; C2PA rides in a JUMBF
   box, so it is an attached seal, never a wrapper. */
export type StrataPlacement = "file" | "seal" | "detached";

export interface StrataBand {
  name: string;
  placement: StrataPlacement;
  role: string;
}

export const STRATA_BANDS: StrataBand[] = [
  {
    name: "EXIF",
    placement: "file",
    role: "Capture telemetry: exposure, timestamps, GPS, thumbnail",
  },
  {
    name: "IPTC",
    placement: "file",
    role: "Editorial fields: creator, credit, caption, keywords",
  },
  {
    name: "XMP",
    placement: "file",
    role: "XML container: IPTC fields, edit history, mirrored GPS",
  },
  {
    name: "ICC profile",
    placement: "file",
    role: "Color interpretation, not a claim about the scene",
  },
  {
    name: "C2PA Content Credentials",
    placement: "seal",
    role: "Provenance manifest in a JUMBF box, signed over the content",
  },
  {
    name: "PNG text chunks",
    placement: "detached",
    role: "Free-form key/value text: tEXt, zTXt, iTXt, plus eXIf",
  },
];

export interface NoteItem {
  title: string;
  body: string;
  sourceIds: string[];
}


/* The file formats (v0.6.4): the seven containers, as opposed
   to the metadata layers above. Each entry follows the same
   five beats: origin, pixel storage, metadata carrier, privacy
   shape, and a support footer derived from supportFor, never
   hand-written, so a coverage phase flips the copy by changing
   one function. Browser support is the one dated claim and
   carries its checked date. */
export const FORMAT_COMPRESSIONS = [
  "Lossy",
  "Lossless",
  "Both",
  "Container",
  "Lossless palette",
] as const;
export type FormatCompression = (typeof FORMAT_COMPRESSIONS)[number];

export interface FormatEntry {
  format: ImageFormat;
  title: string;
  year: number;
  dateChip: string;
  compression: FormatCompression;
  glyph: string;
  body: string;
  /** Metadata carrier, named plainly; guard-checked vs COMPARISON. */
  carrier: string;
  /** COMPARISON layer names this container can carry. */
  layers: string[];
  /** One dated browser-support line (MDN, checked 2026-12-31). */
  browser: string;
  /** Format-specific footer clause; must not state a support level. */
  clause: string;
  wide?: boolean;
  sourceIds: string[];
}

export const FORMATS: FormatEntry[] = [
  {
    format: "jpeg",
    title: "JPEG: Joint Photographic Experts Group",
    year: 1992,
    dateChip: "1992",
    compression: "Lossy",
    glyph: "jpeg-frame",
    body: "The camera and web default for three decades. Pixels are compressed in 8x8 DCT blocks with no transparency and no animation, and every browser and camera speaks it. Metadata rides in APP segments beside the compressed scan, separate from the pixels, which is why it can be rebuilt or dropped without touching image data. Privacy shape: the full stack at once, EXIF with GPS and serials, XMP, IPTC, MakerNote, and an embedded thumbnail.",
    carrier: "APP segments (APP1 EXIF, APP1 XMP, APP13 IPTC)",
    layers: ["EXIF", "IPTC", "XMP", "ICC profile", "C2PA Content Credentials"],
    browser: "Browsers: every current browser decodes JPEG.",
    clause: "The Anatomy section above cuts one JPEG open segment by segment.",
    wide: true,
    sourceIds: ["jpeg-spec", "mdn-image-formats"],
  },
  {
    format: "png",
    title: "PNG: Portable Network Graphics",
    year: 1996,
    dateChip: "1996",
    compression: "Lossless",
    glyph: "png-chunks",
    body: "Born in the GIF patent fight as the free, lossless web format: DEFLATE-compressed chunks, full transparency, and animation through the later APNG extension. Metadata lives in named chunks, free-form text (tEXt, zTXt, iTXt), an eXIf chunk, and an iCCP color profile. Privacy shape: the text chunks are the leak, author and software fields and AI generation prompts included, as the PNG sample on the tool view demonstrates.",
    carrier: "Text chunks (tEXt/zTXt/iTXt), eXIf, iCCP",
    layers: ["EXIF", "XMP", "ICC profile", "PNG text chunks", "C2PA Content Credentials"],
    browser: "Browsers: every current browser decodes PNG and APNG.",
    clause: "Metadata chunks are separate from the image data chunks.",
    sourceIds: ["png-spec", "mdn-image-formats"],
  },
  {
    format: "webp",
    title: "WebP",
    year: 2010,
    dateChip: "2010",
    compression: "Both",
    glyph: "webp-riff",
    body: "Google's web format: a RIFF container around VP8 lossy or VP8L lossless coding, with transparency and animation in either mode. Metadata lives in EXIF and XMP chunks whose presence is declared by flags in the VP8X header chunk, so a rewrite must keep flags and chunk list in agreement. Privacy shape: the same EXIF and XMP pair as JPEG, duplicated GPS included, in a format people assume is a clean web export.",
    carrier: "EXIF and XMP chunks, declared by VP8X flags",
    layers: ["EXIF", "XMP", "ICC profile"],
    browser: "Browsers: all current major browsers decode WebP.",
    clause: "EXIF is rebuilt as bare TIFF; the RIFF size and VP8X flags track the chunks emitted.",
    sourceIds: ["webp-rfc", "mdn-image-formats"],
  },
  {
    format: "heic",
    title: "HEIC/HEIF: High Efficiency Image File Format",
    year: 2015,
    dateChip: "2015",
    compression: "Lossy",
    glyph: "heic-boxes",
    body: "The iPhone default since 2017: ISO-BMFF boxes holding HEVC-coded image items, plus depth maps, gain maps, thumbnails, and Live Photo pairing as extra items. Metadata is stored as Exif and XMP items located through offset tables, so rewriting means proving those offsets still land, not dropping a chunk. Privacy shape: full EXIF plus auxiliary images that can survive a naive scrub of the main photo. Zeroing those item extents in place keeps file size, offset tables, and image items untouched, which libheif and a public iPhone-shaped sample confirm; opening the result on a real iPhone, in Safari, or in Windows Photos is unverified, and real iOS and Android originals are still needed for that check.",
    carrier: "Exif and XMP items, located by offset tables",
    layers: ["EXIF", "XMP", "ICC profile"],
    browser: "Browsers: Safari 17 and later decode HEIC; Chrome and Firefox do not, so metadata can be readable where no preview renders.",
    clause: "Metadata item extents are zeroed in place, so file size and offset tables do not move; sequences and unproven structures stay out, and real-device Apple and Windows tolerance is unverified.",
    sourceIds: ["heif-iso", "mdn-image-formats"],
  },
  {
    format: "avif",
    title: "AVIF: AV1 Image File Format",
    year: 2019,
    dateChip: "2019",
    compression: "Both",
    glyph: "avif-boxes",
    body: "AV1 video coding stored in the same HEIF container family as HEIC, with HDR, wide color, transparency, and animation. Metadata rides as Exif and XMP items located by offset tables. Because every browser decodes AVIF, zeroing those item extents in place could be proven against real decoders here: file size and offsets never move, and the image items are untouched. Privacy shape: EXIF and XMP items, plus gain maps in HDR files that describe the scene beyond the displayed image and are kept, disclosed, as part of how the photo renders.",
    carrier: "Exif and XMP items, located by offset tables",
    layers: ["EXIF", "XMP", "ICC profile"],
    browser: "Browsers: all current major browsers decode AVIF.",
    clause: "Metadata item extents are zeroed in place, so file size and offset tables do not move; sequences and unproven structures stay out.",
    sourceIds: ["avif-spec", "mdn-image-formats"],
  },
  {
    format: "tiff",
    title: "TIFF: Tagged Image File Format",
    year: 1986,
    dateChip: "1986",
    compression: "Container",
    glyph: "tiff-tags",
    body: "The archive and print master format from Aldus, later Adobe. There is no separate metadata block: the tags are the file structure, and tag values point at the image strips and tiles themselves, across one or many pages, with compression chosen per file. Removing tags safely means rebuilding that structure without breaking the pointers, so the rebuild here is whitelist-only: an unclassifiable structural tag makes that file read-only. Privacy shape: native EXIF and GPS in originals people forget are originals.",
    carrier: "IFD tags, which also point at the image data",
    layers: ["EXIF", "IPTC", "XMP", "ICC profile"],
    browser: "Browsers: Safari decodes TIFF; Chrome and Firefox do not.",
    clause: "Classic single-page files rebuild around strips or tiles; BigTIFF, multi-page, and unwhitelisted files stay out.",
    sourceIds: ["tiff-spec", "mdn-image-formats"],
  },
  {
    format: "gif",
    title: "GIF: Graphics Interchange Format",
    year: 1987,
    dateChip: "1987, GIF89a 1989",
    compression: "Lossless palette",
    glyph: "gif-frames",
    body: "CompuServe's 256-color palette format, still the web's original animation: frames, delays, looping, and one transparent palette color. Metadata hides in extension blocks between frames, comments, plain text, and application extensions including an XMP block and ICC profiles. Privacy shape: comments and XMP ride along in a format people treat as a sticker and forward without a second thought.",
    carrier: "Comment and application extension blocks",
    layers: ["XMP", "ICC profile"],
    browser: "Browsers: every current browser decodes GIF.",
    clause: "Extension blocks sit between frames; frame data is copied as-is.",
    sourceIds: ["gif-spec", "mdn-image-formats"],
  },
];

/** Derived support footer: level words come from supportFor via
    SUPPORT_ACTIONS, the same words as the dropzone pills. */
export function formatSupportFooter(entry: FormatEntry): string {
  return `In exif-scrub: ${FORMAT_LABELS[entry.format]} is ${SUPPORT_ACTIONS[supportFor(entry.format)]}. ${entry.clause}`;
}

export { FORMAT_ORDER };

/* Timeline format markers (v0.6.5, audit A): subordinate
   signposts, not entries. Derived from FORMATS so the marker
   set is exactly the seven formats this tool reads and cannot
   drift from the cards. Year and label only: no carrier,
   compression, or privacy claim, those stay on the cards.
   Same-year rule: a marker sorts after that year's entries. */
export interface TimelineFormatMarker {
  format: ImageFormat;
  year: number;
  label: string;
  text: string;
  buttonLabel: string;
}

export const TIMELINE_FORMAT_MARKERS: TimelineFormatMarker[] = FORMATS.map(
  (entry) => {
    const label = FORMAT_LABELS[entry.format];
    return {
      format: entry.format,
      year: entry.year,
      label,
      text: `${entry.year} · ${label} arrives (file format).`,
      buttonLabel: `${label} details in The file formats`,
    };
  },
).sort((a, b) => a.year - b.year);

export type TimelineRow =
  | { kind: "entry"; year: number; entry: TimelineEntry }
  | { kind: "format"; year: number; marker: TimelineFormatMarker };

export function timelineRowsByEra(): { era: TimelineEra; rows: TimelineRow[] }[] {
  return TIMELINE_ERAS.map((era) => {
    const rows: TimelineRow[] = [
      ...TIMELINE.filter(
        (entry) => entry.year >= era.fromYear && entry.year <= era.toYear,
      ).map((entry): TimelineRow => ({ kind: "entry", year: entry.year, entry })),
      ...TIMELINE_FORMAT_MARKERS.filter(
        (marker) => marker.year >= era.fromYear && marker.year <= era.toYear,
      ).map((marker): TimelineRow => ({ kind: "format", year: marker.year, marker })),
    ];
    rows.sort(
      (a, b) =>
        a.year - b.year ||
        (a.kind === b.kind ? 0 : a.kind === "entry" ? -1 : 1),
    );
    return { era, rows };
  });
}

/* What failed (v0.5.9): failure catalog cards. Consequence is a
   closed set carried by text, never color; the response line is
   extracted from the body where one existed, not repeated, and
   guard-tested against shipped preset behavior. Only the two
   entries with a real fix date carry a date chip; the other six
   are ongoing failure modes, so no timeline treatment. */
export const FAILURE_CONSEQUENCES = [
  "Leak",
  "Wrong display",
  "Forgeable",
  "Lost credit",
  "Stale copy",
] as const;
export type FailureConsequence = (typeof FAILURE_CONSEQUENCES)[number];

export interface FailureItem extends NoteItem {
  consequence: FailureConsequence;
  glyph: string;
  /** How this tool answers the failure; names a preset or behavior. */
  response: string;
  dateChip?: string;
}

export const WARTS: FailureItem[] = [
  {
    title: "MakerNote: a proprietary blob inside the standard",
    body: "Exif reserves one tag for manufacturers to fill with undocumented binary data: shutter counts, focus data, and often a second copy of the body serial number. Because it is offset-based binary, rewriting surrounding EXIF can leave its internal pointers dangling.",
    consequence: "Leak",
    glyph: "blob",
    response:
      "Tags the writer does not understand survive only when EXIF is left completely unchanged, so Share-safe removes the whole MakerNote block and Edit-only preserves it byte-for-byte.",
    sourceIds: ["exiftool-gps"],
  },
  {
    title: "The thumbnail that remembers the crop",
    body: "Cameras embed a small preview JPEG (the 1st IFD) for fast browsing. Editors that crop the main image without regenerating that preview leave the uncropped original sitting inside the file, license plates, bystanders, and whiteboards included. It is the single most surprising leak in the format.",
    consequence: "Leak",
    glyph: "thumbnail",
    response: "Share-safe drops the 1st IFD thumbnail entirely.",
    sourceIds: ["cipa-standards"],
  },
  {
    title: "Orientation: the sideways-photo era",
    body: "Cameras store pixels in sensor order plus an Orientation flag saying how to rotate them for display. For years, browsers and websites ignored the flag while phones honored it, so the same photo was upright in one place and sideways in another. Stripping the flag without rotating pixels recreates the bug.",
    consequence: "Wrong display",
    glyph: "rotate",
    response:
      "Share-safe keeps Orientation, and the tool warns before you remove it.",
    sourceIds: ["cipa-standards"],
  },
  {
    title: "No timezone for two decades",
    body: "Until 2.31 (2016), capture times were naked local times. Software guessed the zone, travel photos interleaved wrongly, and 'when was this taken?' had no reliable answer from the file alone. The GPS timestamp was UTC all along: two clocks, two conventions, one file.",
    consequence: "Wrong display",
    glyph: "clock",
    response:
      "Timestamps are medium risk here: Share-safe removes them rather than guessing a zone, and Edit-only keeps them as written.",
    dateChip: "Fixed in Exif 2.31, 2016",
    sourceIds: ["cipa-standards", "exiftool-gps"],
  },
  {
    title: "ASCII-only text until 2023",
    body: "Artist names, descriptions, and copyright notices were effectively ASCII until Exif 3.0 added UTF-8 in 2023. Photographers whose names contain diacritics or non-Latin scripts spent decades with mangled or transliterated credit in their own files.",
    consequence: "Lost credit",
    glyph: "text",
    response:
      "Artist and copyright are editable here, and Custom or Edit-only keeps credit fields while location is removed.",
    dateChip: "Fixed in Exif 3.0, 2023",
    sourceIds: ["cipa-history"],
  },
  {
    title: "Unsigned means forgeable",
    body: "EXIF, IPTC, and XMP are claims, not evidence. Anyone can write any GPS coordinate, timestamp, or artist name into a file in seconds. This very tool edits fields. Metadata can support a story; it cannot prove one. That gap is what C2PA's signed manifests exist to close.",
    consequence: "Forgeable",
    glyph: "forge",
    response:
      "The verification panel proves what the export contains by re-parsing it; no preset can make an unsigned claim into evidence.",
    sourceIds: ["c2pa-spec"],
  },
  {
    title: "Copies that disagree",
    body: "The same fact often lives in three places (EXIF Artist, IPTC Creator in the legacy IIM block, and XMP dc:creator), written by different programs at different times. Update one and the others go stale, so two viewers can show two different authors for one photo. Removing only the copy you saw is a classic half-scrub.",
    consequence: "Stale copy",
    glyph: "copies",
    response:
      "Share-safe deselects the EXIF, IPTC, and XMP copies together, so no stale author copy survives the scrub.",
    sourceIds: ["iptc-standard", "adobe-xmp"],
  },
  {
    title: "Stripping destroys rights info too",
    body: "Platform metadata removal does not distinguish GPS from copyright notice. Photographers lose credit and licensing fields that IPTC exists to carry.",
    consequence: "Lost credit",
    glyph: "rights",
    response:
      "Strip everything is a preset here, not the only option: Edit-only and Custom keep attribution while removing location.",
    sourceIds: ["iptc-standard"],
  },
];

/* Good uses (v0.5.10): same card shell as What failed, with a
   benefit tag instead of a consequence tag. The footer line is
   extracted from the body where the practice already existed,
   or names the honest tool tie; no feature claims are invented
   for entries the tool does not touch. */
export const GOOD_USE_TAGS = [
  "Craft",
  "Archive",
  "Verification",
  "Recovery",
  "Provenance",
  "Records",
] as const;
export type GoodUseTag = (typeof GOOD_USE_TAGS)[number];

export interface GoodUseItem extends NoteItem {
  benefit: GoodUseTag;
  glyph: string;
  /** Practice or honest tool tie, anchored at the card bottom. */
  footer: string;
}

export const GOOD_USES: GoodUseItem[] = [
  {
    title: "Learning photography",
    body: "Aperture, shutter speed, ISO, and focal length recorded per frame are a free lesson attached to every photo, yours and, when shared deliberately, other photographers'.",
    benefit: "Craft",
    glyph: "aperture",
    footer:
      "Exposure settings are low risk here: Share-safe keeps them while removing location and identity.",
    sourceIds: ["cipa-standards"],
  },
  {
    title: "Organizing and searching archives",
    body: "Capture time, camera, lens, and (in a private archive) location make decades of photos searchable and sortable.",
    benefit: "Archive",
    glyph: "archive",
    footer:
      "Keep metadata in your originals and scrub only the copies you share.",
    sourceIds: ["cipa-standards"],
  },
  {
    title: "Journalism and scientific records",
    body: "IPTC captions, credit, and location-shown fields are how newsrooms move photos with context intact; EXIF timestamps and settings support verification workflows.",
    benefit: "Verification",
    glyph: "news",
    footer:
      "Treat that context as corroboration, never as proof on its own.",
    sourceIds: ["iptc-standard"],
  },
  {
    title: "Stolen-camera recovery",
    body: "The same body serial number that cross-links a pseudonymous photographer's uploads lets owners spot their stolen gear in resale listings. Serials are a genuine double-edged field.",
    benefit: "Recovery",
    glyph: "recovery",
    footer:
      "Serials are high risk here: Share-safe removes them from shared copies, so keep them in your private originals.",
    sourceIds: ["exiftool-gps"],
  },
  {
    title: "Provenance and AI disclosure",
    body: "IPTC Digital Source Type and C2PA manifests let creators declare that an image was captured, composited, or AI-generated.",
    benefit: "Provenance",
    glyph: "seal",
    footer:
      "C2PA makes that declaration tamper-evident; an IPTC declaration alone is editable text.",
    sourceIds: ["iptc-standard", "c2pa-spec"],
  },
  {
    title: "Insurance and legal documentation",
    body: "Timestamped, geotagged photos of property, damage, or a scene are useful supporting records, with the forgeability caveat above.",
    benefit: "Records",
    glyph: "records",
    footer: "Keep originals untouched; an edited file is a weaker record.",
    sourceIds: ["c2pa-spec"],
  },
];

/* Privacy concerns (v0.5.11): same card shell as What failed
   and Good uses, with the risk tier as the tag. The tag set is
   closed and honest against the classifier: XMP is mixed
   (mirrored GPS and document IDs high, history and paths
   medium), and the children entry is a composite of every
   risk above, not an invented fourth tier. It spans both
   columns as the closing capstone. Neutral tags, no risk
   color: five red tags would make an alarm wall. */
export const CONCERN_TAGS = [
  "High risk",
  "Medium risk",
  "Medium to high risk",
  "Every risk above",
] as const;
export type ConcernTag = (typeof CONCERN_TAGS)[number];

export interface Concern extends NoteItem {
  risk: ConcernTag;
  glyph: string;
  /** How the tool's tiers/presets address it; anchored footer.
      The tier prefix lives in the tag, not repeated here. */
  mitigation: string;
  /** Capstone card spanning both grid columns (children only). */
  wide?: boolean;
}

export const CONCERNS: Concern[] = [
  {
    title: "GPS pattern aggregation",
    body: "One geotagged photo is a data point; ten evening photos at the same coordinates are a home address. School, workplace, place of worship, and a child's routine all emerge from repetition, not from any single file.",
    risk: "High risk",
    glyph: "pin-cluster",
    mitigation: "Share-safe and Strip everything remove the whole GPS IFD.",
    sourceIds: ["exiftool-gps"],
  },
  {
    title: "Serial-number cross-linking",
    body: "Body and lens serials are permanent hardware identifiers. A real-name account and a pseudonymous account that both publish originals from the same camera can be linked with no GPS involved.",
    risk: "High risk",
    glyph: "linked-tags",
    mitigation: "Removed by Share-safe; MakerNote (the second copy) goes too.",
    sourceIds: ["exiftool-gps"],
  },
  {
    title: "Owner and artist names",
    body: "Camera-owner, artist, and IPTC creator/contact fields often inherit your real name, email, or phone from setup screens and export presets, then travel with every file.",
    risk: "High risk",
    glyph: "name-tag",
    mitigation: "Removed by Share-safe; keep deliberately via Custom when credit matters.",
    sourceIds: ["iptc-standard"],
  },
  {
    title: "Timestamps and routines",
    body: "Exact capture times reveal when a home sits empty during travel, when children are at a location, and the rhythm of a household, especially combined across a public album.",
    risk: "Medium risk",
    glyph: "calendar",
    mitigation: "Removed by Share-safe, kept by Edit-only.",
    sourceIds: ["cipa-standards"],
  },
  {
    title: "Embedded thumbnail leak",
    body: "A crop is not a redaction if the pre-crop preview is still embedded. Anything you cropped out for safety may still be viewable at thumbnail size.",
    risk: "High risk",
    glyph: "crop-frame",
    mitigation: "Share-safe drops the 1st IFD thumbnail entirely.",
    sourceIds: ["cipa-standards"],
  },
  {
    title: "MakerNote's hidden second copy",
    body: "Clearing BodySerialNumber by name while leaving the proprietary MakerNote can leave the serial recoverable from the binary blob by a specialized reader.",
    risk: "High risk",
    glyph: "hidden-copy",
    mitigation: "Share-safe removes MakerNote wholesale rather than field by field.",
    sourceIds: ["exiftool-gps"],
  },
  {
    title: "XMP edit history and file paths",
    body: "XMP can carry save/edit history, document IDs, original filenames, and mirrored GPS: a workflow diary that survives even when EXIF was cleaned.",
    risk: "Medium to high risk",
    glyph: "history-path",
    mitigation: "XMP/IPTC segments are dropped when their fields are deselected; Share-safe deselects them.",
    sourceIds: ["adobe-xmp"],
  },
  {
    title: "AI prompts in PNG text",
    body: "Image generators commonly write the full prompt and settings into PNG text chunks or EXIF user comments. Sharing the file shares the prompt, including anything personal typed into it.",
    risk: "Medium risk",
    glyph: "prompt",
    mitigation: "Share-safe and Strip everything remove PNG text and eXIf chunks losslessly, per field.",
    sourceIds: ["png-spec"],
  },
  {
    title: "Children and school locations",
    body: "Photos of children combine every risk above with a subject who cannot consent to the disclosure: home and school coordinates, routine timestamps, and a permanent device link across years of posts.",
    risk: "Every risk above",
    glyph: "shield",
    mitigation: "Share-safe as the floor; Strip everything for public posting of children's photos.",
    wide: true,
    sourceIds: ["exiftool-gps"],
  },
];
