/**
 * JPEG container surgery: parse the marker segment stream, classify
 * metadata segments, and splice a rebuilt EXIF block in while copying
 * every other segment (including the compressed SOS scan) byte for
 * byte. The image is never re-encoded.
 */
import { asciiAt, concatBytes } from "./bytes";
import type { SegmentKind } from "./fields";

export type JpegSegmentKind =
  | "soi"
  | "exif"
  | "xmp"
  | "icc"
  | "iptc"
  | "comment"
  | "jfif"
  | "adobe"
  | "other-app"
  | "scan"
  | "other";

export interface JpegSegment {
  marker: number;
  kind: JpegSegmentKind;
  /** Byte range [start, end) including the 2-byte marker. */
  start: number;
  end: number;
  /** Payload range (after marker + length), for length-bearing segments. */
  payloadStart: number;
  payloadEnd: number;
}

/* Marker codes and payload identifiers the parser classifies by.
   Exported so the history anatomy detail panel and its guard
   tests read the same constants the parser uses, not copies. */
export const JPEG_MARKERS = {
  soi: 0xd8,
  app0: 0xe0,
  app1: 0xe1,
  app2: 0xe2,
  app13: 0xed,
  sos: 0xda,
  eoi: 0xd9,
} as const;

export const SEGMENT_IDENTIFIERS = {
  jfif: "JFIF\0",
  jfxx: "JFXX\0",
  exif: "Exif\0\0",
  xmp: "http://ns.adobe.com/xap/1.0/\0",
  xmpExtension: "http://ns.adobe.com/xmp/extension/\0",
  icc: "ICC_PROFILE\0",
  iptc: "Photoshop 3.0\0",
} as const;

const MARKER_SOS = JPEG_MARKERS.sos;
const MARKER_EOI = JPEG_MARKERS.eoi;

function classifyAppSegment(marker: number, bytes: Uint8Array, payloadStart: number): JpegSegmentKind {
  const head = asciiAt(bytes, payloadStart, 32);
  if (marker === JPEG_MARKERS.app1) {
    if (head.startsWith(SEGMENT_IDENTIFIERS.exif)) return "exif";
    if (head.startsWith(SEGMENT_IDENTIFIERS.xmp.slice(0, -1))) return "xmp";
    if (head.startsWith(SEGMENT_IDENTIFIERS.xmpExtension.slice(0, -1))) return "xmp";
    return "other-app";
  }
  if (marker === JPEG_MARKERS.app2 && head.startsWith(SEGMENT_IDENTIFIERS.icc)) return "icc";
  if (marker === JPEG_MARKERS.app13 && head.startsWith(SEGMENT_IDENTIFIERS.iptc)) return "iptc";
  if (marker === JPEG_MARKERS.app0 && (head.startsWith(SEGMENT_IDENTIFIERS.jfif) || head.startsWith(SEGMENT_IDENTIFIERS.jfxx))) return "jfif";
  if (marker === 0xee && head.startsWith("Adobe")) return "adobe";
  if (marker >= 0xe0 && marker <= 0xef) return "other-app";
  return "other";
}

/**
 * Parse a JPEG into segments. The final "scan" segment runs from the
 * SOS marker to end of file (compressed data + EOI); it is never
 * interpreted, only copied.
 */
