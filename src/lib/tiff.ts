/**
 * Classic TIFF rebuild (v0.6.11), lazy-loaded from metadata.ts only
 * when a TIFF file is read, so the initial bundle does not carry it.
 *
 * TIFF metadata is the file structure: descriptive tags sit in the
 * same image directory (IFD0) as the structural tags that point at
 * the image strips or tiles. The honest shape is a rebuild with a
 * strict whitelist. Every IFD0 tag must classify as structural
 * (always kept, never listed), descriptive (a per-field row),
 * a metadata parent blob (XMP, IPTC, ICC, Photoshop, Print Image
 * Matching, kept or removed whole), a sub-IFD pointer (Exif, GPS),
 * or the JPEG thumbnail pair. Anything else, a multi-page or
 * SubIFD file, DNG, old-style JPEG, free-space pointers, or a
 * structure whose extents overlap or do not add up against the
 * image geometry throws, and the caller downgrades that file to
 * read-only with the reason instead of exporting a corrupt guess.
 *
 * The rebuild copies strip/tile extents and kept tag values byte
 * for byte in the file's own byte order, remaps every offset, and
 * drops unreferenced bytes. BigTIFF (magic 43) is detected and
 * listed read-only; it is never rebuilt here.
 */
import { formatBytes } from "./bytes";
import { tagName } from "./exif-tags";
import {
  classifyField,
  decimalToGps,
  editableDefForKey,
  exifFieldId,
  formatValue,
  gpsToDecimal,
  groupFor,
  keptPredicate,
  labelFor,
  metadataFields,
  type IfdName,
  type MetaField,
} from "./fields";
import type { FormatSupport } from "./format";

export type TiffIfd = "0th" | "Exif" | "GPS" | "Interop";

export interface TiffEntry {
  ifd: TiffIfd;
  tag: number;
  type: number;
  count: number;
  /** Value bytes exactly as stored, in the file's byte order. */
  data: Uint8Array;
}

export interface TiffExtent {
  start: number;
  length: number;
}

export interface TiffInfo {
  littleEndian: boolean;
  width: number;
  height: number;
  compression: number;
  layout: "strips" | "tiles";
  imageExtents: TiffExtent[];
  thumbnail: TiffExtent | null;
  entries: TiffEntry[];
}

type ReaderOutput = Record<string, Record<string, string>> | undefined;

const TYPE_SIZES: Record<number, number> = {
  1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8,
  11: 4, 12: 8, 13: 4,
};
const MAX_ENTRIES = 512;
const MAX_EXTENTS = 100000;

function fail(reason: string): never {
  throw new Error(`TIFF rebuild refused: ${reason}`);
}

/* ------------------------------------------------------------------ */
/* IFD0 whitelist                                                      */
/* ------------------------------------------------------------------ */

type TagClass =
  | "structural"
  | "descriptive"
  | "xmp"
  | "iptc"
  | "icc"
  | "photoshop"
  | "pim"
  | "pointer"
  | "thumbnail";

const STRUCTURAL = new Set([
  254, 255, 256, 257, 258, 259, 262, 263, 264, 265, 266, 273, 277,
  278, 279, 284, 290, 291, 292, 293, 301, 317, 318, 319, 320, 321,
  322, 323, 324, 325, 332, 333, 334, 336, 338, 339, 340, 341, 342,
  343, 344, 345, 346, 347, 515, 529, 530, 531, 532, 33421, 33422,
  34857,
]);

const DESCRIPTIVE = new Set([
  11, 269, 270, 271, 272, 274, 282, 283, 285, 286, 287, 296, 297,
  305, 306, 315, 316, 337, 18246, 18249, 32781, 33423, 33432, 33434,
  33437, 33550, 33922, 34264, 34735, 34736, 34737, 34850, 34852,
  34855, 34856, 34858, 34859, 34864, 34865, 34866, 34867, 34868,
  34869, 36864, 36867, 36868, 37121, 37122, 37377, 37378, 37379,
  37380, 37381, 37382, 37383, 37384, 37385, 37386, 37387, 37388,
  37389, 37390, 37391, 37392, 37393, 37394, 37395, 37396, 37397,
  37398, 37399, 37500, 37510, 37520, 37521, 37522, 37724, 40091,
  40092, 40093, 40094, 40095, 40960, 40961, 40962, 40963, 40964,
  41483, 41484, 41486, 41487, 41488, 41492, 41493, 41495, 41728,
  41729, 41730, 41985, 41986, 41987, 41988, 41989, 41990, 41991,
  41992, 41993, 41994, 41995, 41996, 42016, 42032, 42033, 42034,
  42035, 42036, 42037, 42112, 42113, 42240,
]);

const PARENTS: Record<number, TagClass> = {
  700: "xmp",
  33723: "iptc",
  34377: "photoshop",
  34675: "icc",
  50341: "pim",
};

/** Tags refused by name, with the reason shown to the user. */
const REFUSED: Record<number, string> = {
  288: "free-space offset tags (288/289) point at unreferenced bytes the rebuild cannot account for",
  289: "free-space offset tags (288/289) point at unreferenced bytes the rebuild cannot account for",
  330: "SubIFDs (tag 330) carry reduced-resolution pages this rebuild does not prove safe",
  351: "an OPI proxy reference (tag 351) points outside the image data",
  512: "old-style JPEG compression (tag 512) stores the image as an interchange stream, not strips",
  517: "old-style JPEG predictors (tag 517) are not proven safe to rebuild",
  518: "old-style JPEG point transforms (tag 518) are not proven safe to rebuild",
  519: "JPEG table offset arrays (tags 519 to 521) point at table extents this rebuild does not remap",
  520: "JPEG table offset arrays (tags 519 to 521) point at table extents this rebuild does not remap",
  521: "JPEG table offset arrays (tags 519 to 521) point at table extents this rebuild does not remap",
};

export function tiffTagClass(tag: number): TagClass | null {
  if (STRUCTURAL.has(tag)) return "structural";
  if (DESCRIPTIVE.has(tag)) return "descriptive";
  const parent = PARENTS[tag];
  if (parent) return parent;
  if (tag === 34665 || tag === 34853) return "pointer";
  if (tag === 513 || tag === 514) return "thumbnail";
  return null;
}

