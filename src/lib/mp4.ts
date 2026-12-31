/**
 * MP4/MOV inspect plus strip-only in-place neutralization
 * (v0.6.12). Lazy-loaded from metadata.ts only when a video file
 * is read, so the initial bundle does not carry it.
 *
 * Video is not a photo format and is not in the seven-format
 * photo catalog; it rides the same honesty rule. The export
 * zeroes header dates (mvhd/tkhd/mdhd) and handler names in
 * place and converts metadata boxes (udta, meta, uuid, XMP_,
 * iTunes and QuickTime atoms, unknown top-level and movie-level
 * boxes, free-space payloads) to free boxes of identical size.
 * File size, box layout, mdat bytes, and every stco/co64 chunk
 * offset stay identical by construction, and verification
 * proves it: re-parse, size equal, mdat payloads byte-identical,
 * chunk offset tables byte-identical, and every differing byte
 * confined to a neutralized range.
 *
 * Anything the parser cannot prove safe downgrades that file to
 * read-only with the reason, fields still listed: fragmented
 * files (moof/mvex/mfra/styp/sidx), encrypted or DRM boxes
 * (pssh/sinf, enc* sample entries), external data references,
 * compressed or reference movies, hint tracks, unknown boxes
 * inside track structure, sample extents outside mdat, and
 * files over the size ceiling. Timed metadata tracks (GPS,
 * subtitle, chapter, timecode sample data) are media samples,
 * not header metadata: they are kept and disclosed, never
 * counted as removed.
 */
import { formatBytes } from "./bytes";
import type { MetaField, Risk } from "./fields";

export type VideoFormat = "mp4" | "mov";

/**
 * Whole-file memory ceiling. The tool holds the original bytes,
 * a cleaned copy, and a download blob at once, so a file near
 * the ceiling already needs roughly three times its size in tab
 * memory. Past it the file is inspect-only with this reason
 * rather than risking a tab crash mid-export.
 */
export const VIDEO_MAX_BYTES = 512 * 1024 * 1024;

export interface VideoTrack {
  index: number;
  trackId: number | null;
  handler: string;
  codec: string | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  /** Timed metadata (GPS/subtitle/chapter/timecode) residual. */
  timedMetadata: string | null;
}

export interface VideoInfo {
  kind: VideoFormat;
  brands: string[];
  tracks: VideoTrack[];
  /** Byte ranges the strip export may change (merged, sorted). */
  neutralizedRanges: Array<{ start: number; end: number }>;
  /** mdat payload ranges, in file order. */
  mdatRanges: Array<{ start: number; end: number }>;
  /** stco/co64 box ranges, for offset-table identity proof. */
  chunkTableRanges: Array<{ start: number; end: number }>;
  /** Read-only downgrade reason, or null when strip is proven. */
  refusal: string | null;
}

interface Box {
  type: string;
  start: number;
  size: number;
  header: number;
  children: Box[];
  path: string;
}

const CONTAINER_TYPES = new Set([
  "moov", "trak", "mdia", "minf", "stbl", "edts", "dinf", "mvex",
  "moof", "traf", "mfra", "tref", "strk", "udta",
]);
/** Boxes converted to free (payload zeroed) wherever they sit at
    top, movie, or track level. */
const TARGET_TYPES = new Set([
  "udta", "meta", "uuid", "XMP_", "xml ", "bxml", "iods", "prft",
  "emsg", "keys", "ilst", "loci", "desc", "ldes", "titl", "albm",
  "auth", "gnre", "perf", "yrrc", "rtng", "clsf", "kywd", "coll",
]);
/** Structural boxes kept byte-for-byte at any level. */
const KNOWN_TYPES = new Set([
  "ftyp", "styp", "mdat", "moov", "mvhd", "trak", "tkhd", "mdia",
  "mdhd", "hdlr", "minf", "vmhd", "smhd", "nmhd", "hmhd", "dinf",
  "dref", "stbl", "stsd", "stts", "ctts", "cslg", "stss", "stsh",
  "stsc", "stsz", "stz2", "stco", "co64", "stdp", "sdtp", "sgpd",
  "sbgp", "subs", "edts", "elst", "tref", "strk", "tapt", "clef",
  "prof", "enof", "trgr", "pdin", "free", "skip", "wide", "junk",
  "mvex", "mehd", "trex", "leva", "moof", "mfhd", "traf", "tfhd",
  "tfdt", "trun", "mfra", "mfro", "sidx", "ssix", "tfra",
]);
/** Presence downgrades to read-only: stripping around these
    cannot be proven safe here. */
const REFUSAL_TYPES: Record<string, string> = {
  moof: "this file is fragmented (moof boxes); fragmented MP4/MOV is read-only here.",
  mvex: "this file is fragmented (mvex box); fragmented MP4/MOV is read-only here.",
  mfra: "this file is fragmented (mfra box); fragmented MP4/MOV is read-only here.",
  styp: "this file is a media segment (styp box), not a standalone movie; it is read-only here.",
  sidx: "this file carries a segment index (sidx), the fragmented/DASH shape; it is read-only here.",
  pssh: "this file carries DRM protection data (pssh); encrypted video is read-only here.",
  sinf: "this file carries protection scheme data (sinf); encrypted video is read-only here.",
  cmov: "this file has a compressed movie header (cmov); it is read-only here.",
  rmra: "this file is a reference movie (rmra) pointing at other files; it is read-only here.",
  hnti: "this file carries hint track data (hnti) that can embed network addresses; it is read-only here.",
  hinf: "this file carries hint track data (hinf); it is read-only here.",
  matt: "this file carries a QuickTime matte (matt); it is read-only here.",
  kmat: "this file carries a QuickTime matte (kmat); it is read-only here.",
  clip: "this file carries a QuickTime clipping region (clip); it is read-only here.",
  cinf: "this file carries QuickTime compression info (cinf); it is read-only here.",
  load: "this file carries a QuickTime load box; it is read-only here.",
  imag: "this file carries a QuickTime image box; it is read-only here.",
};

