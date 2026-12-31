/**
 * The exif-scrub EXIF writer (own raw-entry writer since v0.4.0).
 *
 * Raw-entry model: parse TIFF IFDs into entries whose value bytes are
 * copied verbatim (numeric types normalized to little-endian), apply
 * deletions and edits to that list, serialize with recomputed offsets.
 * Because values are never decoded into a tag dictionary, unknown tags
 * and MakerNote survive a rewrite byte-for-byte by construction.
 * Malformed declared counts/lengths/offsets are refused before any
 * allocation sized by them.
 */
import type { IfdName } from "./fields";

export interface RawEntry {
  tag: number;
  type: number;
  count: number;
  /** Value bytes exactly as stored (count * typeSize), host order normalized to little-endian for numeric types. */
  data: Uint8Array;
}

export interface ParsedExif {
  ifds: Map<IfdName, RawEntry[]>;
  thumbnail: Uint8Array | null;
}

const TYPE_SIZES: Record<number, number> = {
  1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4,
};
const MAX_ENTRIES_PER_IFD = 512;
const POINTERS: Record<number, IfdName> = { 34665: "Exif", 34853: "GPS", 40965: "Interop" };

function swapNumeric(data: Uint8Array, type: number): Uint8Array {
  const size = TYPE_SIZES[type] ?? 1;
  if (size === 1) return data;
  const unit = type === 5 || type === 10 ? 4 : size; // rationals: two LONGs
  const out = new Uint8Array(data.length);
  for (let i = 0; i + unit <= data.length; i += unit) {
    for (let j = 0; j < unit; j += 1) out[i + j] = data[i + unit - 1 - j] ?? 0;
  }
  return out;
}

/** Parse an EXIF payload ("Exif\0\0" + TIFF) or bare TIFF. Throws on malformed input, never allocates by declared count. */
export function parseExifEntries(payload: Uint8Array): ParsedExif {
  const tiff =
    payload.length >= 6 && payload[0] === 0x45 && payload[1] === 0x78
      ? payload.subarray(6)
      : payload;
  if (tiff.length < 8) throw new Error("EXIF block too short.");
  const le = tiff[0] === 0x49 && tiff[1] === 0x49;
  const be = tiff[0] === 0x4d && tiff[1] === 0x4d;
  if (!le && !be) throw new Error("EXIF block has no TIFF byte-order mark.");
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const u16 = (o: number) => view.getUint16(o, le);
  const u32 = (o: number) => view.getUint32(o, le);
  if (u16(2) !== 42) throw new Error("EXIF block has bad TIFF magic.");

  const ifds = new Map<IfdName, RawEntry[]>();
  const visited = new Set<number>();
  let thumbnail: Uint8Array | null = null;

  function walk(name: IfdName, offset: number): void {
    if (offset === 0) return;
    if (offset + 2 > tiff.length) throw new Error(`IFD ${name} offset out of bounds.`);
    if (visited.has(offset)) throw new Error(`IFD ${name} offset loops.`);
    visited.add(offset);
    const count = u16(offset);
    if (count > MAX_ENTRIES_PER_IFD) {
      throw new Error(`IFD ${name} declares ${count} entries; refusing.`);
    }
    if (offset + 2 + count * 12 + 4 > tiff.length) {
      throw new Error(`IFD ${name} entries run past end of block.`);
    }
    const entries: RawEntry[] = [];
    const subIfds: Array<[IfdName, number]> = [];
    let thumbOffset = 0;
    let thumbLength = 0;
    for (let i = 0; i < count; i += 1) {
      const at = offset + 2 + i * 12;
      const tag = u16(at);
      const type = u16(at + 2);
      const n = u32(at + 4);
      const size = TYPE_SIZES[type];
      if (size === undefined) continue; // unknown type: cannot size it, drop entry
      const byteLen = n * size;
      if (!Number.isSafeInteger(byteLen) || byteLen > tiff.length) {
        throw new Error(`Tag ${tag} declares ${n} values; refusing.`);
      }
      let raw: Uint8Array;
      if (byteLen <= 4) {
        raw = tiff.subarray(at + 8, at + 8 + byteLen);
      } else {
        const valueOffset = u32(at + 8);
        if (valueOffset + byteLen > tiff.length) {
          throw new Error(`Tag ${tag} value runs past end of block.`);
        }
        raw = tiff.subarray(valueOffset, valueOffset + byteLen);
      }
      const data = le ? new Uint8Array(raw) : swapNumeric(new Uint8Array(raw), type);
      const pointerTarget = POINTERS[tag];
      if (pointerTarget && (name === "0th" || name === "Exif")) {
        subIfds.push([pointerTarget, u32(at + 8)]);
        continue; // structural, re-emitted by serializer
      }
      if (name === "1st" && tag === 513) { thumbOffset = u32(at + 8); continue; }
      if (name === "1st" && tag === 514) { thumbLength = u32(at + 8); continue; }
      entries.push({ tag, type, count: n, data });
    }
    ifds.set(name, entries);
    if (name === "1st" && thumbOffset > 0 && thumbLength > 0) {
      if (thumbOffset + thumbLength > tiff.length) {
        throw new Error("Thumbnail runs past end of block.");
      }
      thumbnail = new Uint8Array(tiff.subarray(thumbOffset, thumbOffset + thumbLength));
    }
    for (const [sub, subOffset] of subIfds) walk(sub, subOffset);
    if (name === "0th") {
      const next = u32(offset + 2 + count * 12);
      if (next > 0) walk("1st", next);
    }
  }

  walk("0th", u32(4));
  return { ifds, thumbnail };
}

