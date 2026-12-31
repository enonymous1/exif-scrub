/**
 * PNG and WebP chunk rebuilds. Image chunks are copied byte for
 * byte; nothing is re-encoded.
 */
import { asciiAt, concatBytes, crc32 } from "./bytes";

/* ------------------------------------------------------------------ */
/* PNG                                                                 */
/* ------------------------------------------------------------------ */

export interface PngChunk {
  type: string;
  start: number;
  end: number;
  dataStart: number;
  dataEnd: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Chunks kept when stripping: critical chunks, color/transparency
 * chunks (iCCP is metadata and goes), and APNG animation structure. Everything else (tEXt/zTXt/
 * iTXt text, eXIf, tIME, C2PA caBX, unknown ancillary chunks) goes.
 */
const PNG_KEEP = new Set([
  "IHDR",
  "PLTE",
  "IDAT",
  "IEND",
  "tRNS",
  "cHRM",
  "gAMA",
  "sBIT",
  "sRGB",
  "bKGD",
  "hIST",
  "pHYs",
  "sPLT",
  "acTL",
  "fcTL",
  "fdAT",
]);

export function parsePngChunks(bytes: Uint8Array): PngChunk[] {
  if (!PNG_SIGNATURE.every((value, i) => bytes[i] === value)) {
    throw new Error("Not a PNG file (bad signature).");
  }
  const chunks: PngChunk[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  while (pos + 8 <= bytes.length) {
    const length = view.getUint32(pos, false);
    const type = asciiAt(bytes, pos + 4, 4);
    const end = pos + 12 + length;
    if (end > bytes.length) {
      throw new Error(`Corrupt PNG: chunk ${type} runs past end of file.`);
    }
    chunks.push({ type, start: pos, end, dataStart: pos + 8, dataEnd: pos + 8 + length });
    pos = end;
    if (type === "IEND") break;
  }
  return chunks;
}

/** One well-formed PNG chunk: length, type, data, CRC over type+data. */
export function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const encoder = new TextEncoder();
  const typeBytes = encoder.encode(type);
  if (typeBytes.length !== 4) throw new Error(`Bad PNG chunk type: ${type}`);
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  out.set(typeBytes, 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

export function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  const chunks = parsePngChunks(bytes);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  for (const chunk of chunks) {
    if (PNG_KEEP.has(chunk.type)) {
      parts.push(bytes.subarray(chunk.start, chunk.end));
    }
  }
  return concatBytes(parts);
}

/** Concatenated IDAT payloads: the compressed pixel data. */
export function pngImageBytes(bytes: Uint8Array): Uint8Array {
  const chunks = parsePngChunks(bytes).filter(
    (chunk) => chunk.type === "IDAT" || chunk.type === "fdAT",
  );
  return concatBytes(chunks.map((chunk) => bytes.subarray(chunk.dataStart, chunk.dataEnd)));
}

export function pngChunkTypes(bytes: Uint8Array): string[] {
  return parsePngChunks(bytes).map((chunk) => chunk.type);
}

/* ------------------------------------------------------------------ */
/* WebP                                                                */
/* ------------------------------------------------------------------ */

export interface WebpChunk {
  type: string;
  start: number;
  end: number;
  dataStart: number;
  dataEnd: number;
}

export function parseWebpChunks(bytes: Uint8Array): WebpChunk[] {
  if (asciiAt(bytes, 0, 4) !== "RIFF" || asciiAt(bytes, 8, 4) !== "WEBP") {
    throw new Error("Not a WebP file (bad RIFF header).");
  }
  const chunks: WebpChunk[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const type = asciiAt(bytes, pos, 4);
    const length = view.getUint32(pos + 4, true);
    const dataEnd = pos + 8 + length;
    if (dataEnd > bytes.length) {
      throw new Error(`Corrupt WebP: chunk ${type} runs past end of file.`);
    }
    // Chunks are padded to even sizes; the pad byte is not in the length.
    const end = Math.min(dataEnd + (length % 2), bytes.length);
    chunks.push({ type, start: pos, end, dataStart: pos + 8, dataEnd });
    pos = end;
  }
  return chunks;
}

/**
 * Structural chunks are copied byte for byte and never listed:
 * the VP8X header (flags managed by the rebuild), the image
 * bitstreams, the alpha chunk, and animation structure. EXIF is
 * listed per tag; XMP, ICCP, and unknown chunks are parent fields
 * kept byte-for-byte or dropped whole.
 */
const WEBP_STRUCTURAL = new Set([
  "VP8X", "VP8 ", "VP8L", "ALPH", "ANIM", "ANMF",
]);

export type WebpChunkRole =
  | "structural" | "exif" | "xmp" | "icc" | "unknown";

export function webpChunkRole(type: string): WebpChunkRole {
  if (WEBP_STRUCTURAL.has(type)) return "structural";
  if (type === "EXIF") return "exif";
  if (type === "XMP ") return "xmp";
  if (type === "ICCP") return "icc";
  return "unknown";
}

// VP8X feature flags byte: ICC 0x20, Alpha 0x10, EXIF 0x08,
// XMP 0x04, Animation 0x02. The remaining bits are reserved and
// preserved as found; only the known flags are managed.
const VP8X_ICC_FLAG = 0x20;
const VP8X_ALPHA_FLAG = 0x10;
const VP8X_EXIF_FLAG = 0x08;
const VP8X_XMP_FLAG = 0x04;
const VP8X_ANIM_FLAG = 0x02;
const VP8X_KNOWN_FLAGS =
  VP8X_ICC_FLAG | VP8X_ALPHA_FLAG | VP8X_EXIF_FLAG | VP8X_XMP_FLAG | VP8X_ANIM_FLAG;

/** One well-formed WebP chunk: type, length, data, odd-size pad. */
export function buildWebpChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  if (typeBytes.length !== 4) throw new Error(`Bad WebP chunk type: ${type}`);
  const out = new Uint8Array(8 + data.length + (data.length % 2));
  out.set(typeBytes, 0);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

interface ImageHeader {
  width: number;
  height: number;
  alpha: boolean;
}

/**
 * Canvas dimensions from a VP8 (lossy) or VP8L (lossless)
 * bitstream header, or null when the header does not carry them
 * in the expected shape. VP8 dimensions live only in keyframes,
 * after the 3-byte frame tag and the 9D 01 2A start code, as two
 * 14-bit values with 2 scale bits each. VP8L packs width-1 and
 * height-1 as 14-bit fields after the 0x2F signature, then the
 * alpha-used bit and a 3-bit version that must be zero.
 */
function imageHeaderOf(type: string, data: Uint8Array): ImageHeader | null {
  if (type === "VP8L") {
    if (data.length < 5 || data[0] !== 0x2f) return null;
    const bits = new DataView(
      data.buffer, data.byteOffset, data.byteLength,
    ).getUint32(1, true);
    if (bits >>> 29 !== 0) return null;
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >>> 14) & 0x3fff) + 1,
      alpha: ((bits >>> 28) & 1) === 1,
    };
  }
  if (type === "VP8 ") {
    if (data.length < 10) return null;
    if ((data[0] ?? 0) & 1) return null; // not a keyframe: no dimensions
    if (data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const width = view.getUint16(6, true) & 0x3fff;
    const height = view.getUint16(8, true) & 0x3fff;
    if (width === 0 || height === 0) return null;
    return { width, height, alpha: false };
  }
  return null;
}

