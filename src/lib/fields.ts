/**
 * Field model, privacy risk classification, presets, and the editable
 * whitelist. Pure and framework-free so every rule is unit-testable.
 */

export type Risk = "high" | "medium" | "low";

export type IfdName = "0th" | "Exif" | "GPS" | "Interop" | "1st";

/** JPEG metadata segments that are kept or dropped as a whole. */
export type SegmentKind = "xmp" | "iptc" | "icc" | "comment" | "other-app";

/** GIF metadata extension blocks, kept or dropped as a whole. */
export type ExtensionKind =
  | "comment"
  | "plain-text"
  | "xmp"
  | "icc"
  | "unknown-application"
  | "unknown-extension";

export type Removal =
  | { kind: "exif-tag"; ifd: IfdName; tag: number; extraTags?: number[] }
  | { kind: "thumbnail" }
  | { kind: "segment"; segment: SegmentKind }
  | { kind: "extension"; extension: ExtensionKind }
  /** AVIF metadata item, zeroed in place as a whole (strip-only). */
  | { kind: "item"; itemId: number; identity: string }
  /** TIFF parent blob tag (XMP/IPTC/ICC/Photoshop), whole-tag. */
  | { kind: "tiff-tag"; tag: number }
  /** MP4/MOV metadata box or date range, neutralized in place. */
  | { kind: "box"; identity: string }
  /**
   * PNG/WebP chunk parent, kept or dropped as a whole. `index` is the
   * chunk position in the loaded file; `identity` is the stable
   * re-parse key (type plus keyword) verification counts by, so
   * duplicate keywords stay separate fields without renumbering
   * breaking the removed/kept counts.
   */
  | {
      kind: "chunk";
      chunkType: string;
      index: number;
      identity: string;
      keyword?: string;
    }
  /** Display-only row; its keep state mirrors the parent field. */
  | { kind: "display" };

export interface MetaField {
  id: string;
  group: string;
  name: string;
  label: string;
  value: string;
  risk: Risk;
  riskReason: string;
  removal: Removal;
  /** Set when this field is on the editable whitelist. */
  editableKey?: string;
  /** For display-only rows tied to a segment field. */
  parentId?: string;
}

export const GROUP_ORDER = [
  "Location (GPS)",
  "Camera & identity",
  "Dates & software",
  "Exposure & image",
  "Description & rights",
  "XMP",
  "IPTC",
  "Color profile",
  "Thumbnail",
  "Other metadata",
  "File",
] as const;

export function exifFieldId(ifd: IfdName, tag: number): string {
  return `exif:${ifd}:${tag}`;
}

export function segmentFieldId(segment: SegmentKind): string {
  return `segment:${segment}`;
}

/* ------------------------------------------------------------------ */
/* Risk classification                                                 */
/* ------------------------------------------------------------------ */

const HIGH_NAMES = new Set([
  "Artist",
  "Author",
  "CameraOwnerName",
  "OwnerName",
  "MakerNote",
  "ImageUniqueID",
  "BodySerialNumber",
  "LensSerialNumber",
  "SerialNumber",
  "InternalSerialNumber",
  "XPAuthor",
  "Creator",
  "creator",
  "author",
  "Byline",
  "City",
  "State",
  "ProvinceState",
  "Country",
  "CountryPrimaryLocationName",
  "CountryPrimaryLocationCode",
  "Sublocation",
  "SubLocation",
  "Location",
  "LocationShown",
  "LocationCreated",
  "Contact",
  "CopyrightNotice",
  "OriginalDocumentID",
  "InstanceID",
  "DocumentID",
  "latitude",
  "longitude",
  "Thumbnail",
]);

const MEDIUM_NAMES = new Set([
  "Make",
  "Model",
  "Software",
  "ProcessingSoftware",
  "HostComputer",
  "ImageDescription",
  "DocumentName",
  "UserComment",
  "XPComment",
  "XPTitle",
  "XPSubject",
  "XPKeywords",
  "LensMake",
  "LensModel",
  "Caption",
  "CaptionAbstract",
  "Headline",
  "Credit",
  "Source",
  "Instructions",
  "ObjectName",
  "TransmissionReference",
  "SpecialInstructions",
  "RelatedSoundFile",
  "Comment",
  "parameters",
  "Description",
  "Title",
  "Subject",
  "Keywords",
  "Label",
  "Copyright",
  "Creation Time",
  "Rating",
]);