export function asciiEntry(tag: number, value: string): RawEntry {
  const bytes = new TextEncoder().encode(value);
  const data = new Uint8Array(bytes.length + 1);
  data.set(bytes);
  return { tag, type: 2, count: data.length, data };
}

export function gpsEntry(tag: number, rationals: Array<[number, number]>): RawEntry {
  const data = new Uint8Array(rationals.length * 8);
  const view = new DataView(data.buffer);
  rationals.forEach(([num, den], i) => {
    view.setUint32(i * 8, num, true);
    view.setUint32(i * 8 + 4, den, true);
  });
  return { tag, type: 5, count: rationals.length, data };
}

const IFD_ORDER: IfdName[] = ["0th", "Exif", "GPS", "Interop", "1st"];

export interface SerializeExifOptions {
  /** Emit bare TIFF with no "Exif\0\0" prefix (PNG eXIf, WebP EXIF). */
  bare?: boolean;
  /** Caller-set size limit for the emitted block, in bytes. */
  maxBytes?: number;
}

/**
 * Serialize to an EXIF payload ("Exif\0\0" + little-endian TIFF by
 * default, the JPEG APP1 shape), or null when empty. The default
 * path is byte-identical to the pre-option writer; bare mode drops
 * the prefix and the JPEG segment limit for PNG eXIf.
 */