const MP4_BRANDS = new Set([
  "isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso8", "iso9",
  "avc1", "avc2", "avc3", "avc4", "mp41", "mp42", "mp4v", "mp4a",
  "M4V ", "M4VH", "M4VP", "M4A ", "M4B ", "M4P ", "dash", "av01",
]);

function fail(reason: string): never {
  throw new Error(`MP4/MOV structure refused: ${reason}`);
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[start + i] ?? 0);
  }
  return out;
}

function u16(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function u32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) * 0x1000000 +
    ((bytes[offset + 1] ?? 0) << 16) +
    ((bytes[offset + 2] ?? 0) << 8) +
    (bytes[offset + 3] ?? 0)
  );
}

function u64(bytes: Uint8Array, offset: number): number {
  const high = u32(bytes, offset);
  const low = u32(bytes, offset + 4);
  const value = high * 0x100000000 + low;
  if (!Number.isSafeInteger(value)) fail("a 64-bit box value is too large to trust.");
  return value;
}

function parseBoxes(
  bytes: Uint8Array,
  start: number,
  end: number,
  depth: number,
  path: string,
): Box[] {
  if (depth > 10) fail("box nesting is too deep.");
  const boxes: Box[] = [];
  const counts = new Map<string, number>();
  let pos = start;
  while (pos < end) {
    if (end - pos < 8) fail(`trailing ${end - pos} bytes where a box was expected.`);
    const size32 = u32(bytes, pos);
    const type = ascii(bytes, pos + 4, 4);
    let header = 8;
    let size: number;
    if (size32 === 1) {
      if (pos + 16 > end) fail(`box ${type} has a truncated largesize.`);
      size = u64(bytes, pos + 8);
      header = 16;
    } else if (size32 === 0) {
      size = end - pos;
    } else {
      size = size32;
    }
    if (type === "uuid") header += 16;
    if (size < header || pos + size > end) {
      fail(`box ${type} size ${size} is out of bounds.`);
    }
    const index = counts.get(type) ?? 0;
    counts.set(type, index + 1);
    const boxPath = path ? `${path}/${type}${index > 0 ? index : ""}` : `${type}${index > 0 ? index : ""}`;
    const box: Box = { type, start: pos, size, header, children: [], path: boxPath };
    if (CONTAINER_TYPES.has(type) && type !== "udta") {
      box.children = parseBoxes(bytes, pos + header, pos + size, depth + 1, boxPath);
    }
    boxes.push(box);
    pos += size;
  }
  return boxes;
}

function childrenOf(box: Box | undefined, type: string): Box[] {
  return box ? box.children.filter((child) => child.type === type) : [];
}

function firstChild(box: Box | undefined, type: string): Box | undefined {
  return box?.children.find((child) => child.type === type);
}

function walk(boxes: Box[], visit: (box: Box, parent: Box | null) => void, parent: Box | null = null): void {
  for (const box of boxes) {
    visit(box, parent);
    walk(box.children, visit, box);
  }
}

/** Seconds since 1904-01-01 UTC, as an ISO string. */
function macDate(seconds: number): string {
  const ms = (seconds - 2082844800) * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return `${seconds} (1904 epoch)`;
  return date.toISOString().replace(".000Z", "Z");
}

function decodeText(bytes: Uint8Array): string {
  const trimmed = bytes.subarray(
    0,
    (() => {
      let end = bytes.length;
      while (end > 0 && bytes[end - 1] === 0) end -= 1;
      return end;
    })(),
  );
  let text = new TextDecoder("utf-8", { fatal: false }).decode(trimmed);
  text = text.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return text.length > 200 ? `${text.slice(0, 200)}...` : text;
}

interface KeyInfo {
  name: string;
  label: string;
  group: string;
  risk: Risk;
  reason: string;
}

function classifyKey(rawKey: string): KeyInfo {
  const key = rawKey.toLowerCase();
  const base = { name: rawKey, label: rawKey };
  if (/location|gps|xyz|loci|coordinates/.test(key)) {
    return {
      ...base, group: "Location (GPS)", risk: "high",
      reason: "Location data can pinpoint where the video was recorded.",
    };
  }
  if (/serial/.test(key)) {
    return {
      ...base, group: "Camera & identity", risk: "high",
      reason: "Identifies the device that recorded the video.",
    };
  }
  if (/artist|author|creator|owner|copyright|©cpy|©aut/.test(key)) {
    return {
      ...base, group: "Description & rights", risk: "high",
      reason: "Identifies the person behind the video.",
    };
  }
  if (/make|model|©mak|©mod|camera/.test(key)) {
    return {
      ...base, group: "Camera & identity", risk: "medium",
      reason: "Device detail worth reviewing before sharing.",
    };
  }
  if (/creation|date|©day|time/.test(key)) {
    return {
      ...base, group: "Dates & software", risk: "medium",
      reason: "Exact timestamps reveal when you were somewhere.",
    };
  }
  if (/software|encoder|©too|©swr|©enc/.test(key)) {
    return {
      ...base, group: "Dates & software", risk: "medium",
      reason: "Software detail worth reviewing before sharing.",
    };
  }
  if (/title|name|desc|comment|©nam|©cmt|©des|album|genre|keyword/.test(key)) {
    return {
      ...base, group: "Description & rights", risk: "medium",
      reason: "Descriptive text worth reviewing before sharing.",
    };
  }
  return {
    ...base, group: "Other metadata", risk: "medium",
    reason: "Metadata whose contents are not fully itemized; strip removes it.",
  };
}