/** Names for descriptive tags the EXIF tag table does not carry. */
const EXTRA_NAMES: Record<number, string> = {
  285: "PageName",
  286: "XPosition",
  287: "YPosition",
  297: "PageNumber",
  337: "TargetPrinter",
  33550: "ModelPixelScale",
  33922: "ModelTiepoint",
  34264: "ModelTransformation",
  34735: "GeoKeyDirectory",
  34736: "GeoDoubleParams",
  34737: "GeoAsciiParams",
  37724: "ImageSourceData",
  42112: "GDALMetadata",
  42113: "GDALNoData",
};

const GEO_TAGS = new Set([33550, 33922, 34264, 34735, 34736, 34737]);

/* ------------------------------------------------------------------ */
/* Entry decoding (display only; values are copied raw)                */
/* ------------------------------------------------------------------ */

function decodeEntry(entry: TiffEntry, littleEndian: boolean): unknown {
  const { type, count, data } = entry;
  if (entry.tag >= 40091 && entry.tag <= 40095 && type === 1) {
    // Windows XP tags: UTF-16LE byte strings.
    let out = "";
    for (let i = 0; i + 1 < data.length; i += 2) {
      const code = (data[i] ?? 0) | ((data[i + 1] ?? 0) << 8);
      if (code === 0) break;
      out += String.fromCharCode(code);
    }
    return out;
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const le = littleEndian;
  switch (type) {
    case 2:
      return new TextDecoder("utf-8", { fatal: false })
        .decode(data)
        .replace(/\0+$/, "");
    case 1:
    case 6:
    case 7: {
      if (type === 7) {
        let out = "";
        for (const byte of data) out += String.fromCharCode(byte);
        return out;
      }
      return count === 1 ? (data[0] ?? 0) : [...data];
    }
    case 3:
    case 8: {
      const values = Array.from({ length: count }, (_, i) =>
        type === 3 ? view.getUint16(i * 2, le) : view.getInt16(i * 2, le),
      );
      return count === 1 ? values[0] : values;
    }
    case 4:
    case 9:
    case 13: {
      const values = Array.from({ length: count }, (_, i) =>
        type === 9 ? view.getInt32(i * 4, le) : view.getUint32(i * 4, le),
      );
      return count === 1 ? values[0] : values;
    }
    case 5:
    case 10: {
      const pairs = Array.from({ length: count }, (_, i) =>
        type === 5
          ? [view.getUint32(i * 8, le), view.getUint32(i * 8 + 4, le)]
          : [view.getInt32(i * 8, le), view.getInt32(i * 8 + 4, le)],
      );
      return count === 1 ? pairs[0] : pairs;
    }
    case 11: {
      const values = Array.from({ length: count }, (_, i) =>
        view.getFloat32(i * 4, le),
      );
      return count === 1 ? values[0] : values;
    }
    case 12: {
      const values = Array.from({ length: count }, (_, i) =>
        view.getFloat64(i * 8, le),
      );
      return count === 1 ? values[0] : values;
    }
    case 16:
    case 17:
    case 18: {
      // BigTIFF LONG8/SLONG8/IFD8, display path only.
      const values = Array.from({ length: count }, (_, i) =>
        Number(view.getBigUint64(i * 8, le)),
      );
      return count === 1 ? values[0] : values;
    }
    default:
      return null;
  }
}

function numbersOf(entry: TiffEntry | undefined, le: boolean): number[] {
  if (!entry) return [];
  const value = decodeEntry(entry, le);
  if (typeof value === "number") return [value];
  if (Array.isArray(value)) {
    return value.filter((item): item is number => typeof item === "number");
  }
  return [];
}

function firstNumber(
  entries: TiffEntry[],
  tag: number,
  le: boolean,
): number | null {
  const entry = entries.find((item) => item.ifd === "0th" && item.tag === tag);
  const values = numbersOf(entry, le);
  return values.length > 0 ? (values[0] ?? null) : null;
}

/* ------------------------------------------------------------------ */
/* Classic TIFF parser                                                 */
/* ------------------------------------------------------------------ */

interface RawIfd {
  entries: TiffEntry[];
  next: number;
  directory: TiffExtent;
  pointers: Array<{ tag: number; offset: number }>;
}

export function isBigTiff(bytes: Uint8Array): boolean {
  return (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 43 && bytes[3] === 0) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 43)
  );
}