export function serializeExif(
  parsed: ParsedExif,
  options: SerializeExifOptions = {},
): Uint8Array | null {
  const present = IFD_ORDER.filter((name) => {
    const entries = parsed.ifds.get(name);
    return (entries && entries.length > 0) || (name === "1st" && parsed.thumbnail);
  });
  if (present.length === 0) return null;
  // Interop/GPS/Exif need their parent pointer; if parent absent, synthesize 0th.
  const order = present.includes("0th") ? present : ["0th" as IfdName, ...present];

  // Layout pass: header 8, then each IFD block (entries + external values, even-aligned), thumbnail last.
  const offsets = new Map<IfdName, number>();
  let cursor = 8;
  const entryCount = (name: IfdName): number => {
    let n = parsed.ifds.get(name)?.length ?? 0;
    if (name === "0th") {
      if (order.includes("Exif")) n += 1;
      if (order.includes("GPS")) n += 1;
    }
    if (name === "Exif" && order.includes("Interop")) n += 1;
    if (name === "1st" && parsed.thumbnail) n += 2;
    return n;
  };
  for (const name of order) {
    offsets.set(name, cursor);
    cursor += 2 + entryCount(name) * 12 + 4;
    for (const entry of parsed.ifds.get(name) ?? []) {
      if (entry.data.length > 4) cursor += entry.data.length + (entry.data.length % 2);
    }
  }
  const thumbOffset = parsed.thumbnail ? cursor : 0;
  if (parsed.thumbnail) cursor += parsed.thumbnail.length;

  const tiff = new Uint8Array(cursor);
  const view = new DataView(tiff.buffer);
  tiff.set([0x49, 0x49], 0);
  view.setUint16(2, 42, true);
  view.setUint32(4, offsets.get("0th") ?? 8, true);

  for (const name of order) {
    const base = offsets.get(name) ?? 0;
    const entries = [...(parsed.ifds.get(name) ?? [])];
    const longEntry = (tag: number, value: number): RawEntry => {
      const data = new Uint8Array(4);
      new DataView(data.buffer).setUint32(0, value, true);
      return { tag, type: 4, count: 1, data };
    };
    if (name === "0th") {
      if (order.includes("Exif")) entries.push(longEntry(34665, offsets.get("Exif") ?? 0));
      if (order.includes("GPS")) entries.push(longEntry(34853, offsets.get("GPS") ?? 0));
    }
    if (name === "Exif" && order.includes("Interop")) {
      entries.push(longEntry(40965, offsets.get("Interop") ?? 0));
    }
    if (name === "1st" && parsed.thumbnail) {
      entries.push(longEntry(513, thumbOffset));
      entries.push(longEntry(514, parsed.thumbnail.length));
    }
    entries.sort((a, b) => a.tag - b.tag);
    view.setUint16(base, entries.length, true);
    let valueCursor = base + 2 + entries.length * 12 + 4;
    entries.forEach((entry, i) => {
      const at = base + 2 + i * 12;
      view.setUint16(at, entry.tag, true);
      view.setUint16(at + 2, entry.type, true);
      view.setUint32(at + 4, entry.count, true);
      if (entry.data.length <= 4) {
        tiff.set(entry.data, at + 8);
      } else {
        view.setUint32(at + 8, valueCursor, true);
        tiff.set(entry.data, valueCursor);
        valueCursor += entry.data.length + (entry.data.length % 2);
      }
    });
    const next = name === "0th" && order.includes("1st") ? (offsets.get("1st") ?? 0) : 0;
    view.setUint32(base + 2 + entries.length * 12, next, true);
  }
  if (parsed.thumbnail) tiff.set(parsed.thumbnail, thumbOffset);

  const prefix = options.bare ? 0 : 6;
  // A JPEG APP1 segment holds at most 65,533 payload bytes; bare
  // containers set their own limit (a PNG chunk length is 31-bit).
  const maxBytes = options.maxBytes ?? (options.bare ? 0x7fffffff : 65533);
  if (prefix + tiff.length > maxBytes) {
    throw new Error(
      options.bare
        ? `Rebuilt EXIF block is ${tiff.length} bytes, over the ${maxBytes.toLocaleString("en-US")}-byte limit. Remove the thumbnail or MakerNote and retry.`
        : `Rebuilt EXIF block is ${6 + tiff.length} bytes, over the 65,533-byte JPEG segment limit. Remove the thumbnail or MakerNote and retry.`,
    );
  }
  if (options.bare) return tiff;
  const payload = new Uint8Array(6 + tiff.length);
  payload.set([0x45, 0x78, 0x69, 0x66, 0, 0], 0);
  payload.set(tiff, 6);
  return payload;
}

/* ------------------------------------------------------------------ */
/* Entry constructors (edits, sample photo, fixtures)                  */
/* ------------------------------------------------------------------ */

export function byteEntry(tag: number, values: number[]): RawEntry {
  return { tag, type: 1, count: values.length, data: new Uint8Array(values) };
}

export function shortEntry(tag: number, values: number | number[]): RawEntry {
  const list = Array.isArray(values) ? values : [values];
  const data = new Uint8Array(list.length * 2);
  const view = new DataView(data.buffer);
  list.forEach((value, i) => view.setUint16(i * 2, value, true));
  return { tag, type: 3, count: list.length, data };
}

export function longEntry(tag: number, values: number | number[]): RawEntry {
  const list = Array.isArray(values) ? values : [values];
  const data = new Uint8Array(list.length * 4);
  const view = new DataView(data.buffer);
  list.forEach((value, i) => view.setUint32(i * 4, value, true));
  return { tag, type: 4, count: list.length, data };
}