const ITUNES_LABELS: Record<string, string> = {
  "\u00a9nam": "Title",
  "\u00a9ART": "Artist",
  aART: "Album artist",
  "\u00a9alb": "Album",
  "\u00a9day": "Release date",
  "\u00a9gen": "Genre",
  "\u00a9too": "Encoder",
  "\u00a9cmt": "Comment",
  "\u00a9cpy": "Copyright",
  desc: "Description",
  ldes: "Long description",
  "\u00a9xyz": "GPS location",
  covr: "Cover art",
  sonm: "Sort name",
  soar: "Sort artist",
  tvsh: "TV show",
  purd: "Purchase date",
  apID: "Apple ID",
  cnID: "Catalog ID",
  atID: "Artist ID",
  plID: "Playlist ID",
  geID: "Genre ID",
  "----": "Custom iTunes field",
};

const QT_ATOM_LABELS: Record<string, string> = {
  "\u00a9nam": "Title",
  "\u00a9swr": "Software",
  "\u00a9cpy": "Copyright",
  "\u00a9day": "Date",
  "\u00a9xyz": "GPS location",
  "\u00a9mak": "Make",
  "\u00a9mod": "Model",
  "\u00a9enc": "Encoder",
  "\u00a9aut": "Author",
  "\u00a9cmt": "Comment",
  "\u00a9des": "Description",
  "\u00a9gen": "Genre",
  "\u00a9fmt": "Format",
  loci: "Location (3GPP)",
  desc: "Description (3GPP)",
  titl: "Title (3GPP)",
  albm: "Album (3GPP)",
  auth: "Author (3GPP)",
  gnre: "Genre (3GPP)",
  yrrc: "Year (3GPP)",
};

/** Decode a data atom payload: type flags, locale, then value. */
function decodeDataAtom(bytes: Uint8Array, box: Box): string {
  const payload = box.start + box.header;
  const end = box.start + box.size;
  if (end - payload < 8) return formatBytes(end - payload);
  const dataType = u32(bytes, payload);
  const value = bytes.subarray(payload + 8, end);
  if (dataType === 1) return decodeText(value);
  if (dataType === 2) {
    return new TextDecoder("utf-16be", { fatal: false })
      .decode(value)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .trim();
  }
  if (dataType === 13) return `JPEG image, ${formatBytes(value.length)}`;
  if (dataType === 14) return `PNG image, ${formatBytes(value.length)}`;
  if (dataType === 21 || dataType === 22) {
    let number = 0;
    for (const byte of value) number = number * 256 + byte;
    return String(number);
  }
  const text = decodeText(value);
  return text && /^[\x20-\x7e]+$/.test(text) ? text : formatBytes(value.length);
}

/** Decode a QuickTime atom value: data child, length-prefixed
    text, or raw text. */
function decodeAtomValue(bytes: Uint8Array, box: Box): string {
  const end = box.start + box.size;
  const payload = box.start + box.header;
  // A nested data atom (iTunes style inside a QT atom).
  if (end - payload >= 8 && ascii(bytes, payload + 4, 4) === "data") {
    const size = u32(bytes, payload);
    if (size >= 8 && payload + size <= end) {
      return decodeDataAtom(bytes, {
        type: "data", start: payload, size, header: 8, children: [], path: box.path,
      });
    }
  }
  // QuickTime text: u16 length, u16 language, then text.
  if (end - payload >= 4) {
    const length = u16(bytes, payload);
    if (length > 0 && payload + 4 + length <= end) {
      const text = decodeText(bytes.subarray(payload + 4, payload + 4 + length));
      if (text) return text;
    }
  }
  // 3GPP text: version/flags, u16 language, then text.
  if (end - payload >= 6 && u32(bytes, payload) === 0) {
    const text = decodeText(bytes.subarray(payload + 6, end));
    if (text) return text;
  }
  const text = decodeText(bytes.subarray(payload, end));
  return text || formatBytes(end - payload);
}

function decodeLoci(bytes: Uint8Array, box: Box): string {
  const payload = box.start + box.header;
  const end = box.start + box.size;
  let pos = payload + 4 + 2; // version/flags, language
  let name = "";
  while (pos < end && bytes[pos] !== 0) {
    name += String.fromCharCode(bytes[pos] ?? 0);
    pos += 1;
  }
  pos += 1 + 1; // null, role
  if (pos + 12 <= end) {
    const fixed = (offset: number) => {
      const raw = u32(bytes, offset);
      return (raw > 0x7fffffff ? raw - 0x100000000 : raw) / 65536;
    };
    const longitude = fixed(pos);
    const latitude = fixed(pos + 4);
    const altitude = fixed(pos + 8);
    return `${latitude.toFixed(6)}, ${longitude.toFixed(6)} (altitude ${altitude.toFixed(1)} m)${name ? `, ${name}` : ""}`;
  }
  return decodeAtomValue(bytes, box);
}

const XMP_UUID = [0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac];

function isXmpUuid(bytes: Uint8Array, box: Box): boolean {
  if (box.type !== "uuid" || box.header < 24) return false;
  return XMP_UUID.every((byte, i) => bytes[box.start + 8 + i] === byte);
}

interface ParsedVideo {
  info: VideoInfo;
  fields: MetaField[];
  warnings: string[];
}