const LOW_NAMES = new Set([
  "FNumber",
  "ExposureTime",
  "ExposureProgram",
  "ExposureMode",
  "ExposureBiasValue",
  "ISOSpeedRatings",
  "PhotographicSensitivity",
  "ISO",
  "FocalLength",
  "FocalLengthIn35mmFilm",
  "LensSpecification",
  "Orientation",
  "ImageWidth",
  "ImageLength",
  "PixelXDimension",
  "PixelYDimension",
  "ColorSpace",
  "WhiteBalance",
  "Flash",
  "MeteringMode",
  "LightSource",
  "SceneCaptureType",
  "SensingMethod",
  "FileSource",
  "CustomRendered",
  "MaxApertureValue",
  "ApertureValue",
  "ShutterSpeedValue",
  "BrightnessValue",
  "SubjectDistance",
  "SubjectDistanceRange",
  "DigitalZoomRatio",
  "Contrast",
  "Saturation",
  "Sharpness",
  "GainControl",
  "ResolutionUnit",
  "XResolution",
  "YResolution",
  "YCbCrCoefficients",
  "YCbCrSubSampling",
  "YCbCrPositioning",
  "ComponentsConfiguration",
  "ExifVersion",
  "FlashpixVersion",
  "Compression",
  "PhotometricInterpretation",
  "SamplesPerPixel",
  "BitsPerSample",
  "PlanarConfiguration",
  "InteroperabilityIndex",
  "InteroperabilityVersion",
  "FocalPlaneXResolution",
  "FocalPlaneYResolution",
  "FocalPlaneResolutionUnit",
  "RecommendedExposureIndex",
  "SensitivityType",
]);

export interface RiskAssessment {
  risk: Risk;
  reason: string;
}

/**
 * Classify one metadata field by privacy risk. Anything unrecognized is
 * treated as medium: share-safe drops it rather than guessing it is safe.
 */
export function classifyField(name: string, group: string): RiskAssessment {
  if (group === "Location (GPS)" || name.startsWith("GPS")) {
    return { risk: "high", reason: "Location data can pinpoint where the photo was taken." };
  }
  if (HIGH_NAMES.has(name) || /serial/i.test(name)) {
    return {
      risk: "high",
      reason: "Identifies the person, device, or place behind the photo.",
    };
  }
  if (/^(DateTime|CreateDate|ModifyDate|MetadataDate|DigitalCreation)/.test(name)) {
    return { risk: "medium", reason: "Exact timestamps reveal when you were somewhere." };
  }
  if (MEDIUM_NAMES.has(name)) {
    return {
      risk: "medium",
      reason: "Device, software, or descriptive detail worth reviewing before sharing.",
    };
  }
  if (LOW_NAMES.has(name)) {
    return { risk: "low", reason: "Camera settings; usually safe and often useful to keep." };
  }
  if (group === "Color profile") {
    return { risk: "low", reason: "Color profile; removing it can shift colors." };
  }
  if (group === "File") {
    return { risk: "low", reason: "Basic file facts." };
  }
  return {
    risk: "medium",
    reason: "Unrecognized field, treated as medium risk rather than assumed safe.",
  };
}

