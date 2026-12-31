/**
 * ISOBMFF item inventory and in-place metadata neutralization for
 * AVIF strip export (v0.6.8) and HEIC/HEIF strip export
 * (v0.6.10). Lazy-loaded from metadata.ts only when an AVIF or
 * HEIC file is read, so the initial bundle does not carry it.
 *
 * Shape A from the 2026-12-31 trial, extended the same day to a
 * public iPhone-shaped HEIC sample (grid tiles, thumbnail, Exif
 * TIFF offset 6, dinf, irot, ICC) plus Android and auxiliary
 * shapes: zero the extents of Exif, mime, uri, iptc, and
 * thumbnail items in place. File size, box layout, and every
 * iloc offset stay identical; image item extents are never
 * touched. Anything the parser cannot prove safe (sequences,
 * fragmented files, unknown items, boxes, or properties,
 * extents outside mdat/idat, overlaps) throws, and the caller
 * downgrades that file to read-only with the reason. Real-device
 * Apple and Windows tolerance of zeroed items is unverified;
 * the UI copy says so.
 */
import { formatBytes } from "./bytes";
import {
  classifyField,
  groupFor,
  labelFor,
  type MetaField,
} from "./fields";

type ReaderOutput = Record<string, Record<string, string>> | undefined;



export type IsobmffKind = "avif" | "heic";

export interface IsobmffExtent {
  start: number;
  length: number;
}

export interface IsobmffItem {
  id: number;
  type: string;
  name: string;
  contentType: string | null;
  hidden: boolean;
  constructionMethod: number;
  extents: IsobmffExtent[];
  /** Byte offset inside an Exif item where its TIFF block starts. */
  exifTiffOffset: number | null;
}

export interface IsobmffAuxiliary {
  itemId: number;
  label: string;
}

export interface IsobmffInfo {
  brands: string[];
  primaryId: number;
  items: IsobmffItem[];
  /** Item ids whose extents the strip export zeroes. */
  targetItemIds: number[];
  thumbnailItemIds: number[];
  auxiliaries: IsobmffAuxiliary[];
  /** Top-level uuid/udta payloads zeroed by the strip export. */
  metadataBoxes: Array<{ type: string; start: number; length: number }>;
  width: number | null;
  height: number | null;
  hasIccProfile: boolean;
}

/** Back-compat aliases for the AVIF-era names. */
export type AvifExtent = IsobmffExtent;
export type AvifItem = IsobmffItem;
export type AvifAuxiliary = IsobmffAuxiliary;
export type AvifInfo = IsobmffInfo;

interface Box {
  type: string;
  start: number;
  size: number;
  header: number;
  children: Box[];
}

const CONTAINER_TYPES = new Set([
  "meta", "iprp", "ipco", "iinf", "iref",
]);
const FULLBOX_TYPES = new Set([
  "meta", "hdlr", "pitm", "iinf", "infe", "iloc", "iref", "ipma",
  "ispe", "auxC",
]);
const KNOWN_TOP_BOXES = new Set([
  "ftyp", "meta", "mdat", "free", "skip", "uuid", "udta",
]);
const KNOWN_META_BOXES = new Set([
  "hdlr", "pitm", "iinf", "iloc", "iref", "iprp", "idat", "dinf",
]);
const KNOWN_ITEM_TYPES = new Set([
  "av01", "hvc1", "unci", "grid", "Exif", "mime", "uri ", "iptc", "tmap",
]);
const KNOWN_PROPERTIES = new Set([
  "ispe", "pixi", "av1C", "colr", "clap", "pasp", "irot", "imir",
  "a1lx", "auxC", "lsel", "a1op", "tmap", "amve", "ccst", "clli",
  "mdcv", "cclv", "hvcC", "uncC", "cmpd", "cmpC",
]);

function fail(kind: IsobmffKind, reason: string): never {
  throw new Error(
    `${kind === "heic" ? "HEIC" : "AVIF"} strip refused: ${reason}`,
  );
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
    ((bytes[offset] ?? 0) * 0x1000000) +
    ((bytes[offset + 1] ?? 0) << 16) +
    ((bytes[offset + 2] ?? 0) << 8) +
    (bytes[offset + 3] ?? 0)
  );
}

