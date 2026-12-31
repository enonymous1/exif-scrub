/**
 * PNG chunk rebuild and WebP metadata stripping by chunk removal.
 * Image chunks are copied byte for byte; nothing is re-encoded.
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

// VP8X feature flags byte: ICC 0x20, Alpha 0x10, EXIF 0x08, XMP 0x04, Anim 0x02.
const VP8X_EXIF_FLAG = 0x08;
const VP8X_XMP_FLAG = 0x04;

/**
 * Drop EXIF and XMP chunks, clear their VP8X flags, and fix the RIFF
 * size. ICC profile and image chunks are preserved byte for byte.
 */
export function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
  const chunks = parseWebpChunks(bytes);
  const parts: Uint8Array[] = [];
  for (const chunk of chunks) {
    if (chunk.type === "EXIF" || chunk.type === "XMP ") continue;
    const raw = bytes.subarray(chunk.start, chunk.end);
    if (chunk.type === "VP8X" && raw.length > 8) {
      const fixed = new Uint8Array(raw);
      fixed[8] = (fixed[8] ?? 0) & ~VP8X_EXIF_FLAG & ~VP8X_XMP_FLAG;
      parts.push(fixed);
    } else {
      parts.push(raw);
    }
  }
  const body = concatBytes(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(bytes.subarray(0, 12), 0);
  out.set(body, 12);
  const view = new DataView(out.buffer);
  view.setUint32(4, out.length - 8, true);
  return out;
}

/** Image chunk payloads (VP8 / VP8L / animation frames). */
export function webpImageBytes(bytes: Uint8Array): Uint8Array {
  const chunks = parseWebpChunks(bytes).filter((chunk) =>
    ["VP8 ", "VP8L", "ANMF"].includes(chunk.type),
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