/** Which display group a field belongs to, from its name and source. */
export function groupFor(name: string, sourceGroup: string): string {
  if (sourceGroup === "GPS" || name.startsWith("GPS") || name === "latitude" || name === "longitude") {
    return "Location (GPS)";
  }
  if (sourceGroup === "XMP") return "XMP";
  if (sourceGroup === "IPTC") return "IPTC";
  if (sourceGroup === "ICC") return "Color profile";
  if (
    ["Artist", "Author", "CameraOwnerName", "OwnerName", "Copyright", "CopyrightNotice", "XPAuthor"].includes(name) ||
    /serial/i.test(name) ||
    name === "MakerNote" ||
    name === "ImageUniqueID"
  ) {
    return "Camera & identity";
  }
  if (
    ["Make", "Model", "LensMake", "LensModel", "HostComputer"].includes(name)
  ) {
    return "Camera & identity";
  }
  if (/^(DateTime|CreateDate|ModifyDate)/.test(name) || ["Software", "ProcessingSoftware", "Creation Time"].includes(name)) {
    return "Dates & software";
  }
  if (
    ["ImageDescription", "UserComment", "DocumentName", "XPComment", "XPTitle", "XPSubject", "XPKeywords", "parameters", "Comment", "Description", "Title", "Subject", "Keywords"].includes(name)
  ) {
    return "Description & rights";
  }
  if (LOW_NAMES.has(name)) return "Exposure & image";
  return "Other metadata";
}

/* ------------------------------------------------------------------ */
/* Presets                                                             */
/* ------------------------------------------------------------------ */

export type Preset = "share-safe" | "strip-all" | "edit-only" | "custom";

export const PRESET_LABELS: Record<Exclude<Preset, "custom">, string> = {
  "share-safe": "Share-safe",
  "strip-all": "Strip everything",
  "edit-only": "Edit only (keep all)",
};

/** One plain-language line per preset, shown under the preset row. */
export const PRESET_DESCRIPTIONS: Record<Preset, string> = {
  "share-safe":
    "Share-safe removes high- and medium-risk fields (location, identity, timestamps) and keeps camera settings.",
  "strip-all":
    "Strip everything removes every metadata field, including camera settings and copyright.",
  "edit-only":
    "Edit only keeps every field; nothing is removed, only your edits change.",
  custom:
    "Custom: your per-field Keep choices below decide what the export contains.",
};

/**
 * Per-group removal summary for the group header ("3 of 7 removed").
 * Counts the rows as displayed, using the same kept predicate the
 * rows render with, so the header always adds up against the list.
 */
export function groupRemovalSummary(
  groupFields: MetaField[],
  isKept: (field: MetaField) => boolean,
): { removed: number; total: number; label: string } {
  const total = groupFields.length;
  const removed = groupFields.filter((field) => !isKept(field)).length;
  return { removed, total, label: `${removed} of ${total} removed` };
}

/**
 * Export diff totals for the export card ("33 removed, 21 kept").
 * Counts metadata fields only (File facts are never removed), using
 * the same kept predicate the rows and group pills render with, so
 * the line always adds up against the list and the mobile bar.
 * Fields added through the Add a field group are reported separately
 * because they are not in the loaded field list yet.
 */
export function exportDiffSummary(
  fields: MetaField[],
  isKept: (field: MetaField) => boolean,
  addedCount = 0,
): { removed: number; kept: number; added: number; label: string } {
  const meta = metadataFields(fields);
  const removed = meta.filter((field) => !isKept(field)).length;
  const kept = meta.length - removed;
  const label =
    `${removed} removed, ${kept} kept` +
    (addedCount > 0 ? `, ${addedCount} added` : "");
  return { removed, kept, added: addedCount, label };
}

/**
 * Risk-reason display plan for one group. Repeating the same reason
 * sentence under every field cost about a seventh of the loaded
 * page scroll, so each unique reason renders exactly once per group:
 * the most common reason per risk tier goes in the group intro, and
 * a field whose reason differs from its tier's intro reason keeps
 * its own line (first carrier only, so a differing reason shared by
 * two fields still renders once). No unique sentence is dropped.
 */