export function parseJpeg(bytes: Uint8Array): JpegSegment[] {
  if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== JPEG_MARKERS.soi) {
    throw new Error("Not a JPEG file (missing SOI marker).");
  }
  const segments: JpegSegment[] = [
    { marker: JPEG_MARKERS.soi, kind: "soi", start: 0, end: 2, payloadStart: 2, payloadEnd: 2 },
  ];
  let pos = 2;
  while (pos + 1 < bytes.length) {
    // Markers may be preceded by fill 0xFF bytes.
    if (bytes[pos] !== 0xff) {
      throw new Error(`Corrupt JPEG: expected marker at byte ${pos}.`);
    }
    let markerPos = pos;
    while (markerPos + 1 < bytes.length && bytes[markerPos + 1] === 0xff) {
      markerPos += 1;
    }
    const marker = bytes[markerPos + 1] ?? 0;
    if (marker === MARKER_SOS) {
      segments.push({
        marker,
        kind: "scan",
        start: pos,
        end: bytes.length,
        payloadStart: pos,
        payloadEnd: bytes.length,
      });
      return segments;
    }
    if (marker === MARKER_EOI) {
      segments.push({
        marker,
        kind: "other",
        start: pos,
        end: markerPos + 2,
        payloadStart: markerPos + 2,
        payloadEnd: markerPos + 2,
      });
      return segments;
    }
    // Standalone markers (TEM, RST0-7) carry no length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      segments.push({
        marker,
        kind: "other",
        start: pos,
        end: markerPos + 2,
        payloadStart: markerPos + 2,
        payloadEnd: markerPos + 2,
      });
      pos = markerPos + 2;
      continue;
    }
    if (markerPos + 3 >= bytes.length) {
      throw new Error("Corrupt JPEG: truncated segment header.");
    }
    const length = ((bytes[markerPos + 2] ?? 0) << 8) | (bytes[markerPos + 3] ?? 0);
    if (length < 2 || markerPos + 2 + length > bytes.length) {
      throw new Error("Corrupt JPEG: segment length runs past end of file.");
    }
    const end = markerPos + 2 + length;
    const kind =
      marker === 0xfe
        ? "comment"
        : classifyAppSegment(marker, bytes, markerPos + 4);
    segments.push({
      marker,
      kind,
      start: pos,
      end,
      payloadStart: markerPos + 4,
      payloadEnd: end,
    });
    pos = end;
  }
  return segments;
}

/** The EXIF APP1 payload ("Exif\0\0" + TIFF), or null if absent. */
export function exifPayloadOf(bytes: Uint8Array): Uint8Array | null {
  const segment = parseJpeg(bytes).find((seg) => seg.kind === "exif");
  if (!segment) return null;
  return bytes.subarray(segment.payloadStart, segment.payloadEnd);
}

/** Compressed image data: SOS marker through end of file. */
export function jpegScanBytes(bytes: Uint8Array): Uint8Array {
  const segment = parseJpeg(bytes).find((seg) => seg.kind === "scan");
  if (!segment) throw new Error("JPEG has no image scan (SOS) segment.");
  return bytes.subarray(segment.start, segment.end);
}

export interface SpliceOptions {
  /**
   * Replacement EXIF payload ("Exif\0\0" + TIFF):
   *  - undefined: keep the original EXIF segment byte-for-byte
   *  - null: remove the EXIF segment entirely
   *  - bytes: replace (or insert) the EXIF segment
   */
  exifPayload?: Uint8Array | null | undefined;
  /** Metadata segment kinds to drop entirely. */
  dropKinds: ReadonlySet<SegmentKind>;
}

export function buildJpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const length = payload.length + 2;
  if (length > 0xffff) {
    throw new Error("Metadata block too large for a single JPEG segment (64 KB limit).");
  }
  const out = new Uint8Array(2 + length);
  out[0] = 0xff;
  out[1] = marker;
  out[2] = (length >> 8) & 0xff;
  out[3] = length & 0xff;
  out.set(payload, 4);
  return out;
}

/**
 * Rebuild a JPEG with a replaced/removed EXIF block and selected
 * metadata segments dropped. Everything else (JFIF header, Adobe
 * APP14, quantization/Huffman tables, the compressed scan) is copied
 * byte for byte.
 */