export function rationalEntry(
  tag: number,
  values: [number, number] | Array<[number, number]>,
): RawEntry {
  const list = Array.isArray(values[0]) ? (values as Array<[number, number]>) : [values as [number, number]];
  return gpsEntry(tag, list);
}

/** UNDEFINED-type entry from raw bytes (MakerNote, UserComment). */
export function undefinedEntry(tag: number, data: Uint8Array): RawEntry {
  return { tag, type: 7, count: data.length, data: new Uint8Array(data) };
}

export function cloneParsedExif(parsed: ParsedExif): ParsedExif {
  const ifds = new Map<IfdName, RawEntry[]>();
  for (const [name, entries] of parsed.ifds) {
    ifds.set(
      name,
      entries.map((entry) => ({ ...entry, data: new Uint8Array(entry.data) })),
    );
  }
  return {
    ifds,
    thumbnail: parsed.thumbnail ? new Uint8Array(parsed.thumbnail) : null,
  };
}

export function emptyParsedExif(): ParsedExif {
  return { ifds: new Map(), thumbnail: null };
}

/** Insert or replace one entry in an IFD. */
export function setEntry(parsed: ParsedExif, ifd: IfdName, entry: RawEntry): void {
  const entries = (parsed.ifds.get(ifd) ?? []).filter((e) => e.tag !== entry.tag);
  entries.push(entry);
  parsed.ifds.set(ifd, entries);
}

export function deleteEntry(parsed: ParsedExif, ifd: IfdName, tag: number): void {
  const entries = parsed.ifds.get(ifd);
  if (entries) parsed.ifds.set(ifd, entries.filter((e) => e.tag !== tag));
}

export function findEntry(
  parsed: ParsedExif,
  ifd: IfdName,
  tag: number,
): RawEntry | undefined {
  return parsed.ifds.get(ifd)?.find((entry) => entry.tag === tag);
}

/**
 * Decode a raw entry to a display value: ASCII string, number,
 * number array, rational pair(s), or binary string for UNDEFINED.
 * Little-endian always (parse normalizes). Null when undecodable.
 */
export function decodeEntry(entry: RawEntry): unknown {
  const { type, count, data } = entry;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  switch (type) {
    case 2: // ASCII
      return new TextDecoder("utf-8", { fatal: false })
        .decode(data)
        .replace(/\0+$/, "");
    case 1: // BYTE
    case 6: // SBYTE
    case 7: {
      // UNDEFINED: binary string, formatValue renders text or byte count.
      let out = "";
      for (const byte of data) out += String.fromCharCode(byte);
      return type === 7 ? out : count === 1 ? (data[0] ?? 0) : [...data];
    }
    case 3: // SHORT
    case 8: { // SSHORT
      const values = Array.from({ length: count }, (_, i) =>
        type === 3 ? view.getUint16(i * 2, true) : view.getInt16(i * 2, true),
      );
      return count === 1 ? values[0] : values;
    }
    case 4: // LONG
    case 9: // SLONG
    case 13: { // IFD
      const values = Array.from({ length: count }, (_, i) =>
        type === 9 ? view.getInt32(i * 4, true) : view.getUint32(i * 4, true),
      );
      return count === 1 ? values[0] : values;
    }
    case 5: // RATIONAL
    case 10: { // SRATIONAL
      const pairs = Array.from({ length: count }, (_, i) =>
        type === 5
          ? [view.getUint32(i * 8, true), view.getUint32(i * 8 + 4, true)]
          : [view.getInt32(i * 8, true), view.getInt32(i * 8 + 4, true)],
      );
      return count === 1 ? pairs[0] : pairs;
    }
    case 11: { // FLOAT
      const values = Array.from({ length: count }, (_, i) =>
        view.getFloat32(i * 4, true),
      );
      return count === 1 ? values[0] : values;
    }
    case 12: { // DOUBLE
      const values = Array.from({ length: count }, (_, i) =>
        view.getFloat64(i * 8, true),
      );
      return count === 1 ? values[0] : values;
    }
    default:
      return null;
  }
}