function mergeRanges(
  ranges: Array<{ start: number; end: number }>,
): Array<{ start: number; end: number }> {
  const sorted = ranges
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/**
 * Parse an MP4/MOV file, list its metadata fields, and decide
 * whether in-place neutralization is proven for this file.
 * Structural corruption throws; proven-unsafe shapes return a
 * refusal reason with fields still listed (inspect-only).
 */
export function parseVideo(
  bytes: Uint8Array,
  maxBytes: number = VIDEO_MAX_BYTES,
): ParsedVideo {
  const top = parseBoxes(bytes, 0, bytes.length, 0, "");
  const ftyp = top[0];
  if (!ftyp || ftyp.type !== "ftyp") fail("the first box is not ftyp.");
  const brands: string[] = [];
  for (let pos = ftyp.start + ftyp.header; pos + 4 <= ftyp.start + ftyp.size; pos += 4) {
    brands.push(ascii(bytes, pos, 4));
  }
  const major = brands[0] ?? "";
  const kind: VideoFormat | null =
    major === "qt  " ? "mov" : MP4_BRANDS.has(major) ? "mp4" : null;
  if (!kind) fail(`major brand ${major || "none"} is not an MP4/MOV brand.`);
  const label = kind === "mov" ? "MOV" : "MP4";

  const moovs = top.filter((box) => box.type === "moov");
  if (moovs.length !== 1) fail(`expected one moov box, found ${moovs.length}.`);
  const moov = moovs[0] as Box;
  const mdatBoxes = top.filter((box) => box.type === "mdat");
  if (mdatBoxes.length === 0) fail("there is no mdat box.");
  const mdatRanges = mdatBoxes.map((box) => ({
    start: box.start + box.header,
    end: box.start + box.size,
  }));

  let refusal: string | null = null;
  const refuse = (reason: string) => {
    if (!refusal) refusal = `${label} strip refused: ${reason}`;
  };
  if (bytes.length > maxBytes) {
    refuse(
      `this file is ${formatBytes(bytes.length)}, over the ${maxBytes / (1024 * 1024)} MB ceiling. The whole file is held in this tab's memory plus a cleaned copy, so larger video is inspect-only here.`,
    );
  }

  const fields: MetaField[] = [];
  const warnings: string[] = [];
  const ranges: Array<{ start: number; end: number }> = [];
  const chunkTableRanges: Array<{ start: number; end: number }> = [];

  const fileFact = (name: string, labelText: string, value: string): MetaField => ({
    id: `${kind}:file:${name}`,
    group: "File",
    name,
    label: labelText,
    value,
    risk: "low",
    riskReason: "Basic file facts.",
    removal: { kind: "display" },
  });
  fields.push(fileFact("Brands", "Brands", brands.map((brand) => brand.trim()).join(", ")));

  /* Header dates and handler names: zeroed in place. */
  const dateField = (box: Box, what: string) => {
    const payload = box.start + box.header;
    const version = bytes[payload] ?? 0;
    if (version > 1) {
      refuse(`${box.type} version ${version} is not understood.`);
      return;
    }
    const width = version === 1 ? 8 : 4;
    const createdAt = payload + 4;
    const modifiedAt = createdAt + width;
    if (modifiedAt + width > box.start + box.size) {
      fail(`${box.type} box is too small for its dates.`);
    }
    const created = version === 1 ? u64(bytes, createdAt) : u32(bytes, createdAt);
    const modified = version === 1 ? u64(bytes, modifiedAt) : u32(bytes, modifiedAt);
    ranges.push({ start: createdAt, end: modifiedAt + width });
    if (created === 0 && modified === 0) return;
    const value =
      created === modified
        ? macDate(created)
        : `created ${macDate(created)}, modified ${macDate(modified)}`;
    fields.push({
      id: `${kind}:date:${box.path}`,
      group: "Dates & software",
      name: `${box.type}Dates`,
      label: `${what} dates (${box.type})`,
      value: `${value}; zeroed in place on export`,
      risk: "medium",
      riskReason: "Exact timestamps reveal when you were somewhere.",
      removal: { kind: "box", identity: box.path },
    });
  };

  /* Metadata box parents with display children. */
  const boxParent = (
    box: Box,
    parentLabel: string,
    children: MetaField[],
    parentRisk: Risk = "medium",
    parentGroup = "Other metadata",
  ) => {
    ranges.push({ start: box.start, end: box.start + box.size });
    const id = `${kind}:box:${box.path}`;
    const risk: Risk = children.some((child) => child.risk === "high")
      ? "high"
      : parentRisk;
    fields.push({
      id,
      group: parentGroup,
      name: `${label}Box${box.type.trim() || "unknown"}`,
      label: parentLabel,
      value: `${formatBytes(box.size)}; converted to a free box in place on export, size and offsets unchanged`,
      risk,
      riskReason: "Metadata box; fields below show what is inside where it can be itemized.",
      removal: { kind: "box", identity: box.path },
    });
    for (const child of children) fields.push({ ...child, parentId: id });
  };

  const childField = (
    box: Box,
    suffix: string,
    key: string,
    displayLabel: string,
    value: string,
  ): MetaField => {
    const info = classifyKey(key);
    return {
      id: `${kind}:box:${box.path}:${suffix}`,
      group: info.group,
      name: key,
      label: displayLabel,
      value,
      risk: info.risk,
      riskReason: info.reason,
      removal: { kind: "display" },
    };
  };

  /** Itemize an ilst box (iTunes atoms or QuickTime keys). */
  const ilstChildren = (ilst: Box, keys: string[] | null): MetaField[] => {
    const out: MetaField[] = [];
    const items = parseBoxes(bytes, ilst.start + ilst.header, ilst.start + ilst.size, 0, ilst.path);
    for (const item of items) {
      let key = item.type;
      let displayLabel = ITUNES_LABELS[item.type] ?? item.type;
      if (keys) {
        const index = u32(bytes, item.start + 4);
        key = keys[index - 1] ?? `key ${index}`;
        displayLabel = key;
      }
      if (item.type === "----") {
        // Custom field: mean and name atoms name the real key.
        const parts = parseBoxes(bytes, item.start + item.header, item.start + item.size, 0, item.path);
        const mean = parts.find((part) => part.type === "mean");
        const name = parts.find((part) => part.type === "name");
        const meanText = mean ? decodeText(bytes.subarray(mean.start + mean.header + 4, mean.start + mean.size)) : "";
        const nameText = name ? decodeText(bytes.subarray(name.start + name.header + 4, name.start + name.size)) : "";
        if (meanText || nameText) {
          key = [meanText, nameText].filter(Boolean).join(".");
          displayLabel = key;
        }
      }
      const dataBoxes = parseBoxes(bytes, item.start + item.header, item.start + item.size, 0, item.path)
        .filter((part) => part.type === "data");
      const value =
        item.type === "covr"
          ? `embedded cover image, ${formatBytes(item.size)}`
          : dataBoxes.length > 0
            ? dataBoxes.map((data) => decodeDataAtom(bytes, data)).join("; ")
            : decodeAtomValue(bytes, item);
      const field = childField(item, `${item.type}-${out.length}`, key, displayLabel, value);
      if (item.type === "covr") {
        field.group = "Thumbnail";
        field.risk = "high";
        field.riskReason = "An embedded cover image can show a frame you did not choose to share.";
      }
      if (item.type === "\u00a9xyz") {
        field.group = "Location (GPS)";
        field.risk = "high";
      }
      out.push(field);
    }
    return out;
  };

  /** Itemize a meta box: keys plus ilst, or ilst atoms alone. */
  const metaChildren = (meta: Box): MetaField[] => {
    const inner = parseBoxes(bytes, meta.start + meta.header + 4, meta.start + meta.size, 0, meta.path);
    let keys: string[] | null = null;
    const keysBox = inner.find((box) => box.type === "keys");
    if (keysBox) {
      keys = [];
      let pos = keysBox.start + keysBox.header + 4;
      const count = u32(bytes, pos);
      pos += 4;
      for (let i = 0; i < count && pos + 8 <= keysBox.start + keysBox.size; i += 1) {
        const size = u32(bytes, pos);
        if (size < 8 || pos + size > keysBox.start + keysBox.size) break;
        keys.push(decodeText(bytes.subarray(pos + 8, pos + size)));
        pos += size;
      }
    }
    const ilst = inner.find((box) => box.type === "ilst");
    if (ilst) return ilstChildren(ilst, keys);
    return inner
      .filter((box) => box.type !== "hdlr")
      .map((box) =>
        childField(box, `${box.type}-${box.start}`, box.type, `${label} meta ${box.type.trim()} box`, formatBytes(box.size)),
      );
  };

  /** Itemize a udta box: QT atoms, meta, loci, and friends. */
  const udtaChildren = (udta: Box): MetaField[] => {
    const out: MetaField[] = [];
    let items: Box[];
    try {
      items = parseBoxes(bytes, udta.start + udta.header, udta.start + udta.size, 0, udta.path);
    } catch {
      return out;
    }
    for (const item of items) {
      if (item.type === "meta") {
        out.push(...metaChildren(item));
      } else if (item.type === "loci") {
        out.push(childField(item, `loci-${out.length}`, "loci", QT_ATOM_LABELS.loci as string, decodeLoci(bytes, item)));
      } else if (item.type === "uuid" && isXmpUuid(bytes, item)) {
        out.push(childField(item, `uuid-${out.length}`, "XMP", "XMP packet (uuid)", formatBytes(item.size)));
      } else {
        const displayLabel = QT_ATOM_LABELS[item.type] ?? `${label} ${item.type.trim()} atom`;
        out.push(childField(item, `${item.type}-${out.length}`, item.type, displayLabel, decodeAtomValue(bytes, item)));
      }
    }
    return out;
  };

  const targetBox = (box: Box) => {
    if (box.type === "udta") {
      boxParent(box, `${label} user data (udta)`, udtaChildren(box));
    } else if (box.type === "meta") {
      boxParent(box, `${label} metadata (meta)`, metaChildren(box));
    } else if (box.type === "uuid" && isXmpUuid(bytes, box)) {
      boxParent(box, "XMP packet (uuid)", [], "medium", "XMP");
    } else if (box.type === "XMP_" || box.type === "xml " || box.type === "bxml") {
      boxParent(box, "XMP packet", [], "medium", "XMP");
    } else if (box.type === "prft") {
      boxParent(box, "Producer reference time (prft)", [], "medium", "Dates & software");
    } else if (box.type === "loci") {
      boxParent(box, "Location (3GPP loci)", [
        childField(box, "loci", "loci", QT_ATOM_LABELS.loci as string, decodeLoci(bytes, box)),
      ], "high", "Location (GPS)");
    } else if (QT_ATOM_LABELS[box.type] || box.type.startsWith("\u00a9")) {
      const displayLabel = QT_ATOM_LABELS[box.type] ?? `${label} ${box.type.trim()} atom`;
      boxParent(box, displayLabel, [
        childField(box, box.type, box.type, displayLabel, decodeAtomValue(bytes, box)),
      ]);
    } else {
      const printable = /^[\x20-\x7e]{4}$/.test(box.type);
      boxParent(
        box,
        printable ? `${label} ${box.type.trim()} box` : `${label} box (unknown type)`,
        [],
      );
    }
  };

  /* Top level: known structure kept, metadata and unknown boxes
     neutralized, refusal shapes downgraded. */
  for (const box of top) {
    if (REFUSAL_TYPES[box.type]) refuse(REFUSAL_TYPES[box.type] as string);
    if (box.type === "ftyp" || box.type === "moov" || box.type === "mdat") continue;
    if (box.type === "free" || box.type === "skip" || box.type === "junk" || box.type === "wide") {
      const payloadStart = box.start + box.header;
      const payloadEnd = box.start + box.size;
      ranges.push({ start: payloadStart, end: payloadEnd });
      if (bytes.subarray(payloadStart, payloadEnd).some((byte) => byte !== 0)) {
        fields.push({
          id: `${kind}:box:${box.path}`,
          group: "Other metadata",
          name: `${label}FreeSpace`,
          label: `Free-space payload (${box.type.trim()})`,
          value: `${formatBytes(payloadEnd - payloadStart)} of nonzero free space; zeroed in place on export`,
          risk: "medium",
          riskReason: "Free space can hold remnants of metadata an earlier edit removed.",
          removal: { kind: "box", identity: box.path },
        });
      }
      continue;
    }
    if (box.type === "pdin") continue;
    targetBox(box);
  }

  /* Movie level. */
  const mvhd = firstChild(moov, "mvhd");
  if (mvhd) dateField(mvhd, "Movie");
  for (const box of moov.children) {
    if (REFUSAL_TYPES[box.type]) refuse(REFUSAL_TYPES[box.type] as string);
    if (box.type === "mvhd" || box.type === "trak") continue;
    if (box.type === "free" || box.type === "skip" || box.type === "junk") {
      ranges.push({ start: box.start + box.header, end: box.start + box.size });
      continue;
    }
    if (box.type === "hdlr") {
      targetBox(box);
      continue;
    }
    if (KNOWN_TYPES.has(box.type) && !TARGET_TYPES.has(box.type)) {
      // mvex and friends already refused above; nothing else
      // structural is expected here, so name it rather than
      // silently keep it.
      refuse(`movie-level box ${box.type.trim()} is not understood.`);
      continue;
    }
    targetBox(box);
  }

  /* Tracks: dates, handler names, sample extent proof, timed
     metadata disclosure, unknown-structure refusal. */
  const tracks: VideoTrack[] = [];
  const trakBoxes = childrenOf(moov, "trak");
  if (trakBoxes.length === 0) fail("the movie has no tracks.");

  trakBoxes.forEach((trak, trackIndex) => {
    const tkhd = firstChild(trak, "tkhd");
    let trackId: number | null = null;
    let width: number | null = null;
    let height: number | null = null;
    if (tkhd) {
      dateField(tkhd, `Track ${trackIndex + 1}`);
      const payload = tkhd.start + tkhd.header;
      const version = bytes[payload] ?? 0;
      const idAt = payload + 4 + (version === 1 ? 16 : 8);
      if (idAt + 4 <= tkhd.start + tkhd.size) trackId = u32(bytes, idAt);
      if (tkhd.size >= 8) {
        width = u32(bytes, tkhd.start + tkhd.size - 8) / 65536;
        height = u32(bytes, tkhd.start + tkhd.size - 4) / 65536;
        if (width === 0) width = null;
        if (height === 0) height = null;
      }
    }
    for (const box of trak.children) {
      if (REFUSAL_TYPES[box.type]) refuse(REFUSAL_TYPES[box.type] as string);
      if (box.type === "edts") {
        for (const child of box.children) {
          if (child.type !== "elst") {
            refuse(`edit-list box ${child.type.trim()} is not understood.`);
          }
        }
        continue;
      }
      if (["tkhd", "mdia", "tref", "tapt", "trgr"].includes(box.type)) continue;
      if (box.type === "free" || box.type === "skip" || box.type === "junk") {
        ranges.push({ start: box.start + box.header, end: box.start + box.size });
        continue;
      }
      if (TARGET_TYPES.has(box.type) || box.type.startsWith("\u00a9") || QT_ATOM_LABELS[box.type]) {
        targetBox(box);
        continue;
      }
      refuse(`track-level box ${box.type.trim()} is not understood.`);
    }

    const mdia = firstChild(trak, "mdia");
    if (!mdia) {
      refuse(`track ${trackIndex + 1} has no media box.`);
      tracks.push({
        index: trackIndex, trackId, handler: "unknown", codec: null,
        width, height, durationSeconds: null, timedMetadata: null,
      });
      return;
    }
    const mdhd = firstChild(mdia, "mdhd");
    let durationSeconds: number | null = null;
    if (mdhd) {
      dateField(mdhd, `Track ${trackIndex + 1} media`);
      const payload = mdhd.start + mdhd.header;
      const version = bytes[payload] ?? 0;
      const timescaleAt = payload + 4 + (version === 1 ? 16 : 8);
      const durationAt = timescaleAt + 4;
      if (durationAt + (version === 1 ? 8 : 4) <= mdhd.start + mdhd.size) {
        const timescale = u32(bytes, timescaleAt);
        const duration = version === 1 ? u64(bytes, durationAt) : u32(bytes, durationAt);
        if (timescale > 0) durationSeconds = duration / timescale;
      }
    }
    let handler = "unknown";
    const hdlr = firstChild(mdia, "hdlr");
    if (hdlr) {
      const payload = hdlr.start + hdlr.header;
      handler = ascii(bytes, payload + 8, 4);
      const nameStart = payload + 24;
      const nameEnd = hdlr.start + hdlr.size;
      if (nameEnd > nameStart) {
        ranges.push({ start: nameStart, end: nameEnd });
        const name = decodeText(bytes.subarray(nameStart, nameEnd));
        if (name) {
          fields.push({
            id: `${kind}:hdlr:${trak.path}`,
            group: "Other metadata",
            name: "HandlerName",
            label: `Track ${trackIndex + 1} handler name`,
            value: `${name}; zeroed in place on export`,
            risk: "medium",
            riskReason: "Handler names can carry device or software detail.",
            removal: { kind: "box", identity: hdlr.path },
          });
        }
      }
    }
    for (const box of mdia.children) {
      if (REFUSAL_TYPES[box.type]) refuse(REFUSAL_TYPES[box.type] as string);
      if (["mdhd", "hdlr", "minf"].includes(box.type)) continue;
      if (TARGET_TYPES.has(box.type)) {
        targetBox(box);
        continue;
      }
      refuse(`media-level box ${box.type.trim()} is not understood.`);
    }

    const minf = firstChild(mdia, "minf");
    const stbl = minf ? firstChild(minf, "stbl") : undefined;
    if (minf) {
      const minfHdlr = firstChild(minf, "hdlr");
      if (minfHdlr) {
        const nameStart = minfHdlr.start + minfHdlr.header + 24;
        const nameEnd = minfHdlr.start + minfHdlr.size;
        if (nameEnd > nameStart) ranges.push({ start: nameStart, end: nameEnd });
      }
      for (const box of minf.children) {
        if (REFUSAL_TYPES[box.type]) refuse(REFUSAL_TYPES[box.type] as string);
        if (["vmhd", "smhd", "nmhd", "hmhd", "dinf", "stbl", "hdlr"].includes(box.type)) continue;
        refuse(`media-information box ${box.type.trim()} is not understood.`);
      }
      const dinf = firstChild(minf, "dinf");
      const dref = dinf ? firstChild(dinf, "dref") : undefined;
      if (dref) {
        const entries = parseBoxes(bytes, dref.start + dref.header + 8, dref.start + dref.size, 0, dref.path);
        for (const entry of entries) {
          const flags = entry.size >= 12 ? u32(bytes, entry.start + entry.header) & 0xffffff : 0;
          if ((entry.type === "url " || entry.type === "urn ") && (flags & 1) === 0) {
            refuse("a track references media data outside this file (external data reference).");
          }
          if (entry.type === "alis") {
            refuse("a track references media data by alias (alis), outside this file.");
          }
        }
      }
    }

    let codec: string | null = null;
    if (!stbl) {
      refuse(`track ${trackIndex + 1} has no sample table.`);
    } else {
      for (const box of stbl.children) {
        if (REFUSAL_TYPES[box.type]) refuse(REFUSAL_TYPES[box.type] as string);
        if (!KNOWN_TYPES.has(box.type)) {
          refuse(`sample-table box ${box.type.trim()} is not understood.`);
        }
      }
      const stsd = firstChild(stbl, "stsd");
      if (stsd && stsd.size >= stsd.header + 16) {
        const entryStart = stsd.start + stsd.header + 8;
        codec = ascii(bytes, entryStart + 4, 4);
        if (["encv", "enca", "encf", "encs"].includes(codec)) {
          refuse(`track ${trackIndex + 1} uses an encrypted sample entry (${codec}).`);
        }
        // Protection scheme boxes hide inside the sample entry.
        const entrySize = u32(bytes, entryStart);
        const entryEnd = Math.min(entryStart + entrySize, stsd.start + stsd.size);
        const scanFrom = entryStart + 8;
        for (let pos = scanFrom; pos + 8 <= entryEnd; pos += 1) {
          const type = ascii(bytes, pos + 4, 4);
          if (type === "sinf" || type === "schm" || type === "schi") {
            const size = u32(bytes, pos);
            if (size >= 8 && pos + size <= entryEnd) {
              refuse(`track ${trackIndex + 1} carries protection scheme data (${type}); encrypted video is read-only here.`);
              break;
            }
          }
        }
      }
      // Sample extent proof: every chunk must land inside mdat.
      const stco = firstChild(stbl, "stco");
      const co64 = firstChild(stbl, "co64");
      const stsz = firstChild(stbl, "stsz");
      const stsc = firstChild(stbl, "stsc");
      const chunkBox = stco ?? co64;
      if (chunkBox) {
        chunkTableRanges.push({ start: chunkBox.start, end: chunkBox.start + chunkBox.size });
      }
      if (!chunkBox || !stsz || !stsc) {
        refuse(`track ${trackIndex + 1} sample table is incomplete (stco/co64, stsz, and stsc are required to prove sample extents).`);
      } else {
        const chunkCount = u32(bytes, chunkBox.start + chunkBox.header + 4);
        if (chunkBox.header + 8 + chunkCount * (co64 ? 8 : 4) > chunkBox.size) {
          fail("chunk offset table overruns its box.");
        }
        const chunkOffsets: number[] = [];
        let pos = chunkBox.start + chunkBox.header + 8;
        for (let i = 0; i < chunkCount; i += 1) {
          if (co64) {
            chunkOffsets.push(u64(bytes, pos));
            pos += 8;
          } else {
            chunkOffsets.push(u32(bytes, pos));
            pos += 4;
          }
        }
        if (pos > chunkBox.start + chunkBox.size) fail("chunk offset table overruns its box.");
        const sampleSize = u32(bytes, stsz.start + stsz.header + 4);
        const sampleCount = u32(bytes, stsz.start + stsz.header + 8);
        const sampleSizes: number[] = [];
        if (sampleSize === 0 && stsz.header + 12 + sampleCount * 4 > stsz.size) {
          fail("sample size table overruns its box.");
        }
        if (sampleSize === 0) {
          let sizePos = stsz.start + stsz.header + 12;
          for (let i = 0; i < sampleCount; i += 1) {
            sampleSizes.push(u32(bytes, sizePos));
            sizePos += 4;
          }
          if (sizePos > stsz.start + stsz.size) fail("sample size table overruns its box.");
        }
        const stscCount = u32(bytes, stsc.start + stsc.header + 4);
        if (stsc.header + 8 + stscCount * 12 > stsc.size) {
          fail("sample-to-chunk table overruns its box.");
        }
        const stscEntries: Array<{ firstChunk: number; perChunk: number }> = [];
        let stscPos = stsc.start + stsc.header + 8;
        for (let i = 0; i < stscCount; i += 1) {
          stscEntries.push({
            firstChunk: u32(bytes, stscPos),
            perChunk: u32(bytes, stscPos + 4),
          });
          stscPos += 12;
        }
        if (stscPos > stsc.start + stsc.size) fail("sample-to-chunk table overruns its box.");
        let sampleIndex = 0;
        for (let chunk = 0; chunk < chunkCount; chunk += 1) {
          let perChunk = 0;
          for (const entry of stscEntries) {
            if (entry.firstChunk <= chunk + 1) perChunk = entry.perChunk;
          }
          let chunkBytes = 0;
          for (let s = 0; s < perChunk && sampleIndex < sampleCount; s += 1) {
            chunkBytes += sampleSize !== 0 ? sampleSize : (sampleSizes[sampleIndex] ?? 0);
            sampleIndex += 1;
          }
          const start = chunkOffsets[chunk] ?? 0;
          const inside = mdatRanges.some(
            (range) => start >= range.start && start + chunkBytes <= range.end,
          );
          if (!inside) {
            refuse(`track ${trackIndex + 1} chunk ${chunk + 1} samples fall outside mdat, so sample extents cannot be proven untouched.`);
            break;
          }
        }
      }
    }

    const timedCodecs: Record<string, string> = {
      gpmd: "timed GPS/telemetry track (GoPro GPMF)",
      camm: "timed camera-motion metadata track",
      tx3g: "subtitle/text track",
      text: "subtitle/text track",
      sbtl: "subtitle track",
      stpp: "subtitle track (TTML)",
      wvtt: "subtitle track (WebVTT)",
      tmcd: "timecode track",
      meta: "timed metadata track",
    };
    let timedMetadata: string | null = null;
    if (codec && timedCodecs[codec]) timedMetadata = timedCodecs[codec] as string;
    else if (["text", "sbtl", "subt", "tmcd", "meta"].includes(handler)) {
      timedMetadata = handler === "tmcd" ? "timecode track" : "timed metadata/text track";
    }
    const tref = firstChild(trak, "tref");
    if (tref && childrenOf(tref, "chap").length > 0 && !timedMetadata) {
      timedMetadata = "chapter track reference";
    }
    tracks.push({
      index: trackIndex, trackId, handler, codec, width, height,
      durationSeconds, timedMetadata,
    });
  });

  /* File facts and residual disclosure. */
  for (const track of tracks) {
    const parts = [
      track.handler.trim() || "unknown handler",
      track.codec ? `codec ${track.codec.trim()}` : null,
      track.width && track.height ? `${track.width} × ${track.height}` : null,
      track.durationSeconds !== null ? `${track.durationSeconds.toFixed(1)} s` : null,
    ].filter(Boolean);
    fields.push(fileFact(
      `Track${track.index + 1}`,
      `Track ${track.index + 1}${track.timedMetadata ? " (kept)" : ""}`,
      track.timedMetadata
        ? `${parts.join(", ")}; ${track.timedMetadata}: sample data kept, not removed by the strip`
        : parts.join(", "),
    ));
  }
  const timed = tracks.filter((track) => track.timedMetadata);
  if (timed.length > 0) {
    warnings.push(
      `This ${label} carries timed metadata sample data (${timed.map((track) => `track ${track.index + 1}: ${track.timedMetadata}`).join("; ")}). GPS tracks, subtitles, chapters, and timecode live in media samples, not header metadata, so the strip keeps them and does not count them as removed. Removing whole tracks would change the file structure and is not offered.`,
    );
  }
  warnings.push(
    `${label} strip zeroes header dates and metadata boxes in place; file size, mdat media bytes, and chunk offsets do not move. It does not remove timed GPS, subtitle, chapter, or timecode sample data, and files over ${VIDEO_MAX_BYTES / (1024 * 1024)} MB are inspect-only.`,
  );

  const info: VideoInfo = {
    kind,
    brands,
    tracks,
    neutralizedRanges: mergeRanges(ranges),
    mdatRanges,
    chunkTableRanges,
    refusal,
  };
  return { info, fields, warnings };
}

/**
 * Neutralize metadata in place. Size and offsets are unchanged
 * by construction; mdat and sample tables are never written.
 * Throws with the refusal reason for downgraded files.
 */
export function stripVideoMetadata(bytes: Uint8Array): Uint8Array {
  const { info } = parseVideo(bytes);
  if (info.refusal) throw new Error(info.refusal);
  const out = new Uint8Array(bytes);
  for (const range of info.neutralizedRanges) {
    out.fill(0, range.start, range.end);
  }
  // Convert neutralized metadata boxes to free boxes: the range
  // already covers the whole box, so restore size and write the
  // free type over the zeroed header. Date and handler-name
  // ranges are payload-only and stay zeroed in place.
  const top = parseBoxes(bytes, 0, bytes.length, 0, "");
  const convert = (box: Box) => {
    const whole = info.neutralizedRanges.some(
      (range) => range.start <= box.start && range.end >= box.start + box.size,
    );
    if (!whole) return;
    if (["ftyp", "moov", "mdat", "trak", "mdia", "minf", "stbl"].includes(box.type)) return;
    if (["free", "skip", "junk", "wide"].includes(box.type)) {
      // Free-space payloads were zeroed; keep the original header.
      out.set(bytes.subarray(box.start, box.start + box.header), box.start);
      return;
    }
    out.set(bytes.subarray(box.start, box.start + 4), box.start);
    out.set([0x66, 0x72, 0x65, 0x65], box.start + 4); // free
    if (box.header > 8 && box.type !== "uuid") {
      out.set(bytes.subarray(box.start + 8, box.start + box.header), box.start + 8);
    }
  };
  walk(top, convert);
  // Metadata boxes nested inside udta/meta are inside a converted
  // parent range and stay zeroed; only top, movie, and track
  // level boxes need the free conversion, which walk covers via
  // parsed containers. udta children are not parsed as boxes
  // here, so they remain zero bytes inside the free parent.
  return out;
}

/** mdat payload bytes concatenated, for hash comparison. */
export function videoMdatBytes(bytes: Uint8Array): Uint8Array {
  const { info } = parseVideo(bytes);
  const total = info.mdatRanges.reduce((sum, range) => sum + (range.end - range.start), 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const range of info.mdatRanges) {
    out.set(bytes.subarray(range.start, range.end), pos);
    pos += range.end - range.start;
  }
  return out;
}

/**
 * The in-place proof: same size, mdat payloads byte-identical,
 * stco/co64 tables byte-identical, and every differing byte
 * confined to a neutralized range of the original.
 */
export function videoStripProof(original: Uint8Array, exported: Uint8Array): boolean {
  if (original.length !== exported.length) return false;
  let info: VideoInfo;
  try {
    info = parseVideo(original).info;
    parseVideo(exported);
  } catch {
    return false;
  }
  for (const range of [...info.mdatRanges, ...info.chunkTableRanges]) {
    for (let i = range.start; i < range.end; i += 1) {
      if (original[i] !== exported[i]) return false;
    }
  }
  let rangeIndex = 0;
  const ranges = info.neutralizedRanges;
  for (let i = 0; i < original.length; i += 1) {
    if (original[i] === exported[i]) continue;
    while (rangeIndex < ranges.length && (ranges[rangeIndex] as { end: number }).end <= i) {
      rangeIndex += 1;
    }
    const range = ranges[rangeIndex];
    if (!range || i < range.start || i >= range.end) return false;
  }
  return true;
}