export function parseTiff(bytes: Uint8Array): TiffInfo {
  if (isBigTiff(bytes)) {
    fail("this is a BigTIFF file (magic 43); BigTIFF is read-only here, only classic TIFF is rebuilt");
  }
  if (bytes.length < 8) fail("the file is too short to hold a TIFF header");
  const le = bytes[0] === 0x49 && bytes[1] === 0x49;
  const be = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!le && !be) fail("the file has no TIFF byte-order mark");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, le);
  const u32 = (at: number) => view.getUint32(at, le);
  if (u16(2) !== 42) fail("the file has bad TIFF magic");
  const firstIfd = u32(4);
  if (firstIfd === 0) fail("the file has no image directory");

  const directories: TiffExtent[] = [{ start: 0, length: 8 }];
  const visited = new Set<number>();

  function readIfd(ifd: TiffIfd, offset: number): RawIfd {
    if (offset + 2 > bytes.length) fail(`the ${ifd} directory offset is out of bounds`);
    if (visited.has(offset)) fail(`the ${ifd} directory offset loops`);
    visited.add(offset);
    const count = u16(offset);
    if (count > MAX_ENTRIES) fail(`the ${ifd} directory declares ${count} entries`);
    const directoryLength = 2 + count * 12 + 4;
    if (offset + directoryLength > bytes.length) {
      fail(`the ${ifd} directory runs past the end of the file`);
    }
    directories.push({ start: offset, length: directoryLength });
    const entries: TiffEntry[] = [];
    const pointers: Array<{ tag: number; offset: number }> = [];
    const seenTags = new Set<number>();
    for (let i = 0; i < count; i += 1) {
      const at = offset + 2 + i * 12;
      const tag = u16(at);
      const type = u16(at + 2);
      const n = u32(at + 4);
      if (seenTags.has(tag)) fail(`tag ${tag} appears twice in the ${ifd} directory`);
      seenTags.add(tag);
      const size = TYPE_SIZES[type];
      if (size === undefined) fail(`tag ${tag} has unknown type ${type}, so its value cannot be sized`);
      const byteLen = n * size;
      if (!Number.isSafeInteger(byteLen) || byteLen > bytes.length) {
        fail(`tag ${tag} declares ${n} values, more than the file can hold`);
      }
      let data: Uint8Array;
      if (byteLen <= 4) {
        data = new Uint8Array(bytes.subarray(at + 8, at + 8 + byteLen));
      } else {
        const valueOffset = u32(at + 8);
        if (valueOffset + byteLen > bytes.length) {
          fail(`tag ${tag} value runs past the end of the file`);
        }
        data = new Uint8Array(bytes.subarray(valueOffset, valueOffset + byteLen));
        directories.push({ start: valueOffset, length: byteLen });
      }
      const isPointer =
        (ifd === "0th" && (tag === 34665 || tag === 34853)) ||
        (ifd === "Exif" && (tag === 40965 || tag === 34853));
      if (isPointer) {
        if ((type !== 4 && type !== 13) || n !== 1) {
          fail(`pointer tag ${tag} is not a single LONG offset`);
        }
        const target = u32(at + 8);
        if (target === 0) fail(`pointer tag ${tag} points at offset zero`);
        pointers.push({ tag, offset: target });
        continue;
      }
      if (type === 13) {
        fail(`tag ${tag} is an IFD pointer the whitelist does not cover`);
      }
      entries.push({ ifd, tag, type, count: n, data });
    }
    return { entries, next: u32(offset + 2 + count * 12), directory: directories[directories.length - 1] as TiffExtent, pointers };
  }

  const main = readIfd("0th", firstIfd);
  if (main.next !== 0) {
    fail("this TIFF has more than one page directory (multi-page or a thumbnail directory); only single-page classic TIFF is rebuilt");
  }

  // Whitelist classification for the image directory.
  for (const entry of main.entries) {
    const refused = REFUSED[entry.tag];
    if (refused) fail(refused);
    if (entry.tag >= 50706 && entry.tag <= 51123) {
      fail(`tag ${entry.tag} marks this as a DNG raw file; DNG is read-only here`);
    }
    if (tiffTagClass(entry.tag) === null) {
      fail(`tag ${entry.tag} in the image directory is not on the structural whitelist, so its role in rendering cannot be proven`);
    }
  }

  const entries: TiffEntry[] = [...main.entries];
  const subIfds: Array<[TiffIfd, number]> = [];
  for (const pointer of main.pointers) {
    subIfds.push([pointer.tag === 34665 ? "Exif" : "GPS", pointer.offset]);
  }
  const seenSub = new Set<TiffIfd>();
  while (subIfds.length > 0) {
    const [name, offset] = subIfds.shift() as [TiffIfd, number];
    if (seenSub.has(name)) fail(`the file has two ${name} directories`);
    seenSub.add(name);
    const sub = readIfd(name, offset);
    if (sub.next !== 0) fail(`the ${name} directory chains to another directory`);
    entries.push(...sub.entries);
    for (const pointer of sub.pointers) {
      subIfds.push([pointer.tag === 40965 ? "Interop" : "GPS", pointer.offset]);
    }
  }

  const get = (tag: number) =>
    main.entries.find((entry) => entry.tag === tag);
  const width = firstNumber(main.entries, 256, le);
  const height = firstNumber(main.entries, 257, le);
  if (!width || !height || width < 1 || height < 1) {
    fail("the image directory is missing ImageWidth or ImageLength");
  }
  if (!get(262)) fail("the image directory is missing PhotometricInterpretation");
  const compression = firstNumber(main.entries, 259, le) ?? 1;
  if (compression === 6) {
    fail("old-style JPEG compression (6) stores the image as an interchange stream, not strips");
  }
  const samplesPerPixel = firstNumber(main.entries, 277, le) ?? 1;
  const planar = firstNumber(main.entries, 284, le) ?? 1;
  if (planar !== 1 && planar !== 2) fail(`PlanarConfiguration ${planar} is not understood`);
  const planes = planar === 2 ? samplesPerPixel : 1;

  const stripOffsets = get(273);
  const stripCounts = get(279);
  const tileOffsets = get(324);
  const tileCounts = get(325);
  const hasStrips = Boolean(stripOffsets || stripCounts);
  const hasTiles = Boolean(tileOffsets || tileCounts);
  if (hasStrips === hasTiles) {
    fail(hasStrips
      ? "the file carries both strip and tile image data"
      : "the file carries no strip or tile image data");
  }
  let layout: "strips" | "tiles";
  let offsets: number[];
  let counts: number[];
  let expected: number;
  if (hasStrips) {
    layout = "strips";
    if (!stripOffsets || !stripCounts) fail("strip offsets and byte counts must appear together");
    offsets = numbersOf(stripOffsets, le);
    counts = numbersOf(stripCounts, le);
    const rowsPerStrip = firstNumber(main.entries, 278, le);
    if (rowsPerStrip === 0) fail("RowsPerStrip is zero");
    const perPlane =
      rowsPerStrip === null || rowsPerStrip >= 0xffffffff
        ? 1
        : Math.ceil(height / rowsPerStrip);
    expected = perPlane * planes;
  } else {
    layout = "tiles";
    if (!tileOffsets || !tileCounts) fail("tile offsets and byte counts must appear together");
    const tileWidth = firstNumber(main.entries, 322, le);
    const tileLength = firstNumber(main.entries, 323, le);
    if (!tileWidth || !tileLength) fail("tiled data is missing TileWidth or TileLength");
    offsets = numbersOf(tileOffsets, le);
    counts = numbersOf(tileCounts, le);
    expected =
      Math.ceil(width / tileWidth) * Math.ceil(height / tileLength) * planes;
  }
  if (offsets.length !== counts.length || offsets.length !== expected) {
    fail(`the ${layout} table lists ${offsets.length} offsets and ${counts.length} byte counts, but the image geometry needs ${expected}`);
  }
  if (offsets.length > MAX_EXTENTS) fail(`the file declares ${offsets.length} image extents`);
  const imageExtents: TiffExtent[] = offsets.map((start, i) => {
    const length = counts[i] ?? 0;
    if (length < 1) fail(`image extent ${i} has a zero byte count`);
    if (start + length > bytes.length) fail(`image extent ${i} runs past the end of the file`);
    return { start, length };
  });

  let thumbnail: TiffExtent | null = null;
  const thumbOffset = get(513);
  const thumbLength = get(514);
  if (Boolean(thumbOffset) !== Boolean(thumbLength)) {
    fail("the JPEG thumbnail offset and length tags must appear together");
  }
  if (thumbOffset && thumbLength) {
    const start = numbersOf(thumbOffset, le)[0] ?? 0;
    const length = numbersOf(thumbLength, le)[0] ?? 0;
    if (start < 1 || length < 1 || start + length > bytes.length) {
      fail("the JPEG thumbnail extent is out of bounds");
    }
    thumbnail = { start, length };
  }

  // Overlap proof: image and thumbnail extents must not share bytes
  // with each other, the directories, or any tag value. A metadata
  // value hiding inside image bytes could not be removed honestly.
  const claimed: Array<{ extent: TiffExtent; what: string }> = [
    ...imageExtents.map((extent) => ({ extent, what: "image data" })),
    ...(thumbnail ? [{ extent: thumbnail, what: "thumbnail" }] : []),
  ];
  const overlaps = (a: TiffExtent, b: TiffExtent) =>
    a.start < b.start + b.length && b.start < a.start + a.length;
  for (let i = 0; i < claimed.length; i += 1) {
    for (let j = i + 1; j < claimed.length; j += 1) {
      const a = claimed[i] as { extent: TiffExtent; what: string };
      const b = claimed[j] as { extent: TiffExtent; what: string };
      if (overlaps(a.extent, b.extent)) {
        fail(`${a.what} and ${b.what} extents overlap`);
      }
    }
    for (const directory of directories) {
      const item = claimed[i] as { extent: TiffExtent; what: string };
      if (overlaps(item.extent, directory)) {
        fail(`${item.what} overlaps a directory or tag value`);
      }
    }
  }

  return {
    littleEndian: le,
    width,
    height,
    compression,
    layout,
    imageExtents,
    thumbnail,
    entries,
  };
}