export interface WebpInfo {
  width: number | null;
  height: number | null;
  extended: boolean;
  animated: boolean;
  frameCount: number;
  loopCount: number | null;
  /** VP8X flags byte as found, null for a simple file. */
  flags: number | null;
  /** Flags the chunks present call for; mismatch means a lying header. */
  expectedFlags: number;
}

/** Flags for a chunk type list, given alpha carried inside VP8L. */
function expectedWebpFlags(types: string[], vp8lAlpha: boolean): number {
  let flags = 0;
  if (types.includes("ICCP")) flags |= VP8X_ICC_FLAG;
  if (types.includes("ALPH") || vp8lAlpha) flags |= VP8X_ALPHA_FLAG;
  if (types.includes("EXIF")) flags |= VP8X_EXIF_FLAG;
  if (types.includes("XMP ")) flags |= VP8X_XMP_FLAG;
  if (types.includes("ANIM")) flags |= VP8X_ANIM_FLAG;
  return flags;
}

function vp8lAlphaOf(bytes: Uint8Array, chunks: WebpChunk[]): boolean {
  const vp8l = chunks.find((chunk) => chunk.type === "VP8L");
  if (!vp8l) return false;
  return (
    imageHeaderOf("VP8L", bytes.subarray(vp8l.dataStart, vp8l.dataEnd))
      ?.alpha ?? false
  );
}