function readSized(
  kind: IsobmffKind,
  bytes: Uint8Array,
  offset: number,
  size: number,
): { value: number; next: number } {
  if (size === 0) return { value: 0, next: offset };
  if (![1, 2, 4, 8].includes(size)) fail(kind, `iloc field size ${size} is unsupported.`);
  if (offset + size > bytes.length) fail(kind, "iloc entry runs past the end of the file.");
  let value = 0;
  for (let i = 0; i < size; i += 1) {
    value = value * 256 + (bytes[offset + i] ?? 0);
    if (!Number.isSafeInteger(value)) fail(kind, "iloc value is too large to trust.");
  }
  return { value, next: offset + size };
}

function parseBoxes(
  kind: IsobmffKind,
  bytes: Uint8Array,
  start: number,
  end: number,
  depth: number,
): Box[] {
  if (depth > 8) fail(kind, "box nesting is too deep.");
  const boxes: Box[] = [];
  let pos = start;
  while (pos < end) {
    if (end - pos < 8) fail(kind, `trailing ${end - pos} bytes where a box was expected.`);
    const size32 = u32(bytes, pos);
    const type = ascii(bytes, pos + 4, 4);
    let header = 8;
    let size: number;
    if (size32 === 1) {
      if (pos + 16 > end) fail(kind, `box ${type} has a truncated largesize.`);
      const high = u32(bytes, pos + 8);
      const low = u32(bytes, pos + 12);
      if (high > 0x1fffff) fail(kind, `box ${type} is too large to trust.`);
      size = high * 0x100000000 + low;
      header = 16;
    } else if (size32 === 0) {
      size = end - pos;
    } else {
      size = size32;
    }
    if (type === "uuid") header += 16;
    if (size < header || pos + size > end) {
      fail(kind, `box ${type} size ${size} is out of bounds.`);
    }
    const box: Box = { type, start: pos, size, header, children: [] };
    if (CONTAINER_TYPES.has(type)) {
      let inner = pos + header + (FULLBOX_TYPES.has(type) ? 4 : 0);
      if (type === "iinf") {
        const version = bytes[pos + header] ?? 0;
        inner += version === 0 ? 2 : 4;
      }
      if (inner > pos + size) fail(kind, `box ${type} is too small for its header.`);
      box.children = parseBoxes(kind, bytes, inner, pos + size, depth + 1);
    }
    boxes.push(box);
    pos += size;
  }
  return boxes;
}

function findBox(boxes: Box[], type: string): Box | undefined {
  return boxes.find((box) => box.type === type);
}

function cstring(kind: IsobmffKind, bytes: Uint8Array, start: number, end: number): { text: string; next: number } {
  let pos = start;
  while (pos < end && bytes[pos] !== 0) pos += 1;
  if (pos >= end) fail(kind, "a null-terminated item string is not terminated.");
  return {
    text: new TextDecoder("utf-8", { fatal: false }).decode(
      bytes.subarray(start, pos),
    ),
    next: pos + 1,
  };
}

const HEIC_STILL_BRANDS = new Set([
  "heic", "heix", "heim", "mif1", "mif2",
]);
const HEIC_SEQUENCE_BRANDS = new Set([
  "msf1", "hevc", "heis", "hevm", "hevs",
]);

/**
 * Parse and validate an AVIF or HEIC/HEIF still image. Throws
 * with a stated reason for sequences, fragmented files, and any
 * structure the in-place zeroing cannot prove safe.
 */