export function spliceJpeg(bytes: Uint8Array, options: SpliceOptions): Uint8Array {
  const segments = parseJpeg(bytes);
  const parts: Uint8Array[] = [];
  let exifPlaced = false;
  const newExif =
    options.exifPayload instanceof Uint8Array
      ? buildJpegSegment(JPEG_MARKERS.app1, options.exifPayload)
      : null;

  for (const segment of segments) {
    if (segment.kind === "exif") {
      if (options.exifPayload === undefined) {
        parts.push(bytes.subarray(segment.start, segment.end));
      } else if (newExif && !exifPlaced) {
        parts.push(newExif);
        exifPlaced = true;
      }
      // null (or a duplicate EXIF segment): dropped.
      continue;
    }
    if (
      (segment.kind === "xmp" ||
        segment.kind === "iptc" ||
        segment.kind === "icc" ||
        segment.kind === "comment" ||
        segment.kind === "other-app") &&
      options.dropKinds.has(segment.kind)
    ) {
      continue;
    }
    parts.push(bytes.subarray(segment.start, segment.end));
    // No original EXIF segment: insert the new one after SOI/JFIF.
    if (newExif && !exifPlaced && (segment.kind === "jfif" || segment.kind === "soi")) {
      // Prefer after JFIF when present; if the next segment is not JFIF,
      // the SOI branch places it immediately.
      const next = segments[segments.indexOf(segment) + 1];
      if (segment.kind === "jfif" || next?.kind !== "jfif") {
        parts.push(newExif);
        exifPlaced = true;
      }
    }
  }
  if (newExif && !exifPlaced) {
    // Degenerate file with no SOI/JFIF anchor (should not happen).
    parts.splice(1, 0, newExif);
  }
  return concatBytes(parts);
}

/* ------------------------------------------------------------------ */
/* EXIF IFD walk (for unknown-tag detection)                           */
/* ------------------------------------------------------------------ */

export interface IfdTagRef {
  ifd: "0th" | "Exif" | "GPS" | "Interop" | "1st";
  tag: number;
}

/**
 * List every tag present in an EXIF payload by walking the TIFF IFDs.
 * Used by tests to assert which tags a payload carries.
 */
export function listExifTags(payload: Uint8Array): IfdTagRef[] {
  const tiff = payload.subarray(6); // skip "Exif\0\0"
  if (tiff.length < 8) return [];
  const littleEndian = tiff[0] === 0x49 && tiff[1] === 0x49;
  const bigEndian = tiff[0] === 0x4d && tiff[1] === 0x4d;
  if (!littleEndian && !bigEndian) return [];
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const u16 = (offset: number) => view.getUint16(offset, littleEndian);
  const u32 = (offset: number) => view.getUint32(offset, littleEndian);

  const out: IfdTagRef[] = [];
  const visited = new Set<number>();

  function walk(ifd: IfdTagRef["ifd"], offset: number): Map<number, number> {
    const pointers = new Map<number, number>();
    if (offset <= 0 || offset + 2 > tiff.length || visited.has(offset)) {
      return pointers;
    }
    visited.add(offset);
    const count = u16(offset);
    for (let i = 0; i < count; i += 1) {
      const entry = offset + 2 + i * 12;
      if (entry + 12 > tiff.length) break;
      const tag = u16(entry);
      out.push({ ifd, tag });
      // Pointer tags hold a LONG offset in the value field.
      if (tag === 34665 || tag === 34853 || tag === 40965) {
        pointers.set(tag, u32(entry + 8));
      }
    }
    const nextOffsetPos = offset + 2 + count * 12;
    if (ifd === "0th" && nextOffsetPos + 4 <= tiff.length) {
      const firstIfd = u32(nextOffsetPos);
      if (firstIfd > 0) pointers.set(-1, firstIfd);
    }
    return pointers;
  }

  const zeroth = walk("0th", u32(4));
  const exifPtr = zeroth.get(34665);
  if (exifPtr) {
    const exif = walk("Exif", exifPtr);
    const interopPtr = exif.get(40965);
    if (interopPtr) walk("Interop", interopPtr);
  }
  const gpsPtr = zeroth.get(34853);
  if (gpsPtr) walk("GPS", gpsPtr);
  const firstPtr = zeroth.get(-1);
  if (firstPtr) walk("1st", firstPtr);
  return out;
}