/**
 * Structure facts for the field list. Dimensions come from the
 * VP8X canvas when present, else from the image bitstream header
 * (null when that header cannot be read, which is also the case
 * where VP8X synthesis for added metadata is impossible).
 */
export function webpInfo(bytes: Uint8Array): WebpInfo {
  const chunks = parseWebpChunks(bytes);
  const types = chunks.map((chunk) => chunk.type);
  const vp8x = chunks.find((chunk) => chunk.type === "VP8X");
  let width: number | null = null;
  let height: number | null = null;
  if (vp8x && vp8x.dataEnd - vp8x.dataStart >= 10) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    width = (view.getUint32(vp8x.dataStart + 4, true) & 0xffffff) + 1;
    height =
      ((bytes[vp8x.dataStart + 7] ?? 0) |
        ((bytes[vp8x.dataStart + 8] ?? 0) << 8) |
        ((bytes[vp8x.dataStart + 9] ?? 0) << 16)) +
      1;
  } else {
    const image = chunks.find(
      (chunk) => chunk.type === "VP8 " || chunk.type === "VP8L",
    );
    const header = image
      ? imageHeaderOf(image.type, bytes.subarray(image.dataStart, image.dataEnd))
      : null;
    width = header?.width ?? null;
    height = header?.height ?? null;
  }
  const anim = chunks.find((chunk) => chunk.type === "ANIM");
  const loopCount =
    anim && anim.dataEnd - anim.dataStart >= 6
      ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
          .getUint16(anim.dataStart + 4, true)
      : null;
  return {
    width,
    height,
    extended: vp8x !== undefined,
    animated: anim !== undefined,
    frameCount: types.filter((type) => type === "ANMF").length,
    loopCount,
    flags: vp8x ? (bytes[vp8x.dataStart] ?? 0) : null,
    expectedFlags: expectedWebpFlags(types, vp8lAlphaOf(bytes, chunks)),
  };
}

/**
 * Refuse structures the rebuild cannot honor safely. Throws with
 * the reason; the read path downgrades such a file to read-only
 * instead of risking a corrupt export. Metadata chunk duplicates
 * are not refused here: they warn and export keeps the first,
 * same as PNG singletons.
 */