/** Concatenated image extents, the pixel-identity proof input. */
export function tiffImageBytes(bytes: Uint8Array): Uint8Array {
  const info = parseTiff(bytes);
  const total = info.imageExtents.reduce((sum, e) => sum + e.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const extent of info.imageExtents) {
    out.set(bytes.subarray(extent.start, extent.start + extent.length), at);
    at += extent.length;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Field listing                                                       */
/* ------------------------------------------------------------------ */

const COMPRESSION_NAMES: Record<number, string> = {
  1: "Uncompressed",
  2: "CCITT modified Huffman",
  3: "CCITT Group 3 fax",
  4: "CCITT Group 4 fax",
  5: "LZW",
  7: "JPEG",
  8: "Deflate",
  32773: "PackBits",
  32946: "Deflate",
};

const ORIENTATION_NAMES: Record<number, string> = {
  1: "Horizontal (normal)",
  2: "Mirror horizontal",
  3: "Rotate 180",
  4: "Mirror vertical",
  5: "Mirror horizontal and rotate 270 CW",
  6: "Rotate 90 CW",
  7: "Mirror horizontal and rotate 90 CW",
  8: "Rotate 270 CW",
};

const PARENT_META: Record<
  string,
  { group: string; name: string; label: string; risk: MetaField["risk"]; reason: string }
> = {
  xmp: {
    group: "XMP",
    name: "XMPPacket",
    label: "XMP packet",
    risk: "medium",
    reason: "Metadata block removed or kept as a whole; fields below show what is inside.",
  },
  iptc: {
    group: "IPTC",
    name: "IPTCBlock",
    label: "IPTC block",
    risk: "medium",
    reason: "Metadata block removed or kept as a whole; fields below show what is inside.",
  },
  photoshop: {
    group: "IPTC",
    name: "PhotoshopBlock",
    label: "Photoshop image resources",
    risk: "high",
    reason: "Photoshop resource block; it can carry IPTC, paths, guides, and a preview thumbnail. Removed or kept as a whole.",
  },
  icc: {
    group: "Color profile",
    name: "ICCProfile",
    label: "ICC color profile",
    risk: "low",
    reason: "Color profile; removing it can shift colors.",
  },
  pim: {
    group: "Other metadata",
    name: "PrintImageMatching",
    label: "Print Image Matching block",
    risk: "medium",
    reason: "Printer matching data removed or kept as a whole.",
  },
};

function childFields(
  output: ReaderOutput,
  namespace: string,
  group: string,
  parentId: string,
): MetaField[] {
  const record = output?.[namespace];
  if (!record) return [];
  const fields: MetaField[] = [];
  for (const [name, value] of Object.entries(record)) {
    if (fields.length >= 60) break;
    const { risk, reason } = classifyField(name, group);
    fields.push({
      id: `${parentId}:${namespace}:${name}`,
      group,
      name,
      label: labelFor(name),
      value,
      risk,
      riskReason: reason,
      removal: { kind: "display" },
      parentId,
    });
  }
  return fields;
}

function iccChildren(output: ReaderOutput, parentId: string): MetaField[] {
  const all = childFields(output, "icc", "Color profile", parentId);
  const children = all
    .filter((child) =>
      [
        "ICC Description",
        "ICC Copyright",
        "ICC Device Model Description",
        "ICC Device Manufacturer for Display",
        "ICC Viewing Conditions Description",
        "Technology",
        "Profile/Device class",
      ].includes(child.name),
    )
    .slice(0, 8);
  if (all.length > children.length) {
    children.push({
      id: `${parentId}:summary`,
      group: "Color profile",
      name: "ICCProfileTags",
      label: "Other profile tags",
      value: `${all.length - children.length} color curve/matrix tags`,
      risk: "low",
      riskReason: "Color profile internals; removing the profile can shift colors.",
      removal: { kind: "display" },
      parentId,
    });
  }
  return children;
}

const FOLDED_GPS: Record<number, number> = { 1: 2, 3: 4, 5: 6 };

export interface TiffFieldFacts {
  width: number | null;
  height: number | null;
  compression: number | null;
  layoutText: string | null;
  littleEndian: boolean;
  thumbnailLength: number | null;
  readOnly: boolean;
}

/**
 * Fields from the whitelist parse: descriptive tags as per-field
 * rows with the same ids the EXIF editor uses, parent blobs with
 * reader children, the JPEG thumbnail, and File facts. Structural
 * tags are never listed, so no preset can remove the image layout.
 * In read-only mode (BigTIFF) every row is display-only.
 */
export function tiffFields(
  entries: TiffEntry[],
  facts: TiffFieldFacts,
  output: ReaderOutput,
): MetaField[] {
  const le = facts.littleEndian;
  const fields: MetaField[] = [];
  const fileFact = (name: string, label: string, value: string): MetaField => ({
    id: `tiff:file:${name}`,
    group: "File",
    name,
    label,
    value,
    risk: "low",
    riskReason: "Basic file facts.",
    removal: { kind: "display" },
  });
  if (facts.width && facts.height) {
    fields.push(fileFact("TiffDimensions", "Dimensions", `${facts.width} × ${facts.height}`));
  }
  if (facts.compression !== null) {
    fields.push(
      fileFact(
        "TiffCompression",
        "Compression",
        COMPRESSION_NAMES[facts.compression] ?? `Compression ${facts.compression}`,
      ),
    );
  }
  if (facts.layoutText) {
    fields.push(fileFact("TiffLayout", "Image data", facts.layoutText));
  }

  const hasIptcParent = entries.some((e) => e.ifd === "0th" && e.tag === 33723);
  for (const entry of entries) {
    const cls = entry.ifd === "0th" ? tiffTagClass(entry.tag) : "descriptive";
    if (cls === "structural" || cls === "pointer" || cls === null) continue;
    if (cls === "thumbnail") continue; // one Thumbnail field below
    if (entry.ifd === "GPS" && entry.tag in FOLDED_GPS) continue;

    if (cls !== "descriptive") {
      const meta = PARENT_META[cls] as (typeof PARENT_META)[string];
      const id = `tiff:tag:${entry.tag}`;
      let children: MetaField[] = [];
      if (!facts.readOnly) {
        if (cls === "xmp") children = childFields(output, "xmp", "XMP", id);
        if (cls === "iptc") children = childFields(output, "iptc", "IPTC", id);
        if (cls === "photoshop" && !hasIptcParent) {
          children = childFields(output, "iptc", "IPTC", id);
        }
        if (cls === "icc") children = iccChildren(output, id);
      }
      const childRisk = children.some((child) => child.risk === "high")
        ? "high"
        : children.some((child) => child.risk === "medium")
          ? "medium"
          : null;
      fields.push({
        id,
        group: meta.group,
        name: meta.name,
        label: meta.label,
        value: `${formatBytes(entry.data.length)}; kept or removed as a whole`,
        risk: cls === "icc" || cls === "photoshop" ? meta.risk : (childRisk ?? meta.risk),
        riskReason: meta.reason,
        removal: facts.readOnly
          ? { kind: "display" }
          : { kind: "tiff-tag", tag: entry.tag },
      });
      fields.push(...children);
      continue;
    }

    const ifd = entry.ifd as IfdName;
    const name =
      tagName(ifd, entry.tag) ??
      (entry.ifd === "0th" ? tagName("Exif", entry.tag) : undefined) ??
      EXTRA_NAMES[entry.tag];
    if (name === undefined) {
      fields.push({
        id: exifFieldId(ifd, entry.tag),
        group: "Other metadata",
        name: `UnknownTag${entry.tag}`,
        label: `Unknown ${entry.ifd} tag ${entry.tag} (0x${entry.tag.toString(16).toUpperCase()})`,
        value: formatValue(`UnknownTag${entry.tag}`, decodeEntry(entry, le)),
        risk: "medium",
        riskReason:
          "Unrecognized tag; its contents are unknown, so Share-safe removes it. Keep it and the rebuild preserves it byte-for-byte.",
        removal: facts.readOnly
          ? { kind: "display" }
          : { kind: "exif-tag", ifd, tag: entry.tag },
      });
      continue;
    }
    const rawValue = decodeEntry(entry, le);
    let value: string;
    if (entry.ifd === "GPS" && (entry.tag === 2 || entry.tag === 4)) {
      const refEntry = entries.find(
        (item) => item.ifd === "GPS" && item.tag === (entry.tag === 2 ? 1 : 3),
      );
      const ref = refEntry ? decodeEntry(refEntry, le) : undefined;
      const decimal = gpsToDecimal(rawValue, ref);
      value =
        decimal === null
          ? formatValue(name, rawValue)
          : `${decimal.toFixed(6)}\u00b0 (${formatValue(name, rawValue)} ${String(ref ?? "")})`;
    } else if (name === "UserComment" && typeof rawValue === "string") {
      value = rawValue.replace(/^(ASCII|UNICODE|JIS)\0+/, "");
    } else if (name === "MakerNote") {
      value = formatValue(name, rawValue);
    } else if (name === "Orientation" && typeof rawValue === "number") {
      value = ORIENTATION_NAMES[rawValue] ?? String(rawValue);
    } else if (name === "ResolutionUnit" && typeof rawValue === "number") {
      value = rawValue === 2 ? "Inch" : rawValue === 3 ? "Centimeter" : "None";
    } else {
      value = formatValue(name, rawValue).replace(
        /^(\d{4}):(\d{2}):(\d{2})/,
        "$1-$2-$3",
      );
    }
    const sourceGroup = entry.ifd === "GPS" ? "GPS" : entry.ifd;
    const group = GEO_TAGS.has(entry.tag)
      ? "Location (GPS)"
      : groupFor(name, sourceGroup);
    let { risk, reason } = classifyField(name, group);
    if (GEO_TAGS.has(entry.tag)) {
      risk = "high";
      reason = "GeoTIFF georeferencing ties the image to a place on Earth.";
    } else if (entry.tag === 32781) {
      risk = "high";
      reason = "A unique image identifier that can link copies of this file.";
    } else if (entry.tag === 37395) {
      risk = "high";
      reason = "Image history can record where the file has been processed.";
    } else if (entry.tag === 37724) {
      risk = "medium";
      reason = "Embedded source data from the creating application, removed or kept as a whole.";
    }
    const extraTags =
      entry.ifd === "GPS"
        ? Object.entries(FOLDED_GPS)
            .filter(([, owner]) => owner === entry.tag)
            .map(([refTag]) => Number(refTag))
        : undefined;
    const field: MetaField = {
      id: exifFieldId(ifd, entry.tag),
      group,
      name,
      label: labelFor(name),
      value,
      risk,
      riskReason: reason,
      removal: facts.readOnly
        ? { kind: "display" }
        : {
            kind: "exif-tag",
            ifd,
            tag: entry.tag,
            ...(extraTags && extraTags.length > 0 ? { extraTags } : {}),
          },
    };
    if (!facts.readOnly && editableDefForKey(field.id)) {
      field.editableKey = field.id;
    }
    fields.push(field);
  }

  if (facts.thumbnailLength !== null) {
    fields.push({
      id: "exif:thumbnail",
      group: "Thumbnail",
      name: "Thumbnail",
      label: "Embedded thumbnail",
      value: `JPEG preview, ${formatBytes(facts.thumbnailLength)}`,
      risk: "high",
      riskReason:
        "The embedded preview can show the photo before it was cropped or edited.",
      removal: facts.readOnly ? { kind: "display" } : { kind: "thumbnail" },
    });
  }
  return fields;
}

export function tiffLayoutText(info: TiffInfo): string {
  const count = info.imageExtents.length;
  return info.layout === "strips"
    ? `${count} strip${count === 1 ? "" : "s"}, copied byte for byte on export`
    : `${count} tile${count === 1 ? "" : "s"}, copied byte for byte on export`;
}

/* ------------------------------------------------------------------ */
/* BigTIFF read-only listing                                           */
/* ------------------------------------------------------------------ */

/**
 * List BigTIFF fields without rebuilding: header, image directory,
 * and Exif/GPS sub-directories, bounds-checked. Throws on malformed
 * structure; the caller still labels the file BigTIFF read-only.
 */
export function bigTiffFields(bytes: Uint8Array): MetaField[] {
  const le = bytes[0] === 0x49;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, le);
  const u64 = (at: number) => Number(view.getBigUint64(at, le));
  if (bytes.length < 16 || u16(4) !== 8 || u16(6) !== 0) {
    fail("the BigTIFF header is malformed");
  }
  const sizes: Record<number, number> = { ...TYPE_SIZES, 16: 8, 17: 8, 18: 8 };
  const entries: TiffEntry[] = [];
  const visited = new Set<number>();
  let pages = 0;

  function readIfd(ifd: TiffIfd, offset: number, chain: boolean): void {
    let at = offset;
    while (at !== 0) {
      if (at + 8 > bytes.length) fail(`the BigTIFF ${ifd} directory offset is out of bounds`);
      if (visited.has(at)) fail(`the BigTIFF ${ifd} directory offset loops`);
      visited.add(at);
      const count = u64(at);
      if (count > MAX_ENTRIES) fail(`the BigTIFF ${ifd} directory declares ${count} entries`);
      const directoryLength = 8 + count * 20 + 8;
      if (at + directoryLength > bytes.length) {
        fail(`the BigTIFF ${ifd} directory runs past the end of the file`);
      }
      if (ifd === "0th") pages += 1;
      const pointers: Array<[TiffIfd, number]> = [];
      for (let i = 0; i < count; i += 1) {
        const entryAt = at + 8 + i * 20;
        const tag = u16(entryAt);
        const type = u16(entryAt + 2);
        const n = u64(entryAt + 4);
        const size = sizes[type];
        if (size === undefined) continue; // unlistable, still read-only
        const byteLen = n * size;
        if (!Number.isSafeInteger(byteLen) || byteLen > bytes.length) continue;
        let data: Uint8Array;
        if (byteLen <= 8) {
          data = new Uint8Array(bytes.subarray(entryAt + 12, entryAt + 12 + byteLen));
        } else {
          const valueOffset = u64(entryAt + 12);
          if (valueOffset + byteLen > bytes.length) continue;
          data = new Uint8Array(bytes.subarray(valueOffset, valueOffset + byteLen));
        }
        const isPointer =
          (ifd === "0th" && (tag === 34665 || tag === 34853)) ||
          (ifd === "Exif" && (tag === 40965 || tag === 34853));
        if (isPointer && n === 1) {
          const target = Number(
            type === 16 || type === 18
              ? view.getBigUint64(entryAt + 12, le)
              : BigInt(view.getUint32(entryAt + 12, le)),
          );
          if (target !== 0) {
            pointers.push([
              tag === 34665 ? "Exif" : tag === 40965 ? "Interop" : "GPS",
              target,
            ]);
          }
          continue;
        }
        // Only the first page's fields are listed; later pages are
        // counted in the layout fact, never silently merged.
        if (ifd !== "0th" || pages === 1) {
          entries.push({ ifd, tag, type, count: n, data });
        }
      }
      if (ifd !== "0th" || pages === 1) {
        for (const [name, target] of pointers) readIfd(name, target, false);
      }
      at = chain ? u64(at + 8 + count * 20) : 0;
      if (pages > 1000) fail("the BigTIFF page chain is implausibly long");
    }
  }

  readIfd("0th", u64(8), true);
  const main = entries.filter((entry) => entry.ifd === "0th");
  const thumbLength = firstNumber(main, 514, le);
  return tiffFields(
    entries,
    {
      width: firstNumber(main, 256, le),
      height: firstNumber(main, 257, le),
      compression: firstNumber(main, 259, le),
      layoutText: `BigTIFF, ${pages} page${pages === 1 ? "" : "s"}; read-only here`,
      littleEndian: le,
      thumbnailLength: thumbLength,
      readOnly: true,
    },
    undefined,
  );
}

/* ------------------------------------------------------------------ */
/* Rebuild                                                             */
/* ------------------------------------------------------------------ */

function encodeNumbers(
  values: number[],
  type: number,
  le: boolean,
): Uint8Array {
  const size = type === 3 ? 2 : 4;
  const data = new Uint8Array(values.length * size);
  const view = new DataView(data.buffer);
  values.forEach((value, i) => {
    if (type === 3) view.setUint16(i * 2, value, le);
    else view.setUint32(i * 4, value, le);
  });
  return data;
}

function asciiData(value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value);
  const data = new Uint8Array(bytes.length + 1);
  data.set(bytes);
  return data;
}