export function parseIsobmff(
  bytes: Uint8Array,
  kind: IsobmffKind,
): IsobmffInfo {
  const top = parseBoxes(kind, bytes, 0, bytes.length, 0);
  const ftyp = top[0];
  if (!ftyp || ftyp.type !== "ftyp") fail(kind, "the first box is not ftyp.");
  const brands: string[] = [];
  for (
    let pos = ftyp.start + ftyp.header;
    pos + 4 <= ftyp.start + ftyp.size;
    pos += 4
  ) {
    brands.push(ascii(bytes, pos, 4));
  }
  if (kind === "avif") {
    if (brands.includes("avis") || brands.includes("msf1")) {
      fail(kind, "this is an AVIF sequence, not a still image.");
    }
    if (brands[0] !== "avif") {
      fail(kind, `major brand ${brands[0] ?? "none"} is not avif.`);
    }
  } else {
    // Sequence when the major brand is a sequence brand or msf1
    // appears anywhere (a sequence file can carry mif1 major).
    // A hevc compatible brand alone does not make a still file
    // with a still major brand a sequence; moov presence below
    // is the other sequence witness.
    if (
      HEIC_SEQUENCE_BRANDS.has(brands[0] ?? "") ||
      brands.includes("msf1")
    ) {
      fail(kind, "this is a HEIF sequence, not a still image.");
    }
    if (!HEIC_STILL_BRANDS.has(brands[0] ?? "")) {
      fail(
        kind,
        `major brand ${brands[0] ?? "none"} is not a HEIC/HEIF still brand.`,
      );
    }
  }
  for (const box of top) {
    if (box.type === "moov" || box.type === "moof" || box.type === "mfra") {
      fail(
        kind,
        box.type === "moov"
          ? "this file carries a movie box (sequence or animation track)."
          : "this file is fragmented.",
      );
    }
    if (!KNOWN_TOP_BOXES.has(box.type)) {
      fail(kind, `top-level box ${box.type} is not understood.`);
    }
  }
  const meta = findBox(top, "meta");
  if (!meta) fail(kind, "there is no meta box.");
  for (const child of meta.children) {
    if (!KNOWN_META_BOXES.has(child.type)) {
      fail(kind, `meta box ${child.type} is not understood.`);
    }
  }
  const mdatRanges = top
    .filter((box) => box.type === "mdat")
    .map((box) => ({
      start: box.start + box.header,
      end: box.start + box.size,
    }));
  if (mdatRanges.length === 0) fail(kind, "there is no mdat box.");
  const idat = findBox(meta.children, "idat");
  const idatRange = idat
    ? { start: idat.start + idat.header, end: idat.start + idat.size }
    : null;

  const pitm = findBox(meta.children, "pitm");
  if (!pitm) fail(kind, "there is no primary item declaration.");
  const pitmVersion = bytes[pitm.start + pitm.header] ?? 0;
  const primaryId =
    pitmVersion === 0
      ? u16(bytes, pitm.start + pitm.header + 4)
      : u32(bytes, pitm.start + pitm.header + 4);

  const iinf = findBox(meta.children, "iinf");
  if (!iinf) fail(kind, "there is no item information box.");
  const iinfVersion = bytes[iinf.start + iinf.header] ?? 0;
  const declaredCount =
    iinfVersion === 0
      ? u16(bytes, iinf.start + iinf.header + 4)
      : u32(bytes, iinf.start + iinf.header + 4);
  const infeBoxes = iinf.children.filter((box) => box.type === "infe");
  if (infeBoxes.length !== declaredCount) {
    fail(kind, "the item count does not match the item entries.");
  }

  const items = new Map<number, IsobmffItem>();
  for (const infe of infeBoxes) {
    const payload = infe.start + infe.header;
    const version = bytes[payload] ?? 0;
    const flags =
      ((bytes[payload + 1] ?? 0) << 16) |
      ((bytes[payload + 2] ?? 0) << 8) |
      (bytes[payload + 3] ?? 0);
    if (version < 2 || version > 3) {
      fail(kind, `item entry version ${version} is not understood.`);
    }
    let pos = payload + 4;
    const id = version === 3 ? u32(bytes, pos) : u16(bytes, pos);
    pos += version === 3 ? 4 : 2;
    const protection = u16(bytes, pos);
    pos += 2;
    if (protection !== 0) fail(kind, `item ${id} is protected.`);
    const type = ascii(bytes, pos, 4);
    pos += 4;
    if (!KNOWN_ITEM_TYPES.has(type)) {
      fail(kind, `item ${id} has unknown type ${type}.`);
    }
    if (items.has(id)) fail(kind, `item id ${id} is declared twice.`);
    const name = cstring(kind, bytes, pos, infe.start + infe.size);
    pos = name.next;
    let contentType: string | null = null;
    if (type === "mime" || type === "uri ") {
      const parsed = cstring(kind, bytes, pos, infe.start + infe.size);
      contentType = parsed.text;
      pos = parsed.next;
    }
    items.set(id, {
      id,
      type,
      name: name.text,
      contentType,
      hidden: (flags & 1) !== 0,
      constructionMethod: 0,
      extents: [],
      exifTiffOffset: null,
    });
  }
  if (!items.has(primaryId)) fail(kind, "the primary item is not declared.");

  const iloc = findBox(meta.children, "iloc");
  if (!iloc) fail(kind, "there is no item location box.");
  const ilocPayload = iloc.start + iloc.header;
  const ilocVersion = bytes[ilocPayload] ?? 0;
  if (ilocVersion > 2) fail(kind, `iloc version ${ilocVersion} is not understood.`);
  const byte0 = bytes[ilocPayload + 4] ?? 0;
  const byte1 = bytes[ilocPayload + 5] ?? 0;
  const offsetSize = byte0 >> 4;
  const lengthSize = byte0 & 15;
  const baseOffsetSize = byte1 >> 4;
  const indexSize = ilocVersion === 0 ? 0 : byte1 & 15;
  if (offsetSize === 0 || lengthSize === 0) {
    fail(kind, "iloc uses zero-size offset or length fields.");
  }
  let pos = ilocPayload + 6;
  const ilocCount = ilocVersion === 2 ? u32(bytes, pos) : u16(bytes, pos);
  pos += ilocVersion === 2 ? 4 : 2;
  const located = new Set<number>();
  for (let entry = 0; entry < ilocCount; entry += 1) {
    const id = ilocVersion === 2 ? u32(bytes, pos) : u16(bytes, pos);
    pos += ilocVersion === 2 ? 4 : 2;
    const item = items.get(id);
    if (!item) fail(kind, `iloc locates undeclared item ${id}.`);
    if (located.has(id)) fail(kind, `item ${id} is located twice.`);
    located.add(id);
    let method = 0;
    if (ilocVersion >= 1) {
      method = u16(bytes, pos) & 15;
      pos += 2;
    }
    const dataReference = u16(bytes, pos);
    pos += 2;
    if (dataReference !== 0) {
      fail(kind, `item ${id} references external data.`);
    }
    if (method !== 0 && method !== 1) {
      fail(kind, `item ${id} uses construction method ${method}.`);
    }
    const base = readSized(kind, bytes, pos, baseOffsetSize);
    pos = base.next;
    const extentCount = u16(bytes, pos);
    pos += 2;
    if (extentCount === 0) fail(kind, `item ${id} has no extents.`);
    item.constructionMethod = method;
    for (let extent = 0; extent < extentCount; extent += 1) {
      if (indexSize > 0) {
        pos = readSized(kind, bytes, pos, indexSize).next;
      }
      const offset = readSized(kind, bytes, pos, offsetSize);
      pos = offset.next;
      const length = readSized(kind, bytes, pos, lengthSize);
      pos = length.next;
      if (length.value === 0) fail(kind, `item ${id} has a zero-length extent.`);
      let start: number;
      if (method === 1) {
        if (!idatRange) fail(kind, `item ${id} uses idat but there is no idat box.`);
        start = idatRange.start + base.value + offset.value;
        if (start < idatRange.start || start + length.value > idatRange.end) {
          fail(kind, `item ${id} extent falls outside idat.`);
        }
      } else {
        start = base.value + offset.value;
        const insideMdat = mdatRanges.some(
          (range) => start >= range.start && start + length.value <= range.end,
        );
        if (!insideMdat) fail(kind, `item ${id} extent falls outside mdat.`);
      }
      item.extents.push({ start, length: length.value });
    }
  }
  if (pos > iloc.start + iloc.size) fail(kind, "iloc entries overrun the iloc box.");
  for (const item of items.values()) {
    if (!located.has(item.id)) fail(kind, `item ${item.id} has no location entry.`);
  }

  const refs: Array<{ type: string; from: number; to: number[] }> = [];
  const iref = findBox(meta.children, "iref");
  if (iref) {
    const version = bytes[iref.start + iref.header] ?? 0;
    if (version > 1) fail(kind, `iref version ${version} is not understood.`);
    for (const ref of iref.children) {
      const payload = ref.start + ref.header;
      let cursor = payload;
      const from = version === 0 ? u16(bytes, cursor) : u32(bytes, cursor);
      cursor += version === 0 ? 2 : 4;
      const count = u16(bytes, cursor);
      cursor += 2;
      const to: number[] = [];
      for (let i = 0; i < count; i += 1) {
        to.push(version === 0 ? u16(bytes, cursor) : u32(bytes, cursor));
        cursor += version === 0 ? 2 : 4;
      }
      if (cursor > ref.start + ref.size) {
        fail(kind, `reference ${ref.type} overruns its box.`);
      }
      if (!items.has(from) || to.some((id) => !items.has(id))) {
        fail(kind, `reference ${ref.type} names an undeclared item.`);
      }
      refs.push({ type: ref.type, from, to });
    }
  }

  // Properties and their item associations (dimensions, aux type,
  // ICC presence). Unknown properties refuse: they might carry
  // metadata this strip cannot account for.
  const properties: Box[] = [];
  const associations = new Map<number, number[]>();
  const iprp = findBox(meta.children, "iprp");
  if (iprp) {
    const ipco = findBox(iprp.children, "ipco");
    if (ipco) properties.push(...ipco.children);
    for (const property of properties) {
      if (!KNOWN_PROPERTIES.has(property.type)) {
        fail(kind, `item property ${property.type} is not understood.`);
      }
    }
    for (const ipma of iprp.children.filter((box) => box.type === "ipma")) {
      const payload = ipma.start + ipma.header;
      const version = bytes[payload] ?? 0;
      const flags =
        ((bytes[payload + 1] ?? 0) << 16) |
        ((bytes[payload + 2] ?? 0) << 8) |
        (bytes[payload + 3] ?? 0);
      let cursor = payload + 4;
      const entryCount = u32(bytes, cursor);
      cursor += 4;
      for (let entry = 0; entry < entryCount; entry += 1) {
        const id = version < 1 ? u16(bytes, cursor) : u32(bytes, cursor);
        cursor += version < 1 ? 2 : 4;
        if (!items.has(id)) fail(kind, "a property association names an undeclared item.");
        const count = bytes[cursor] ?? 0;
        cursor += 1;
        const list = associations.get(id) ?? [];
        for (let i = 0; i < count; i += 1) {
          let index: number;
          if ((flags & 1) !== 0) {
            index = u16(bytes, cursor) & 0x7fff;
            cursor += 2;
          } else {
            index = (bytes[cursor] ?? 0) & 0x7f;
            cursor += 1;
          }
          if (index > properties.length) {
            fail(kind, "a property association index is out of range.");
          }
          if (index > 0) list.push(index);
        }
        associations.set(id, list);
      }
      if (cursor > ipma.start + ipma.size) {
        fail(kind, "property associations overrun their box.");
      }
    }
  }

  let width: number | null = null;
  let height: number | null = null;
  let hasIccProfile = false;
  const auxLabels = new Map<number, string>();
  for (const [itemId, indices] of associations) {
    for (const index of indices) {
      const property = properties[index - 1];
      if (!property) continue;
      const payload = property.start + property.header;
      if (property.type === "ispe" && itemId === primaryId) {
        width = u32(bytes, payload + 4);
        height = u32(bytes, payload + 8);
      }
      if (property.type === "colr") {
        const colourType = ascii(bytes, payload, 4);
        if (colourType === "rICC" || colourType === "prof") {
          hasIccProfile = true;
        }
      }
      if (property.type === "auxC") {
        const urn = cstring(
          kind,
          bytes,
          payload + 4,
          property.start + property.size,
        ).text.toLowerCase();
        auxLabels.set(
          itemId,
          urn.includes("depth")
            ? "depth map"
            : urn.includes("gain")
              ? "gain map"
              : urn.includes("alpha")
                ? "alpha plane"
                : "auxiliary image",
        );
      }
    }
  }

  const thumbnailItemIds = refs
    .filter((ref) => ref.type === "thmb")
    .map((ref) => ref.from);
  for (const ref of refs) {
    if (ref.type === "auxl" && !auxLabels.has(ref.from)) {
      auxLabels.set(ref.from, "auxiliary image");
    }
  }
  // A tmap item is a gain map even without an aux reference:
  // kept, disclosed, never counted as removed.
  for (const item of items.values()) {
    if (item.type === "tmap" && !auxLabels.has(item.id)) {
      auxLabels.set(item.id, "gain map");
    }
  }
  const primary = items.get(primaryId);
  const primaryTypes =
    kind === "avif" ? ["av01", "grid"] : ["hvc1", "unci", "grid"];
  if (!primary || !primaryTypes.includes(primary.type)) {
    fail(
      kind,
      kind === "avif"
        ? "the primary item is not an AV1 image or grid."
        : "the primary item is not an HEVC, uncompressed, or grid image.",
    );
  }
  if (thumbnailItemIds.includes(primaryId) || auxLabels.has(primaryId)) {
    fail(kind, "the primary item is also a thumbnail or auxiliary image.");
  }

  const targetItemIds: number[] = [];
  for (const item of items.values()) {
    if (
      item.type === "Exif" ||
      item.type === "mime" ||
      item.type === "uri " ||
      item.type === "iptc" ||
      thumbnailItemIds.includes(item.id)
    ) {
      targetItemIds.push(item.id);
    }
  }

  // Exif payload: 4-byte offset to the TIFF block, honored rather
  // than assumed zero. A malformed prefix refuses cleanly.
  for (const item of items.values()) {
    if (item.type !== "Exif") continue;
    const payload = itemPayload(bytes, item);
    // An already-stripped Exif item is all zero and valid.
    if (payload.every((byte) => byte === 0)) continue;
    if (payload.length < 12) fail(kind, "an Exif item is too small to hold TIFF data.");
    const offset = u32(payload, 0);
    const tiffStart = 4 + offset;
    if (tiffStart + 8 > payload.length) {
      fail(kind, "an Exif item TIFF offset points outside the item.");
    }
    const order = ascii(payload, tiffStart, 2);
    const magic =
      order === "II"
        ? (payload[tiffStart + 2] ?? 0) | ((payload[tiffStart + 3] ?? 0) << 8)
        : order === "MM"
          ? ((payload[tiffStart + 2] ?? 0) << 8) | (payload[tiffStart + 3] ?? 0)
          : 0;
    if ((order !== "II" && order !== "MM") || magic !== 42) {
      fail(kind, "an Exif item does not hold a TIFF block at its stated offset.");
    }
    item.exifTiffOffset = offset;
  }

  // No target extent may overlap image data, and no two items may
  // share bytes: zeroing must be provably confined.
  const ranges: Array<{ id: number; start: number; end: number }> = [];
  for (const item of items.values()) {
    for (const extent of item.extents) {
      ranges.push({
        id: item.id,
        start: extent.start,
        end: extent.start + extent.length,
      });
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  for (let i = 1; i < ranges.length; i += 1) {
    const previous = ranges[i - 1];
    const current = ranges[i];
    if (previous && current && current.start < previous.end) {
      fail(kind, `items ${previous.id} and ${current.id} share extent bytes.`);
    }
  }

  const metadataBoxes = top
    .filter((box) => box.type === "uuid" || box.type === "udta")
    .map((box) => ({
      type: box.type,
      start: box.start + box.header,
      length: box.size - box.header,
    }));

  return {
    brands,
    primaryId,
    items: [...items.values()].sort((a, b) => a.id - b.id),
    targetItemIds,
    thumbnailItemIds,
    auxiliaries: [...auxLabels.entries()]
      .map(([itemId, label]) => ({ itemId, label }))
      .sort((a, b) => a.itemId - b.itemId),
    metadataBoxes,
    width,
    height,
    hasIccProfile,
  };
}

function itemPayload(bytes: Uint8Array, item: IsobmffItem): Uint8Array {
  const total = item.extents.reduce((sum, extent) => sum + extent.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const extent of item.extents) {
    out.set(bytes.subarray(extent.start, extent.start + extent.length), pos);
    pos += extent.length;
  }
  return out;
}

/** True when an item still carries nonzero bytes. */
export function isobmffItemHasData(
  bytes: Uint8Array,
  item: IsobmffItem,
): boolean {
  return item.extents.some((extent) =>
    bytes
      .subarray(extent.start, extent.start + extent.length)
      .some((byte) => byte !== 0),
  );
}
export const avifItemHasData = isobmffItemHasData;

/**
 * Zero every metadata extent in place. Size and offsets are
 * unchanged by construction; image extents are never written.
 */
export function stripIsobmffMetadata(
  bytes: Uint8Array,
  kind: IsobmffKind,
): Uint8Array {
  const info = parseIsobmff(bytes, kind);
  const out = new Uint8Array(bytes);
  const targets = new Set(info.targetItemIds);
  for (const item of info.items) {
    if (!targets.has(item.id)) continue;
    for (const extent of item.extents) {
      out.fill(0, extent.start, extent.start + extent.length);
    }
  }
  for (const box of info.metadataBoxes) {
    out.fill(0, box.start, box.start + box.length);
  }
  return out;
}

/**
 * Image item bytes (primary, grid, tiles, auxiliaries) in item
 * order, for byte-identical verification. Metadata extents are
 * excluded; everything else an item points at is included.
 */
export function isobmffImageBytes(
  bytes: Uint8Array,
  kind: IsobmffKind,
): Uint8Array {
  const info = parseIsobmff(bytes, kind);
  const targets = new Set(info.targetItemIds);
  const parts: Uint8Array[] = [];
  for (const item of info.items) {
    if (targets.has(item.id)) continue;
    for (const extent of item.extents) {
      parts.push(bytes.subarray(extent.start, extent.start + extent.length));
    }
  }
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

/** Extent layout signature: proves offsets did not move. */
export function isobmffExtentSignature(
  bytes: Uint8Array,
  kind: IsobmffKind,
): string {
  const info = parseIsobmff(bytes, kind);
  return info.items
    .map(
      (item) =>
        `${item.id}:${item.type}:${item.extents
          .map((extent) => `${extent.start}+${extent.length}`)
          .join(",")}`,
    )
    .join(";");
}

/** True when every metadata extent in the file is already zero. */
export function isobmffMetadataZeroed(
  bytes: Uint8Array,
  kind: IsobmffKind,
): boolean {
  const info = parseIsobmff(bytes, kind);
  const targets = new Set(info.targetItemIds);
  for (const item of info.items) {
    if (targets.has(item.id) && isobmffItemHasData(bytes, item)) {
      return false;
    }
  }
  return info.metadataBoxes.every((box) =>
    bytes
      .subarray(box.start, box.start + box.length)
      .every((byte) => byte === 0),
  );
}

export function parseAvif(bytes: Uint8Array): IsobmffInfo {
  return parseIsobmff(bytes, "avif");
}
export function parseHeic(bytes: Uint8Array): IsobmffInfo {
  return parseIsobmff(bytes, "heic");
}
export function stripAvifMetadata(bytes: Uint8Array): Uint8Array {
  return stripIsobmffMetadata(bytes, "avif");
}
export function stripHeicMetadata(bytes: Uint8Array): Uint8Array {
  return stripIsobmffMetadata(bytes, "heic");
}
export function avifImageBytes(bytes: Uint8Array): Uint8Array {
  return isobmffImageBytes(bytes, "avif");
}
export function heicImageBytes(bytes: Uint8Array): Uint8Array {
  return isobmffImageBytes(bytes, "heic");
}
export function avifExtentSignature(bytes: Uint8Array): string {
  return isobmffExtentSignature(bytes, "avif");
}
export function heicExtentSignature(bytes: Uint8Array): string {
  return isobmffExtentSignature(bytes, "heic");
}
export function avifMetadataZeroed(bytes: Uint8Array): boolean {
  return isobmffMetadataZeroed(bytes, "avif");
}
export function heicMetadataZeroed(bytes: Uint8Array): boolean {
  return isobmffMetadataZeroed(bytes, "heic");
}

/**
 * ISOBMFF fields (AVIF v0.6.8, HEIC v0.6.10, both strip-only):
 * one parent per metadata item the export zeroes in place
 * (Exif, XMP or other mime, uri, iptc, thumbnail), reader
 * EXIF/XMP rows as display children, File facts for dimensions,
 * and kept-residual disclosure for auxiliary images and an ICC
 * profile, which the strip does not remove and therefore never
 * counts as removed.
 */
export function isobmffFields(
  bytes: Uint8Array,
  output: ReaderOutput,
  info: IsobmffInfo,
  warnings: string[],
  format: "avif" | "heic",
): MetaField[] {
  const label = format === "heic" ? "HEIC" : "AVIF";
  const prefix = format === "heic" ? "Heic" : "Avif";
  const fields: MetaField[] = [];
  const fileFact = (name: string, labelText: string, value: string): MetaField => ({
    id: `${format}:file:${name}`,
    group: "File",
    name,
    label: labelText,
    value,
    risk: "low",
    riskReason: "Basic file facts.",
    removal: { kind: "display" },
  });
  if (info.width !== null && info.height !== null) {
    fields.push(fileFact(`${prefix}Dimensions`, "Dimensions", `${info.width} × ${info.height}`));
  }
  for (const aux of info.auxiliaries) {
    fields.push(
      fileFact(
        `${prefix}Auxiliary${aux.itemId}`,
        "Auxiliary image (kept)",
        `${aux.label}, item ${aux.itemId}; kept, it is part of how the photo renders`,
      ),
    );
  }
  if (info.auxiliaries.length > 0) {
    warnings.push(
      `This ${label} carries auxiliary images (depth, gain map, or alpha). They are kept because they are part of how the photo renders; the strip removes Exif, XMP, and thumbnail items, not auxiliary image data.`,
    );
  }
  if (info.hasIccProfile) {
    fields.push(
      fileFact(`${prefix}IccProfile`, "ICC color profile (kept)", "Kept; removing it can shift colors"),
    );
  }

  const targets = new Set(info.targetItemIds);
  let exifParentId: string | null = null;
  let xmpParentId: string | null = null;
  for (const item of info.items) {
    if (!targets.has(item.id)) continue;
    if (!isobmffItemHasData(bytes, item)) continue;
    const size = formatBytes(
      item.extents.reduce((sum, extent) => sum + extent.length, 0),
    );
    const isThumbnail = info.thumbnailItemIds.includes(item.id);
    const identity = isThumbnail ? "thumbnail" : item.type.trim();
    const id = `${format}:item:${item.id}`;
    const meta =
      item.type === "Exif"
        ? {
            group: "Other metadata",
            name: `${prefix}ExifItem`,
            label: "EXIF item",
            risk: "high" as const,
            reason: "EXIF block; fields below show what is inside. Zeroed in place on export.",
          }
        : item.type === "mime" && item.contentType === "application/rdf+xml"
          ? {
              group: "XMP",
              name: "XMPPacket",
              label: "XMP packet",
              risk: "medium" as const,
              reason: "XMP can repeat creator, location, and document history; zeroed in place on export.",
            }
          : isThumbnail
            ? {
                group: "Thumbnail",
                name: "Thumbnail",
                label: "Embedded thumbnail",
                risk: "high" as const,
                reason: "The embedded preview can show the photo before it was cropped or edited. Zeroed in place on export.",
              }
            : {
                group: "Other metadata",
                name: `${prefix}MetadataItem`,
                label: `${label} ${item.type.trim()} item`,
                risk: "medium" as const,
                reason: "Metadata item whose contents are not itemized; zeroed in place on export.",
              };
    if (item.type === "Exif" && exifParentId === null) exifParentId = id;
    if (item.type === "mime" && item.contentType === "application/rdf+xml" && xmpParentId === null) {
      xmpParentId = id;
    }
    fields.push({
      id,
      group: meta.group,
      name: meta.name,
      label: meta.label,
      value: `${size}; zeroed in place on export, offsets unchanged`,
      risk: meta.risk,
      riskReason: meta.reason,
      removal: { kind: "item", itemId: item.id, identity },
    });
  }
  for (const box of info.metadataBoxes) {
    if (!bytes.subarray(box.start, box.start + box.length).some((b) => b !== 0)) {
      continue;
    }
    fields.push({
      id: `${format}:box:${box.type}:${box.start}`,
      group: "Other metadata",
      name: `${prefix}MetadataBox`,
      label: `${label} ${box.type} box`,
      value: `${formatBytes(box.length)}; zeroed in place on export`,
      risk: "medium",
      riskReason: "Metadata box whose contents are not itemized; zeroed in place on export.",
      removal: { kind: "item", itemId: -box.start, identity: box.type },
    });
  }
  // Reader EXIF/XMP rows as children of their item parents. Other
  // namespaces (ICC, file facts) are not listed: they are kept
  // residuals disclosed above, never counted as removed.
  if (output) {
    for (const namespace of ["exif", "xmp"] as const) {
      const parentId = namespace === "exif" ? exifParentId : xmpParentId;
      if (!parentId) continue;
      const record = output[namespace];
      if (typeof record !== "object" || record === null) continue;
      for (const [name, value] of Object.entries(record)) {
        if (
          name === "GPSLatitudeRef" ||
          name === "GPSLongitudeRef" ||
          name === "GPSAltitudeRef" ||
          name === "Exif IFD Pointer" ||
          name === "GPS Info IFD Pointer" ||
          name === "Interoperability IFD Pointer" ||
          name === "_raw"
        ) {
          continue;
        }
        const group = groupFor(name, name.startsWith("GPS") ? "GPS" : namespace === "xmp" ? "XMP" : "Other metadata");
        const { risk, reason } = classifyField(name, group);
        fields.push({
          id: `${format}:${namespace}:${name}`,
          group,
          name,
          label: labelFor(name),
          value: name === "MakerNote" ? "(manufacturer-private data)" : value,
          risk,
          riskReason: reason,
          removal: { kind: "display" },
          parentId,
        });
      }
    }
  }
  return fields;
}

