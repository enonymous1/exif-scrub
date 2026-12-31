/**
 * GIF metadata stripping by extension-block removal. Image
 * descriptors, LZW sub-blocks, graphic control extensions (frame
 * delay, disposal, transparency), and loop-count application
 * extensions are copied byte for byte; comment, plain-text, XMP,
 * ICC, and unknown application extensions are dropped. Nothing is
 * decoded or re-encoded, so animation timing cannot drift.
 */
import { asciiAt, concatBytes } from "./bytes";

export type GifExtensionKind =
  | "comment"
  | "plain-text"
  | "xmp"
  | "icc"
  | "unknown-application"
  | "unknown-extension";

export interface GifBlock {
  kind:
    | "header"
    | "image"
    | "graphic-control"
    | "loop"
    | "metadata"
    | "trailer";
  start: number;
  end: number;
  /** Extension label byte, for extension blocks. */
  label?: number;
  /** Metadata classification, for metadata blocks. */
  extension?: GifExtensionKind;
  /** Application identifier plus authentication code (11 bytes). */
  identifier?: string;
  /** Concatenated sub-block payload, identifier/grid header removed. */
  payload?: Uint8Array;
  /** Graphic control frame delay in hundredths of a second. */
  delayCs?: number;
  /** Loop count from a NETSCAPE/ANIMEXTS block; 0 means forever. */
  loopCount?: number;
}

export interface GifInfo {
  version: string;
  width: number;
  height: number;
  frameCount: number;
  delaysCs: number[];
  loopCount: number | null;
  blocks: GifBlock[];
}

const LOOP_IDENTIFIERS = new Set(["NETSCAPE2.0", "ANIMEXTS1.0"]);

function colorTableSize(packed: number): number {
  return packed & 0x80 ? 3 * 2 ** ((packed & 0x07) + 1) : 0;
}

interface SubBlocks {
  end: number;
  payloads: Uint8Array[];
}

function readSubBlocks(bytes: Uint8Array, pos: number): SubBlocks {
  const payloads: Uint8Array[] = [];
  let cursor = pos;
  for (;;) {
    if (cursor >= bytes.length) {
      throw new Error("Corrupt GIF: sub-block chain runs past end of file.");
    }
    const size = bytes[cursor] ?? 0;
    cursor += 1;
    if (size === 0) break;
    if (cursor + size > bytes.length) {
      throw new Error("Corrupt GIF: sub-block runs past end of file.");
    }
    payloads.push(bytes.subarray(cursor, cursor + size));
    cursor += size;
  }
  return { end: cursor, payloads };
}

function classifyApplication(identifier: string): GifExtensionKind | "loop" {
  if (LOOP_IDENTIFIERS.has(identifier)) return "loop";
  if (identifier === "XMP DataXMP") return "xmp";
  if (identifier === "ICCRGBG1012") return "icc";
  return "unknown-application";
}

/**
 * Parse the GIF block stream with bounds checks. Declared lengths
 * past end of file, unknown block introducers, a missing trailer,
 * trailing bytes after the trailer, and a file with no image
 * descriptor all refuse cleanly: the caller downgrades that file
 * to read-only with the reason instead of exporting a guess.
 */