export function assertWebpStructure(bytes: Uint8Array): void {
  const chunks = parseWebpChunks(bytes);
  const types = chunks.map((chunk) => chunk.type);
  const first = types[0];
  if (first !== "VP8X" && first !== "VP8 " && first !== "VP8L") {
    throw new Error(
      "The WebP chunk structure is incomplete (the first chunk is not VP8X, VP8, or VP8L).",
    );
  }
  const count = (type: string) => types.filter((t) => t === type).length;
  if (count("VP8X") > 1) {
    throw new Error("The WebP file carries more than one VP8X header chunk.");
  }
  const vp8x = chunks[0]?.type === "VP8X" ? chunks[0] : undefined;
  if (vp8x && vp8x.dataEnd - vp8x.dataStart !== 10) {
    throw new Error("The VP8X header chunk is not 10 bytes.");
  }
  if (count("ANIM") > 1) {
    throw new Error("The WebP file carries more than one ANIM chunk.");
  }
  const anim = chunks.find((chunk) => chunk.type === "ANIM");
  if (anim && anim.dataEnd - anim.dataStart !== 6) {
    throw new Error("The ANIM chunk is not 6 bytes.");
  }
  if (types.includes("ANMF") && !anim) {
    throw new Error("The WebP file has animation frames but no ANIM chunk.");
  }
  if (anim && !vp8x) {
    throw new Error("The animated WebP file has no VP8X header chunk.");
  }
  for (const frame of chunks) {
    if (frame.type === "ANMF" && frame.dataEnd - frame.dataStart < 16) {
      throw new Error("An ANMF animation frame chunk is truncated.");
    }
  }
  const stillImages = count("VP8 ") + count("VP8L");
  if (anim) {
    if (count("ANMF") === 0) {
      throw new Error("The animated WebP file has no ANMF frame chunks.");
    }
  } else if (stillImages !== 1) {
    throw new Error(
      stillImages === 0
        ? "The WebP file has no VP8 or VP8L image chunk."
        : "The WebP file carries more than one image chunk.",
    );
  }
  const last = chunks[chunks.length - 1];
  const trailing = last ? bytes.subarray(last.end) : bytes.subarray(12);
  if (trailing.some((byte) => byte !== 0)) {
    throw new Error("The WebP file has trailing data after its last chunk.");
  }
}

/**
 * Rebuild a WebP from per-chunk decisions. `decisions` maps chunk
 * index to replacement chunk bytes, or null to drop; unlisted
 * chunks copy byte for byte in original order, so Edit only with
 * no edits reproduces a well-formed file exactly. `insertExif`
 * carries a newly added EXIF chunk (placed before XMP when one
 * is kept, else appended). VP8X flags are recomputed from the
 * chunks actually emitted, in both directions; a simple VP8/VP8L
 * file that gains metadata gets a synthesized VP8X header from
 * the bitstream dimensions, and refuses with the reason when
 * those dimensions cannot be read. RIFF size and odd-size
 * padding are exact in the output.
 */