function gpsData(
  rationals: Array<[number, number]>,
  le: boolean,
): Uint8Array {
  const data = new Uint8Array(rationals.length * 8);
  const view = new DataView(data.buffer);
  rationals.forEach(([num, den], i) => {
    view.setUint32(i * 8, num, le);
    view.setUint32(i * 8 + 4, den, le);
  });
  return data;
}

export interface TiffEdit {
  ifd: TiffIfd;
  tag: number;
  /** ASCII value, or GPS rationals plus hemisphere ref. */
  text?: string;
  rationals?: Array<[number, number]>;
  ref?: string;
}

/**
 * Rebuild with the kept fields only. `removeIds` are field ids the
 * caller decided to remove (the shared kept predicate in
 * metadata.ts); edits replace or add whitelisted entries. With no
 * removals and no edits the original bytes return unchanged, so
 * Edit only is exact. Otherwise unreferenced bytes are dropped.
 */
export function rebuildTiff(
  bytes: Uint8Array,
  removeIds: ReadonlySet<string>,
  edits: TiffEdit[],
): Uint8Array {
  const info = parseTiff(bytes);
  if (removeIds.size === 0 && edits.length === 0) return bytes;
  const le = info.littleEndian;

  const kept = info.entries.filter((entry) => {
    const cls = entry.ifd === "0th" ? tiffTagClass(entry.tag) : "descriptive";
    if (cls === "structural") return true;
    if (cls === "thumbnail") return !removeIds.has("exif:thumbnail");
    if (cls !== "descriptive") return !removeIds.has(`tiff:tag:${entry.tag}`);
    return !removeIds.has(exifFieldId(entry.ifd as IfdName, entry.tag));
  });
  // Folded GPS refs travel with their coordinate field.
  const withoutFolded = kept.filter((entry) => {
    if (entry.ifd !== "GPS") return true;
    const owner = FOLDED_GPS[entry.tag];
    return owner === undefined || !removeIds.has(exifFieldId("GPS", owner));
  });

  const byIfd = new Map<TiffIfd, TiffEntry[]>();
  for (const entry of withoutFolded) {
    const list = byIfd.get(entry.ifd) ?? [];
    list.push({ ...entry, data: new Uint8Array(entry.data) });
    byIfd.set(entry.ifd, list);
  }
  const setEntry = (entry: TiffEntry) => {
    const list = (byIfd.get(entry.ifd) ?? []).filter((e) => e.tag !== entry.tag);
    list.push(entry);
    byIfd.set(entry.ifd, list);
  };
  for (const edit of edits) {
    if (edit.rationals && edit.ref) {
      setEntry({
        ifd: "GPS",
        tag: edit.tag,
        type: 5,
        count: edit.rationals.length,
        data: gpsData(edit.rationals, le),
      });
      const refData = asciiData(edit.ref);
      setEntry({
        ifd: "GPS",
        tag: edit.tag === 2 ? 1 : 3,
        type: 2,
        count: refData.length,
        data: refData,
      });
    } else if (edit.text !== undefined) {
      const data = asciiData(edit.text);
      setEntry({ ifd: edit.ifd, tag: edit.tag, type: 2, count: data.length, data });
    }
  }

  const keepThumbnail = info.thumbnail !== null && !removeIds.has("exif:thumbnail");
  // Offset arrays are re-emitted as LONG before layout, so their
  // external size is known when directory offsets are computed
  // (a SHORT array that outgrows 64 KB would otherwise shift them).
  const offsetTagEarly = info.layout === "strips" ? 273 : 324;
  for (const entry of byIfd.get("0th") ?? []) {
    if (entry.tag === offsetTagEarly) {
      entry.type = 4;
      entry.count = info.imageExtents.length;
      entry.data = new Uint8Array(info.imageExtents.length * 4);
    }
  }
  const ifdOrder: TiffIfd[] = ["0th", "Exif", "GPS", "Interop"];
  const present = ifdOrder.filter(
    (name) => name === "0th" || (byIfd.get(name)?.length ?? 0) > 0,
  );
  // Interop needs an Exif directory to hang its pointer in.
  if (present.includes("Interop") && !present.includes("Exif")) {
    present.splice(1, 0, "Exif");
  }

  // Layout: header, directories with their external values, image
  // extents, thumbnail. Every offset even-aligned.
  const align = (value: number) => value + (value % 2);
  const directorySize = (name: TiffIfd) => {
    let count = byIfd.get(name)?.length ?? 0;
    if (name === "0th") {
      if (present.includes("Exif")) count += 1;
      if (present.includes("GPS")) count += 1;
    }
    if (name === "Exif" && present.includes("Interop")) count += 1;
    return 2 + count * 12 + 4;
  };
  const offsets = new Map<TiffIfd, number>();
  let cursor = 8;
  for (const name of present) {
    offsets.set(name, cursor);
    cursor += directorySize(name);
    for (const entry of byIfd.get(name) ?? []) {
      if (entry.data.length > 4) cursor = align(cursor + entry.data.length);
    }
  }
  const imageOffsets: number[] = [];
  for (const extent of info.imageExtents) {
    cursor = align(cursor);
    imageOffsets.push(cursor);
    cursor += extent.length;
  }
  let thumbnailOffset = 0;
  if (keepThumbnail && info.thumbnail) {
    cursor = align(cursor);
    thumbnailOffset = cursor;
    cursor += info.thumbnail.length;
  }
  if (cursor > 0xffffffff) fail("the rebuilt file would exceed classic TIFF offsets");

  const out = new Uint8Array(cursor);
  const view = new DataView(out.buffer);
  out.set(le ? [0x49, 0x49] : [0x4d, 0x4d], 0);
  view.setUint16(2, 42, le);
  view.setUint32(4, offsets.get("0th") ?? 8, le);

  const offsetTag = info.layout === "strips" ? 273 : 324;
  for (const name of present) {
    const base = offsets.get(name) as number;
    const entries = [...(byIfd.get(name) ?? [])];
    // Regenerate the offset-valued structural entries.
    for (const entry of entries) {
      if (name === "0th" && entry.tag === offsetTag) {
        entry.type = 4;
        entry.count = imageOffsets.length;
        entry.data = encodeNumbers(imageOffsets, 4, le);
      }
      if (name === "0th" && entry.tag === 513 && keepThumbnail) {
        entry.type = 4;
        entry.count = 1;
        entry.data = encodeNumbers([thumbnailOffset], 4, le);
      }
    }
    const pointer = (tag: number, target: TiffIfd): TiffEntry => ({
      ifd: name,
      tag,
      type: 4,
      count: 1,
      data: encodeNumbers([offsets.get(target) ?? 0], 4, le),
    });
    if (name === "0th") {
      if (present.includes("Exif")) entries.push(pointer(34665, "Exif"));
      if (present.includes("GPS")) entries.push(pointer(34853, "GPS"));
    }
    if (name === "Exif" && present.includes("Interop")) {
      entries.push(pointer(40965, "Interop"));
    }
    entries.sort((a, b) => a.tag - b.tag);
    view.setUint16(base, entries.length, le);
    let valueCursor = base + 2 + entries.length * 12 + 4;
    entries.forEach((entry, i) => {
      const at = base + 2 + i * 12;
      view.setUint16(at, entry.tag, le);
      view.setUint16(at + 2, entry.type, le);
      view.setUint32(at + 4, entry.count, le);
      if (entry.data.length <= 4) {
        out.set(entry.data, at + 8);
      } else {
        view.setUint32(at + 8, valueCursor, le);
        out.set(entry.data, valueCursor);
        valueCursor = align(valueCursor + entry.data.length);
      }
    });
    view.setUint32(base + 2 + entries.length * 12, 0, le);
  }
  info.imageExtents.forEach((extent, i) => {
    out.set(
      bytes.subarray(extent.start, extent.start + extent.length),
      imageOffsets[i],
    );
  });
  if (keepThumbnail && info.thumbnail) {
    out.set(
      bytes.subarray(
        info.thumbnail.start,
        info.thumbnail.start + info.thumbnail.length,
      ),
      thumbnailOffset,
    );
  }
  return out;
}