export function groupReasonPlan(groupFields: MetaField[]): {
  intro: { risk: Risk; reason: string }[];
  fieldReasonIds: ReadonlySet<string>;
} {
  const tierOrder: Risk[] = [];
  const counts = new Map<Risk, Map<string, number>>();
  for (const field of groupFields) {
    if (!counts.has(field.risk)) {
      counts.set(field.risk, new Map());
      tierOrder.push(field.risk);
    }
    const byReason = counts.get(field.risk) as Map<string, number>;
    byReason.set(field.riskReason, (byReason.get(field.riskReason) ?? 0) + 1);
  }
  const intro: { risk: Risk; reason: string }[] = [];
  const modalByTier = new Map<Risk, string>();
  for (const risk of tierOrder) {
    let best = "";
    let bestCount = -1;
    for (const [reason, count] of counts.get(risk) as Map<string, number>) {
      if (count > bestCount) {
        best = reason;
        bestCount = count;
      }
    }
    modalByTier.set(risk, best);
    intro.push({ risk, reason: best });
  }
  const fieldReasonIds = new Set<string>();
  const rendered = new Set(intro.map((entry) => entry.reason));
  for (const field of groupFields) {
    if (field.riskReason === modalByTier.get(field.risk)) continue;
    if (rendered.has(field.riskReason)) continue;
    rendered.add(field.riskReason);
    fieldReasonIds.add(field.id);
  }
  return { intro, fieldReasonIds };
}

/**
 * The set of field ids kept under a preset. Display-only rows mirror
 * their parent segment field.
 */
export function keepSetForPreset(
  fields: MetaField[],
  preset: Exclude<Preset, "custom">,
): Set<string> {
  const keep = new Set<string>();
  for (const field of fields) {
    if (field.removal.kind === "display") continue;
    const kept =
      preset === "edit-only" ? true : preset === "strip-all" ? false : field.risk === "low";
    if (kept) keep.add(field.id);
  }
  for (const field of fields) {
    if (field.removal.kind === "display" && field.parentId && keep.has(field.parentId)) {
      keep.add(field.id);
    }
  }
  return keep;
}

export type KeptPredicate = (field: MetaField) => boolean;

/**
 * The one kept/removed predicate every count shares: field rows,
 * group pills, the export diff line, the mobile bar, the JSON
 * report, and the export builder (whose removed/kept ids feed the
 * verification panel and status line). Before this existed, the
 * diff line counted display rows by their own keep-set entry while
 * the export builder mirrored their parent segment, and strip-only
 * verification counted File facts the diff line excludes, so the
 * numbers could disagree by a field with no explanation.
 *
 * Rules: File rows are image facts, never removed and excluded
 * from metadata counts. Strip-only formats remove every metadata
 * field. Display rows mirror their parent segment. Everything
 * else follows the keep set.
 */
export function keptPredicate(
  fields: MetaField[],
  keep: ReadonlySet<string>,
  support: "full" | "strip-only" | "read-only" = "full",
): KeptPredicate {
  const byId = new Map(fields.map((field) => [field.id, field]));
  return (field) => {
    if (field.group === "File") return true;
    if (support === "strip-only") return false;
    if (field.removal.kind === "display") {
      const parent = field.parentId ? byId.get(field.parentId) : undefined;
      return parent ? keep.has(parent.id) : false;
    }
    return keep.has(field.id);
  };
}

/**
 * Count helpers for honest UI copy. "File" rows are basic image facts
 * (dimensions, bit depth) that no export removes, so they are not
 * metadata. Display rows are detail under a segment parent: on JPEG
 * they must not double-count risk, but on strip-only/read-only
 * formats every non-File row is real metadata at risk.
 */
export function metadataFields(fields: MetaField[]): MetaField[] {
  return fields.filter((field) => field.group !== "File");
}

export function riskCounts(
  fields: MetaField[],
  support: "full" | "strip-only" | "read-only",
): Record<Risk, number> {
  const counts: Record<Risk, number> = { high: 0, medium: 0, low: 0 };
  for (const field of metadataFields(fields)) {
    if (support === "full" && field.removal.kind === "display") continue;
    counts[field.risk] += 1;
  }
  return counts;
}

/* ------------------------------------------------------------------ */
/* Editable whitelist                                                  */
/* ------------------------------------------------------------------ */

export type EditableKind = "text" | "datetime" | "latitude" | "longitude";

export interface EditableDef {
  /** Field id this edit applies to (also the edits-record key). */
  key: string;
  ifd: IfdName;
  tag: number;
  name: string;
  label: string;
  kind: EditableKind;
  hint: string;
}