export function rebuildWebp(
  bytes: Uint8Array,
  decisions: ReadonlyMap<number, Uint8Array | null>,
  insertExif: Uint8Array | null = null,
): Uint8Array {
  const chunks = parseWebpChunks(bytes);
  const entries: Array<{ type: string; raw: Uint8Array }> = [];
  chunks.forEach((chunk, index) => {
    const decision = decisions.get(index);
    if (decision === null) return;
    if (decision) {
      entries.push({ type: asciiAt(decision, 0, 4), raw: decision });
    } else {
      entries.push({
        type: chunk.type,
        raw: bytes.subarray(chunk.start, chunk.end),
      });
    }
  });
  if (insertExif) {
    const xmpAt = entries.findIndex((entry) => entry.type === "XMP ");
    const entry = { type: "EXIF", raw: insertExif };
    if (xmpAt >= 0) entries.splice(xmpAt, 0, entry);
    else entries.push(entry);
  }

  const types = entries.map((entry) => entry.type);
  const needsVp8x = types.some((type) =>
    ["EXIF", "XMP ", "ICCP", "ALPH", "ANIM", "ANMF"].includes(type),
  );
  const vp8xAt = types.indexOf("VP8X");
  // Alpha can ride inside a VP8L bitstream with no ALPH chunk;
  // in animation it rides inside frames, so the found flag is
  // the evidence there and is preserved.
  const vp8l = entries.find((entry) => entry.type === "VP8L");
  const vp8lAlpha = vp8l
    ? (imageHeaderOf("VP8L", vp8l.raw.subarray(8))?.alpha ?? false)
    : false;
  let flags = expectedWebpFlags(types, vp8lAlpha);
  if (types.includes("ANIM") && vp8xAt >= 0) {
    const found = entries[vp8xAt]?.raw[8] ?? 0;
    if (found & VP8X_ALPHA_FLAG) flags |= VP8X_ALPHA_FLAG;
  }

  if (vp8xAt >= 0) {
    const entry = entries[vp8xAt] as { type: string; raw: Uint8Array };
    const fixed = new Uint8Array(entry.raw);
    fixed[8] = ((fixed[8] ?? 0) & ~VP8X_KNOWN_FLAGS) | flags;
    entries[vp8xAt] = { type: entry.type, raw: fixed };
  } else if (needsVp8x) {
    const image = chunks.find(
      (chunk) => chunk.type === "VP8 " || chunk.type === "VP8L",
    );
    const header = image
      ? imageHeaderOf(image.type, bytes.subarray(image.dataStart, image.dataEnd))
      : null;
    if (!header) {
      throw new Error(
        "Canvas dimensions could not be read from the image header, so a VP8X header cannot be synthesized to carry metadata in this simple WebP file. Removing metadata still works; keeping or adding it does not.",
      );
    }
    const data = new Uint8Array(10);
    data[0] = flags;
    const view = new DataView(data.buffer);
    view.setUint32(4, header.width - 1, true);
    // The height field overlaps the width field's top byte; write
    // it as three explicit bytes so the overlap stays zero.
    data[7] = (header.height - 1) & 0xff;
    data[8] = ((header.height - 1) >>> 8) & 0xff;
    data[9] = ((header.height - 1) >>> 16) & 0xff;
    entries.unshift({ type: "VP8X", raw: buildWebpChunk("VP8X", data) });
  }

  const parts: Uint8Array[] = [];
  for (const entry of entries) {
    // A final chunk missing its pad byte in the input gains one.
    parts.push(
      entry.raw.length % 2 === 1
        ? concatBytes([entry.raw, new Uint8Array([0])])
        : entry.raw,
    );
  }
  const body = concatBytes(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(new TextEncoder().encode("RIFF"), 0);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  out.set(new TextEncoder().encode("WEBP"), 8);
  out.set(body, 12);
  return out;
}

/**
 * Drop EXIF and XMP chunks only, clearing their VP8X flags and
 * fixing the RIFF size. ICC profile, unknown, and image chunks
 * are preserved byte for byte. (The full export path drops more
 * under its presets; this helper keeps the old strip semantics.)
 */
export function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
  const decisions = new Map<number, Uint8Array | null>();
  parseWebpChunks(bytes).forEach((chunk, index) => {
    if (chunk.type === "EXIF" || chunk.type === "XMP ") {
      decisions.set(index, null);
    }
  });
  return rebuildWebp(bytes, decisions);
}

/**
 * Image chunk payloads: VP8 / VP8L bitstreams, the ALPH alpha
 * chunk, and for animation the ANIM header (background and loop
 * count) plus every ANMF frame, so timing and looping
 * preservation is part of the byte comparison.
 */
export function webpImageBytes(bytes: Uint8Array): Uint8Array {
  const chunks = parseWebpChunks(bytes).filter((chunk) =>
    ["VP8 ", "VP8L", "ALPH", "ANIM", "ANMF"].includes(chunk.type),
  );
  return concatBytes(chunks.map((chunk) => bytes.subarray(chunk.dataStart, chunk.dataEnd)));
}

export function webpChunkTypes(bytes: Uint8Array): string[] {
  return parseWebpChunks(bytes).map((chunk) => chunk.type);
}

/* ------------------------------------------------------------------ */
/* PNG full support (v0.6.6): chunk roles, text chunks, rebuild        */
/* ------------------------------------------------------------------ */