export function parseGif(bytes: Uint8Array): GifInfo {
  const version = asciiAt(bytes, 0, 6);
  if (version !== "GIF87a" && version !== "GIF89a") {
    throw new Error("Not a GIF file (bad signature).");
  }
  if (bytes.length < 13) {
    throw new Error("Corrupt GIF: header is truncated.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  if (width === 0 || height === 0) {
    throw new Error("Corrupt GIF: logical screen size is zero.");
  }
  const headerEnd = 13 + colorTableSize(bytes[10] ?? 0);
  if (headerEnd > bytes.length) {
    throw new Error("Corrupt GIF: global color table runs past end of file.");
  }
  const blocks: GifBlock[] = [{ kind: "header", start: 0, end: headerEnd }];
  let pos = headerEnd;
  let frameCount = 0;
  const delaysCs: number[] = [];
  let loopCount: number | null = null;

  for (;;) {
    if (pos >= bytes.length) {
      throw new Error("Corrupt GIF: no trailer byte before end of file.");
    }
    const introducer = bytes[pos] ?? 0;
    if (introducer === 0x3b) {
      blocks.push({ kind: "trailer", start: pos, end: pos + 1 });
      pos += 1;
      break;
    }
    if (introducer === 0x2c) {
      // Image descriptor: 9 bytes, optional local color table,
      // LZW minimum code size, then data sub-blocks verbatim.
      if (pos + 10 > bytes.length) {
        throw new Error("Corrupt GIF: image descriptor is truncated.");
      }
      const dataStart = pos + 10 + colorTableSize(bytes[pos + 9] ?? 0);
      if (dataStart >= bytes.length) {
        throw new Error("Corrupt GIF: image data is truncated.");
      }
      const minCodeSize = bytes[dataStart] ?? 0;
      if (minCodeSize < 2 || minCodeSize > 8) {
        throw new Error("Corrupt GIF: LZW minimum code size is out of range.");
      }
      const sub = readSubBlocks(bytes, dataStart + 1);
      blocks.push({ kind: "image", start: pos, end: sub.end });
      frameCount += 1;
      pos = sub.end;
      continue;
    }
    if (introducer === 0x21) {
      if (pos + 2 > bytes.length) {
        throw new Error("Corrupt GIF: extension label is truncated.");
      }
      const label = bytes[pos + 1] ?? 0;
      const sub = readSubBlocks(bytes, pos + 2);
      const first = sub.payloads[0];
      if (label === 0xf9) {
        if (!first || first.length !== 4) {
          throw new Error("Corrupt GIF: graphic control block is not 4 bytes.");
        }
        const delayCs = (first[1] ?? 0) | ((first[2] ?? 0) << 8);
        delaysCs.push(delayCs);
        blocks.push({
          kind: "graphic-control",
          start: pos,
          end: sub.end,
          label,
          delayCs,
        });
      } else if (label === 0xfe) {
        blocks.push({
          kind: "metadata",
          start: pos,
          end: sub.end,
          label,
          extension: "comment",
          payload: concatBytes(sub.payloads),
        });
      } else if (label === 0x01) {
        if (!first || first.length !== 12) {
          throw new Error("Corrupt GIF: plain text grid header is not 12 bytes.");
        }
        blocks.push({
          kind: "metadata",
          start: pos,
          end: sub.end,
          label,
          extension: "plain-text",
          payload: concatBytes(sub.payloads.slice(1)),
        });
      } else if (label === 0xff) {
        if (!first || first.length !== 11) {
          throw new Error(
            "Corrupt GIF: application identifier is not 11 bytes.",
          );
        }
        const identifier = asciiAt(first, 0, 11);
        const payload = concatBytes(sub.payloads.slice(1));
        const classification = classifyApplication(identifier);
        if (classification === "loop") {
          const loopPayload = sub.payloads[1];
          const count =
            loopPayload && loopPayload.length >= 3 && loopPayload[0] === 1
              ? (loopPayload[1] ?? 0) | ((loopPayload[2] ?? 0) << 8)
              : null;
          if (count !== null) loopCount = count;
          blocks.push({
            kind: "loop",
            start: pos,
            end: sub.end,
            label,
            identifier,
            payload,
            ...(count !== null ? { loopCount: count } : {}),
          });
        } else {
          blocks.push({
            kind: "metadata",
            start: pos,
            end: sub.end,
            label,
            extension: classification,
            identifier,
            payload,
          });
        }
      } else {
        blocks.push({
          kind: "metadata",
          start: pos,
          end: sub.end,
          label,
          extension: "unknown-extension",
          payload: concatBytes(sub.payloads),
        });
      }
      pos = sub.end;
      continue;
    }
    throw new Error(
      `Corrupt GIF: unknown block introducer 0x${introducer
        .toString(16)
        .toUpperCase()} at byte ${pos}.`,
    );
  }

  if (pos !== bytes.length) {
    throw new Error("Corrupt GIF: bytes follow the trailer.");
  }
  if (frameCount === 0) {
    throw new Error("Corrupt GIF: no image descriptor found.");
  }
  return { version, width, height, frameCount, delaysCs, loopCount, blocks };
}

/** Drop metadata extension blocks; keep everything else verbatim. */
export function stripGifMetadata(bytes: Uint8Array): Uint8Array {
  const info = parseGif(bytes);
  return concatBytes(
    info.blocks
      .filter((block) => block.kind !== "metadata")
      .map((block) => bytes.subarray(block.start, block.end)),
  );
}

/**
 * Bytes that must not change: header (dimensions, global color
 * table), graphic control blocks (timing, disposal, transparency),
 * loop-count blocks, and image descriptors with their LZW
 * sub-blocks. The verification panel compares this before and
 * after, so animation preservation is proven, not assumed.
 */
export function gifImageBytes(bytes: Uint8Array): Uint8Array {
  const info = parseGif(bytes);
  return concatBytes(
    info.blocks
      .filter((block) => block.kind !== "metadata" && block.kind !== "trailer")
      .map((block) => bytes.subarray(block.start, block.end)),
  );
}