function editable(
  ifd: IfdName,
  tag: number,
  name: string,
  label: string,
  kind: EditableKind,
  hint: string,
): EditableDef {
  return { key: exifFieldId(ifd, tag), ifd, tag, name, label, kind, hint };
}

/**
 * Only these fields may be edited. Everything else can be kept or
 * removed but not rewritten: arbitrary raw-tag editing is where file
 * corruption lives.
 */
export const EDITABLE_FIELDS: EditableDef[] = [
  editable("0th", 315, "Artist", "Artist", "text", "Photographer name"),
  editable("0th", 33432, "Copyright", "Copyright", "text", "Copyright notice"),
  editable("0th", 270, "ImageDescription", "Image description", "text", "Caption stored in the file"),
  editable("0th", 271, "Make", "Camera make", "text", "Manufacturer"),
  editable("0th", 272, "Model", "Camera model", "text", "Model name"),
  editable("0th", 305, "Software", "Software", "text", "Editing software"),
  editable("0th", 306, "DateTime", "Date/time (file)", "datetime", "YYYY:MM:DD HH:MM:SS"),
  editable("Exif", 36867, "DateTimeOriginal", "Date/time taken", "datetime", "YYYY:MM:DD HH:MM:SS"),
  editable("Exif", 36868, "DateTimeDigitized", "Date/time digitized", "datetime", "YYYY:MM:DD HH:MM:SS"),
  editable("GPS", 2, "GPSLatitude", "GPS latitude", "latitude", "Decimal degrees, -90 to 90"),
  editable("GPS", 4, "GPSLongitude", "GPS longitude", "longitude", "Decimal degrees, -180 to 180"),
];

export function editableDefForKey(key: string): EditableDef | undefined {
  return EDITABLE_FIELDS.find((def) => def.key === key);
}

/**
 * PNG text keywords that may be edited, mapped explicitly (never
 * name-guessed) to the same validation kinds as the EXIF whitelist.
 * Only tEXt and iTXt chunks are editable; zTXt stays keep-or-drop
 * so a kept compressed chunk is never recompressed.
 */
export interface TextEditDef {
  keyword: string;
  label: string;
  kind: EditableKind;
  hint: string;
}

export const PNG_TEXT_EDITABLE: Record<string, TextEditDef> = {
  Author: { keyword: "Author", label: "Author", kind: "text", hint: "Photographer name" },
  Copyright: { keyword: "Copyright", label: "Copyright", kind: "text", hint: "Copyright notice" },
  Description: { keyword: "Description", label: "Description", kind: "text", hint: "Caption stored in the file" },
  Software: { keyword: "Software", label: "Software", kind: "text", hint: "Editing software" },
  "Creation Time": {
    keyword: "Creation Time",
    label: "Creation Time",
    kind: "datetime",
    hint: "YYYY:MM:DD HH:MM:SS",
  },
};

export function textEditDefForKeyword(
  keyword: string | undefined,
): TextEditDef | undefined {
  return keyword ? PNG_TEXT_EDITABLE[keyword] : undefined;
}

/** Validate one edited value. Returns an error message or null. */
export function validateEdit(
  def: Pick<EditableDef, "kind">,
  value: string,
): string | null {
  const trimmed = value.trim();
  if (trimmed === "") return null; // empty edit = no change / clear pending add
  if (def.kind === "text") {
    if (trimmed.length > 200) return "Keep it under 200 characters.";
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) return "Control characters are not allowed.";
    return null;
  }
  if (def.kind === "datetime") {
    const match = /^([0-9]{4}):([0-9]{2}):([0-9]{2}) ([0-9]{2}):([0-9]{2}):([0-9]{2})$/.exec(trimmed);
    if (!match) return "Use YYYY:MM:DD HH:MM:SS.";
    const [, y, mo, d, h, mi, s] = match.map(Number) as unknown as number[];
    const date = new Date(Date.UTC(y ?? 0, (mo ?? 1) - 1, d ?? 1, h ?? 0, mi ?? 0, s ?? 0));
    if (
      date.getUTCFullYear() !== y ||
      date.getUTCMonth() !== (mo ?? 1) - 1 ||
      date.getUTCDate() !== d ||
      date.getUTCHours() !== h ||
      date.getUTCMinutes() !== mi ||
      date.getUTCSeconds() !== s
    ) {
      return "That is not a real date/time.";
    }
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return "Enter a decimal number.";
  if (def.kind === "latitude" && (num < -90 || num > 90)) return "Latitude runs -90 to 90.";
  if (def.kind === "longitude" && (num < -180 || num > 180)) return "Longitude runs -180 to 180.";
  return null;
}