/**
 * Structural chunks are copied byte for byte and never listed:
 * critical chunks, color/transparency rendering chunks, and APNG
 * animation structure. Everything else is a listed metadata field
 * (eXIf fields, text parents, tIME, iCCP, unknown ancillary).
 */
const PNG_STRUCTURAL = new Set([
  "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "sBIT",
  "sRGB", "bKGD", "hIST", "pHYs", "sPLT", "acTL", "fcTL", "fdAT",
]);

export type PngChunkRole =
  | "structural" | "exif" | "text" | "time" | "icc" | "unknown";

export function pngChunkRole(type: string): PngChunkRole {
  if (PNG_STRUCTURAL.has(type)) return "structural";
  if (type === "eXIf") return "exif";
  if (type === "tEXt" || type === "zTXt" || type === "iTXt") return "text";
  if (type === "tIME") return "time";
  if (type === "iCCP") return "icc";
  return "unknown";
}

export function pngChunkCrcValid(bytes: Uint8Array, chunk: PngChunk): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (
    view.getUint32(chunk.dataEnd, false) ===
    crc32(bytes.subarray(chunk.start + 4, chunk.dataEnd))
  );
}

/** APNG frame count from acTL, or null for a still PNG. */
export function pngFrameCount(bytes: Uint8Array): number | null {
  const actl = parsePngChunks(bytes).find((chunk) => chunk.type === "acTL");
  if (!actl || actl.dataEnd - actl.dataStart < 4) return null;
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    .getUint32(actl.dataStart, false);
}

function latin1(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += String.fromCharCode(byte);
  return out;
}

export interface PngTextChunk {
  keyword: string;
  /** Display value; null when compressed and not yet inflated. */
  value: string | null;
  compressed: boolean;
  language: string;
  translatedKeyword: string;
}

/** Parse a tEXt/zTXt/iTXt payload. Compressed values stay null here. */
export function parsePngTextChunk(
  bytes: Uint8Array,
  chunk: PngChunk,
): PngTextChunk | null {
  const data = bytes.subarray(chunk.dataStart, chunk.dataEnd);
  const nul = data.indexOf(0);
  if (nul <= 0) return null;
  const keyword = latin1(data.subarray(0, nul));
  if (chunk.type === "tEXt") {
    return {
      keyword,
      value: latin1(data.subarray(nul + 1)),
      compressed: false,
      language: "",
      translatedKeyword: "",
    };
  }
  if (chunk.type === "zTXt") {
    if (data.length < nul + 2) return null;
    return { keyword, value: null, compressed: true, language: "", translatedKeyword: "" };
  }
  if (chunk.type === "iTXt") {
    // keyword, compression flag, compression method, language,
    // translated keyword, then UTF-8 value (maybe compressed).
    let pos = nul + 1;
    if (pos + 2 > data.length) return null;
    const compressed = data[pos] === 1;
    pos += 2;
    const langEnd = data.indexOf(0, pos);
    if (langEnd < 0) return null;
    const language = latin1(data.subarray(pos, langEnd));
    const transEnd = data.indexOf(0, langEnd + 1);
    if (transEnd < 0) return null;
    const translatedKeyword = new TextDecoder().decode(
      data.subarray(langEnd + 1, transEnd),
    );
    return {
      keyword,
      value: compressed
        ? null
        : new TextDecoder().decode(data.subarray(transEnd + 1)),
      compressed,
      language,
      translatedKeyword,
    };
  }
  return null;
}

function compressedTextPayload(
  bytes: Uint8Array,
  chunk: PngChunk,
): Uint8Array | null {
  const data = bytes.subarray(chunk.dataStart, chunk.dataEnd);
  const nul = data.indexOf(0);
  if (nul <= 0) return null;
  if (chunk.type === "zTXt") return data.subarray(nul + 2);
  if (chunk.type === "iTXt") {
    let pos = nul + 3;
    const langEnd = data.indexOf(0, pos);
    if (langEnd < 0) return null;
    const transEnd = data.indexOf(0, langEnd + 1);
    if (transEnd < 0) return null;
    pos = transEnd + 1;
    return data.subarray(pos);
  }
  return null;
}