export const TIFF_MAKERNOTE_WARNING =
  "This TIFF carries a MakerNote. Keeping it while other fields change can invalidate its internal offsets; Share-safe removes it.";

const STRUCTURAL_NAMES = new Set([
  "ImageWidth", "ImageLength", "BitsPerSample", "Compression",
  "PhotometricInterpretation", "StripOffsets", "StripByteCounts",
  "RowsPerStrip", "SamplesPerPixel", "PlanarConfiguration",
  "TileWidth", "TileLength", "TileOffsets", "TileByteCounts",
  "ColorMap", "Predictor", "FillOrder", "Threshholding",
  "CellWidth", "CellLength", "GrayResponseUnit", "GrayResponseCurve",
  "T4Options", "T6Options", "TransferFunction", "WhitePoint",
  "PrimaryChromaticities", "HalftoneHints", "InkSet", "InkNames",
  "NumberOfInks", "DotRange", "ExtraSamples", "SampleFormat",
  "SMinSampleValue", "SMaxSampleValue", "TransferRange", "ClipPath",
  "JPEGTables", "YCbCrCoefficients", "YCbCrSubSampling",
  "YCbCrPositioning", "ReferenceBlackWhite", "NewSubfileType",
  "SubfileType", "SubIFDs", "ApplicationNotes", "IPTC-NAA",
  "PhotoshopSettings", "ICC_Profile", "XMLPacket",
  "Exif IFD Pointer", "GPS Info IFD Pointer",
  "Interoperability IFD Pointer",
]);