/**
 * Validate a PNG text edit: the shared kind rules plus the tEXt
 * Latin-1 limit (iTXt is UTF-8 and has no such limit).
 */
export function validateTextEdit(
  def: TextEditDef,
  chunkType: string,
  value: string,
): string | null {
  const error = validateEdit(def, value);
  if (error) return error;
  if (chunkType === "tEXt" && /[^\u0000-\u00ff]/.test(value.trim())) {
    return "This tEXt chunk is Latin-1 and cannot hold that character.";
  }
  return null;
}

/** Decimal degrees -> EXIF DMS rationals + hemisphere ref. */
export function decimalToGps(
  decimal: number,
  axis: "latitude" | "longitude",
): { rationals: [number, number][]; ref: string } {
  const ref =
    axis === "latitude" ? (decimal < 0 ? "S" : "N") : decimal < 0 ? "W" : "E";
  const abs = Math.abs(decimal);
  const degrees = Math.floor(abs);
  const minutesFloat = (abs - degrees) * 60;
  const minutes = Math.floor(minutesFloat);
  const seconds = (minutesFloat - minutes) * 60;
  // Seconds as a rational with millisecond precision.
  const secondsMilli = Math.round(seconds * 1000);
  return {
    rationals: [
      [degrees, 1],
      [minutes, 1],
      [secondsMilli, 1000],
    ],
    ref,
  };
}

/** EXIF DMS rationals + ref -> decimal degrees (for display/editing). */
export function gpsToDecimal(
  rationals: unknown,
  ref: unknown,
): number | null {
  if (!Array.isArray(rationals) || rationals.length !== 3) return null;
  const parts = rationals.map((part) => {
    if (Array.isArray(part) && part.length === 2) {
      const [num, den] = part as [number, number];
      return den === 0 ? 0 : num / den;
    }
    return typeof part === "number" ? part : NaN;
  });
  if (parts.some((part) => !Number.isFinite(part))) return null;
  const [d = 0, m = 0, s = 0] = parts;
  let decimal = d + m / 60 + s / 3600;
  if (ref === "S" || ref === "W") decimal = -decimal;
  return decimal;
}

/**
 * One combined "lat, lon" decimal line from the GPS rows, for
 * display and copying. No map link: that would break the
 * no-network promise in spirit. Handles the shapes the readers
 * produce: signed decimal with a DMS parenthetical (JPEG, refs
 * folded into the row), unsigned decimal with separate ref rows,
 * DMS text, and the XMP "degrees,minutesRef" form. Missing refs
 * leave the sign as written (unsigned reads as north/east).
 * Returns null unless both axes parse inside their ranges.
 */
export function combinedCoordinates(
  fields: MetaField[],
): { latitude: number; longitude: number; text: string } | null {
  const find = (names: string[]) =>
    fields.find((field) => names.includes(field.name));
  const latitude = parseCoordinateAxis(
    find(["GPSLatitude", "latitude"]),
    find(["GPSLatitudeRef"]),
    "S",
    90,
  );
  const longitude = parseCoordinateAxis(
    find(["GPSLongitude", "longitude"]),
    find(["GPSLongitudeRef"]),
    "W",
    180,
  );
  if (latitude === null || longitude === null) return null;
  return {
    latitude,
    longitude,
    text: `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`,
  };
}

