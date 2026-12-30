/**
 * PNG and WebP metadata stripping by chunk removal. Image chunks are
 * copied byte for byte; nothing is re-encoded.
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
 * chunks, and APNG animation structure. Everything else (tEXt/zTXt/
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
  "iCCP",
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