/**
 * Downgraded classic TIFF display: reader rows minus structural
 * tags and parent-blob duplicates, so the view lists metadata,
 * not the image layout, and page-two rows do not double-count.
 */
export function filterTiffDisplayFields(fields: MetaField[]): MetaField[] {
  return fields.filter(
    (field) =>
      !STRUCTURAL_NAMES.has(field.name) &&
      !field.id.startsWith("tiff:Thumbnail:"),
  );
}


export interface TiffReadOutcome {
  fields: MetaField[];
  support: FormatSupport;
  supportReason: string | null;
}

/**
 * Read path orchestration, kept in the lazy module so the initial
 * bundle carries only the dynamic import. BigTIFF is labeled and
 * listed read-only; classic files that refuse the whitelist
 * downgrade with the reason and show reader fields filtered to
 * metadata rows.
 */
export function readTiff(
  bytes: Uint8Array,
  output: ReaderOutput,
  warnings: string[],
  displayFallback: MetaField[],
): TiffReadOutcome {
  if (isBigTiff(bytes)) {
    const reason =
      "This is a BigTIFF file (magic 43). BigTIFF is read-only here; only classic single-page TIFF is rebuilt.";
    warnings.push(reason);
    let fields: MetaField[] = [];
    try {
      fields = bigTiffFields(bytes);
    } catch {
      warnings.push("Its tag directories could not be listed safely.");
    }
    return { fields, support: "read-only", supportReason: reason };
  }
  try {
    const info = parseTiff(bytes);
    const fields = tiffFields(
      info.entries,
      {
        width: info.width,
        height: info.height,
        compression: info.compression,
        layoutText: tiffLayoutText(info),
        littleEndian: info.littleEndian,
        thumbnailLength: info.thumbnail?.length ?? null,
        readOnly: false,
      },
      output,
    );
    if (fields.some((field) => field.name === "MakerNote")) {
      warnings.push(TIFF_MAKERNOTE_WARNING);
    }
    const unknownCount = fields.filter((field) =>
      field.name.startsWith("UnknownTag"),
    ).length;
    if (unknownCount > 0) {
      warnings.push(
        `${unknownCount} EXIF tag(s) are not recognized. They are listed as medium-risk fields; Share-safe removes them, and keeping one preserves it byte-for-byte.`,
      );
    }
    return { fields, support: "full", supportReason: null };
  } catch (error) {
    const reason =
      error instanceof Error
        ? error.message
        : "The TIFF structure could not be parsed.";
    warnings.push(`${reason} This file is read-only here.`);
    return {
      fields: filterTiffDisplayFields(displayFallback),
      support: "read-only",
      supportReason: reason,
    };
  }
}