/**
 * Inflate a zTXt or compressed iTXt value for display only, via
 * DecompressionStream (no dependency, CSP-safe). Kept chunks are
 * copied byte for byte and never recompressed. Returns null when
 * the platform has no DecompressionStream or the data is corrupt;
 * display then falls back to a chunk-present row. Output is capped
 * so a hostile chunk cannot inflate without bound in the tab.
 */
export async function inflatePngText(
  bytes: Uint8Array,
  chunk: PngChunk,
): Promise<string | null> {
  const payload = compressedTextPayload(bytes, chunk);
  if (!payload || typeof DecompressionStream === "undefined") return null;
  try {
    const stream = new Blob([payload.slice().buffer as ArrayBuffer])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"));
    const reader = stream.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        parts.push(value);
        total += value.length;
        if (total > 262144) {
          await reader.cancel();
          break;
        }
      }
    }
    const raw = concatBytes(parts);
    return chunk.type === "zTXt"
      ? latin1(raw)
      : new TextDecoder().decode(raw);
  } catch {
    return null;
  }
}

/** Rebuild an edited tEXt (Latin-1) or iTXt (UTF-8) chunk. */
export function buildPngTextChunk(
  type: "tEXt" | "iTXt",
  keyword: string,
  value: string,
  language = "",
  translatedKeyword = "",
): Uint8Array {
  const encoder = new TextEncoder();
  if (type === "tEXt") {
    const data = new Uint8Array(keyword.length + 1 + value.length);
    for (let i = 0; i < keyword.length; i += 1) {
      data[i] = keyword.charCodeAt(i) & 0xff;
    }
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      if (code > 0xff) {
        throw new Error(
          `${keyword} is a Latin-1 tEXt chunk and cannot hold that character. Remove the character or keep the original value.`,
        );
      }
      data[keyword.length + 1 + i] = code;
    }
    return buildPngChunk("tEXt", data);
  }
  return buildPngChunk(
    "iTXt",
    concatBytes([
      encoder.encode(keyword),
      new Uint8Array([0, 0, 0]),
      encoder.encode(language),
      new Uint8Array([0]),
      encoder.encode(translatedKeyword),
      new Uint8Array([0]),
      encoder.encode(value),
    ]),
  );
}

/**
 * Rebuild a PNG from per-chunk decisions. `decisions` maps chunk
 * index to replacement chunk bytes, or null to drop; unlisted
 * chunks copy byte for byte in original order, so Edit only with
 * no edits reproduces the file exactly. `insertAfterIhdr` carries
 * a newly added eXIf chunk. An eXIf chunk that sat after IDAT in
 * the input (invalid placement) is moved before the first IDAT.
 */
export function rebuildPng(
  bytes: Uint8Array,
  decisions: ReadonlyMap<number, Uint8Array | null>,
  insertAfterIhdr: Uint8Array[] = [],
): Uint8Array {
  const chunks = parsePngChunks(bytes);
  const firstIdat = chunks.findIndex((chunk) => chunk.type === "IDAT");
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  chunks.forEach((chunk, index) => {
    if (index === firstIdat) {
      // A kept eXIf that sat after IDAT moves to before it.
      chunks.forEach((later, laterIndex) => {
        if (later.type !== "eXIf" || laterIndex < firstIdat) return;
        const decision = decisions.get(laterIndex);
        if (decision !== null) {
          parts.push(decision ?? bytes.subarray(later.start, later.end));
        }
      });
    }
    const decision = decisions.get(index);
    if (decision === null) return;
    if (chunk.type === "eXIf" && firstIdat >= 0 && index > firstIdat) return;
    parts.push(decision ?? bytes.subarray(chunk.start, chunk.end));
    if (index === 0) parts.push(...insertAfterIhdr);
  });
  return concatBytes(parts);
}