function parseCoordinateAxis(
  field: MetaField | undefined,
  refField: MetaField | undefined,
  negativeRef: "S" | "W",
  limit: number,
): number | null {
  if (!field) return null;
  const value = field.value.trim();
  const ref = (refField?.value.trim().charAt(0) ?? "").toUpperCase();
  let decimal: number | null = null;
  const xmp = value.match(/^(\d+),(\d+(?:\.\d+)?)([NSEW])$/i);
  const dms = value.match(
    /^(\d+(?:\.\d+)?)°\s*(\d+(?:\.\d+)?)['′]\s*(\d+(?:\.\d+)?)["″]\s*([NSEW])?/i,
  );
  // A leading number followed by ", number" is a DMS triple, not a
  // decimal; refusing it beats silently reporting whole degrees.
  const plain = /^-?\d+(?:\.\d+)?\s*,\s*\d/.test(value)
    ? null
    : value.match(/^(-?\d+(?:\.\d+)?)/);
  if (xmp) {
    decimal = Number(xmp[1]) + Number(xmp[2]) / 60;
    if ((xmp[3] ?? "").toUpperCase() === negativeRef) decimal = -decimal;
  } else if (dms) {
    decimal =
      Number(dms[1]) + Number(dms[2]) / 60 + Number(dms[3]) / 3600;
    const hemisphere = (dms[4] ?? ref).toUpperCase();
    if (hemisphere === negativeRef) decimal = -decimal;
  } else if (plain) {
    decimal = Number(plain[1]);
    // Unsigned decimal plus a southern/western ref row negates;
    // an already-signed value (JPEG rows) is never double-negated.
    if (decimal > 0 && ref === negativeRef) decimal = -decimal;
  }
  if (decimal === null || !Number.isFinite(decimal)) return null;
  if (Math.abs(decimal) > limit) return null;
  // Avoid "-0.000000" for Null Island style zeroes.
  return decimal === 0 ? 0 : decimal;
}

/* ------------------------------------------------------------------ */
/* Value display                                                       */
/* ------------------------------------------------------------------ */

function rationalToNumber(value: unknown): number | null {
  if (Array.isArray(value) && value.length === 2) {
    const [num, den] = value as [number, number];
    if (typeof num === "number" && typeof den === "number" && den !== 0) {
      return num / den;
    }
  }
  return null;
}

/** Human-readable display for a raw EXIF value from the writer/reader. */
export function formatValue(name: string, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return value.toISOString().replace("T", " ").slice(0, 19);
  }
  if (typeof value === "string") {
    // Undefined-type tags (MakerNote, UserComment) arrive as binary
    // strings; show printable text or a byte count, never raw control bytes.
    const printable = value.replace(/[^\x20-\x7e]/g, "").trim();
    if (printable.length >= 4 && printable.length >= value.length / 2) {
      return printable.length > 120 ? `${printable.slice(0, 120)}…` : printable;
    }
    if (value.length > 0 && printable.length < value.length / 2) {
      return `(${value.length} bytes of binary data)`;
    }
    return value;
  }
  if (typeof value === "number") {
    if (name === "ExposureTime" && value > 0 && value < 1) {
      return `1/${Math.round(1 / value)} s`;
    }
    if (name === "FNumber") return `f/${trimNumber(value)}`;
    if (name === "FocalLength" || name === "FocalLengthIn35mmFilm") {
      return `${trimNumber(value)} mm`;
    }
    return trimNumber(value);
  }
  if (Array.isArray(value)) {
    const single = rationalToNumber(value);
    if (single !== null && !Array.isArray(value[0])) {
      return formatValue(name, single);
    }
    const rendered = value.map((item) => {
      const num = rationalToNumber(item);
      return num !== null ? trimNumber(num) : formatValue(name, item);
    });
    const joined = rendered.join(", ");
    return joined.length > 120 ? `${joined.slice(0, 120)}…` : joined;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if ("value" in record) return formatValue(name, record.value);
    try {
      const json = JSON.stringify(value);
      return json.length > 120 ? `${json.slice(0, 120)}…` : json;
    } catch {
      return "(complex value)";
    }
  }
  return String(value);
}

function trimNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 10000) / 10000);
}

/** Friendly label from a camelCase tag name. */
export function labelFor(name: string): string {
  const spaced = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