export interface TiffExportOutcome {
  bytes: Uint8Array;
  removedIds: string[];
  keptIds: string[];
  editedKeys: string[];
  exifRewritten: boolean;
}

/**
 * Export orchestration in the lazy module: counts from the shared
 * kept predicate (diff, batch, and verification parity), edits
 * mapped to rebuild entries, removal ids handed to the rebuild.
 */
export function exportTiff(
  bytes: Uint8Array,
  fields: MetaField[],
  keep: ReadonlySet<string>,
  exifEdits: Array<[string, string]>,
  support: FormatSupport,
  supportReason: string | null,
): TiffExportOutcome {
  if (support === "read-only") {
    throw new Error(supportReason ?? "TIFF export is not supported (read-only).");
  }
  const isKept = keptPredicate(fields, keep, "full");
  const meta = metadataFields(fields);
  const keptIds = meta.filter(isKept).map((field) => field.id);
  const removedIds = meta.filter((field) => !isKept(field)).map((field) => field.id);
  const tiffEdits: TiffEdit[] = [];
  for (const [key, value] of exifEdits) {
    const def = editableDefForKey(key);
    if (!def) continue;
    const existing = fields.find((field) => field.id === key);
    if (existing && !keep.has(key)) continue;
    if (def.kind === "latitude" || def.kind === "longitude") {
      const { rationals, ref } = decimalToGps(Number(value.trim()), def.kind);
      tiffEdits.push({ ifd: "GPS", tag: def.tag, rationals, ref });
    } else {
      tiffEdits.push({ ifd: def.ifd as TiffIfd, tag: def.tag, text: value.trim() });
    }
  }
  const out = rebuildTiff(bytes, new Set(removedIds), tiffEdits);
  return {
    bytes: out,
    removedIds,
    keptIds,
    editedKeys: exifEdits.map(([key]) => key),
    exifRewritten: out !== bytes,
  };
}
