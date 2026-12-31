/**
 * Reading (ExifReader, lean composable build), export building (own
 * raw-entry EXIF writer), and
 * export verification.
 *
 * JPEG field list comes from the writer's raw-entry parse, so every
 * row shown is a tag that can actually be kept or deleted, unknown
 * tags included; display values prefer ExifReader's descriptions
 * when available. XMP/IPTC/ICC/comment segments are kept or
 * dropped as a whole, with their parsed fields shown as display-only
 * children.
 */
import { bytesEqual, formatBytes } from "./bytes";
import { tagName } from "./exif-tags";
import {
  asciiEntry,
  cloneParsedExif,
  decodeEntry,
  deleteEntry,
  emptyParsedExif,
  findEntry,
  gpsEntry,
  parseExifEntries,
  serializeExif,
  setEntry,
  type ParsedExif,
  type RawEntry,
} from "./exif-writer";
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
  segmentFieldId,
  textEditDefForKeyword,
  validateEdit,
  validateTextEdit,
  type ExtensionKind,
  type IfdName,
  type MetaField,
  type SegmentKind,
} from "./fields";
import {
  supportFor,
  type FormatSupport,
  type ImageFormat,
} from "./format";
import {
  gifImageBytes,
  parseGif,
  stripGifMetadata,
  type GifBlock,
} from "./gif";
import {
  exifPayloadOf,
  jpegScanBytes,
  parseJpeg,
  spliceJpeg,
} from "./jpeg";
import {
  assertWebpStructure,
  buildPngChunk,
  buildPngTextChunk,
  buildWebpChunk,
  inflatePngText,
  parsePngChunks,
  parsePngTextChunk,
  parseWebpChunks,
  pngChunkCrcValid,
  pngChunkRole,
  pngFrameCount,
  pngImageBytes,
  rebuildPng,
  rebuildWebp,
  webpChunkRole,
  webpImageBytes,
  webpInfo,
  type PngChunk,
  type WebpChunk,
} from "./pngwebp";

export interface LoadedMetadata {
  fields: MetaField[];
  warnings: string[];
  /**
   * Per-file capability: the format level, downgraded when this
   * file's structure cannot be rewritten safely (a malformed GIF
   * stays read-only with the reason, instead of the format label
   * overpromising). Phase 0 of the format coverage plan.
   */
  support: FormatSupport;
  supportReason: string | null;
  /** Raw-entry EXIF parse for JPEG/PNG/WebP (null when no EXIF block). */
  parsedExif: ParsedExif | null;
  unknownTags: Array<{ ifd: IfdName; tag: number }>;
}

type ReaderOutput = import("./reader").ReaderOutput;

let readerModule: typeof import("./reader") | null = null;
// ISOBMFF module, lazy-loaded only when an AVIF or HEIC file is
// read (bundle headroom is small), guard-tested.
let isobmffModule: typeof import("./isobmff") | null = null;
async function loadIsobmff(): Promise<typeof import("./isobmff")> {
  isobmffModule ??= await import("./isobmff");
  return isobmffModule;
}
async function parseWithReader(
  bytes: Uint8Array,
  format: ImageFormat,
): Promise<ReaderOutput> {
  readerModule ??= await import("./reader");
  return readerModule.parseWithReader(bytes, format);
}

function readerDisplayValue(
  output: ReaderOutput,
  name: string,
): string | null {
  const value = output?.exif?.[name];
  return value ? value : null;
}

function cleanUserComment(value: string): string {
  return value.replace(/^(ASCII|UNICODE|JIS)\0+/, "");
}

const POINTER_TAGS = new Set([34665, 34853, 40965]);
/** GPS ref tags folded into their coordinate/altitude fields. */
const FOLDED_GPS_TAGS: Record<number, number> = { 1: 2, 3: 4, 5: 6 };

function exifFields(
  parsed: ParsedExif,
  output: ReaderOutput,
): MetaField[] {
  const fields: MetaField[] = [];
  const ifds: IfdName[] = ["0th", "Exif", "GPS", "Interop"];
  for (const ifd of ifds) {
    for (const entry of parsed.ifds.get(ifd) ?? []) {
      const tag = entry.tag;
      if (ifd === "GPS" && tag in FOLDED_GPS_TAGS) continue;
      const name = tagName(ifd, tag);
      if (name === undefined) {
        // Unknown tag: unnamed, medium risk, but a real keepable field.
        // The raw-entry writer preserves it byte-for-byte when kept.
        fields.push({
          id: exifFieldId(ifd, tag),
          group: "Other metadata",
          name: `UnknownTag${tag}`,
          label: `Unknown ${ifd} tag ${tag} (0x${tag.toString(16).toUpperCase()})`,
          value: formatValue(`UnknownTag${tag}`, decodeEntry(entry)),
          risk: "medium",
          riskReason:
            "Unrecognized tag; its contents are unknown, so Share-safe removes it. Keep it and the writer preserves it byte-for-byte.",
          removal: { kind: "exif-tag", ifd, tag },
        });
        continue;
      }
      const rawValue = decodeEntry(entry);
      let value: string;
      if (ifd === "GPS" && (tag === 2 || tag === 4)) {
        const refEntry = findEntry(parsed, "GPS", tag === 2 ? 1 : 3);
        const ref = refEntry ? decodeEntry(refEntry) : undefined;
        const decimal = gpsToDecimal(rawValue, ref);
        value =
          decimal === null
            ? formatValue(name, rawValue)
            : `${decimal.toFixed(6)}\u00b0 (${formatValue(name, rawValue)} ${String(ref ?? "")})`;
      } else if (name === "UserComment" && typeof rawValue === "string") {
        value = cleanUserComment(rawValue);
      } else if (name === "MakerNote") {
        value = formatValue(name, rawValue);
      } else {
        value =
          readerDisplayValue(output, name) ?? formatValue(name, rawValue);
      }
      const sourceGroup = ifd === "GPS" ? "GPS" : ifd;
      const { risk, reason } = classifyField(name, groupFor(name, sourceGroup));
      const extraTags =
        ifd === "GPS"
          ? Object.entries(FOLDED_GPS_TAGS)
              .filter(([, owner]) => owner === tag)
              .map(([refTag]) => Number(refTag))
          : undefined;
      const field: MetaField = {
        id: exifFieldId(ifd, tag),
        group: groupFor(name, sourceGroup),
        name,
        label: labelFor(name),
        value,
        risk,
        riskReason: reason,
        removal: {
          kind: "exif-tag",
          ifd,
          tag,
          ...(extraTags && extraTags.length > 0 ? { extraTags } : {}),
        },
      };
      if (editableDefForKey(field.id)) field.editableKey = field.id;
      fields.push(field);
    }
  }

  const firstIfd = parsed.ifds.get("1st") ?? [];
  if (parsed.thumbnail !== null || firstIfd.length > 0) {
    const size = parsed.thumbnail ? parsed.thumbnail.length : 0;
    fields.push({
      id: "exif:thumbnail",
      group: "Thumbnail",
      name: "Thumbnail",
      label: "Embedded thumbnail",
      value: size > 0 ? `JPEG preview, ${formatBytes(size)}` : "Thumbnail IFD present",
      risk: "high",
      riskReason:
        "The embedded preview can show the photo before it was cropped or edited.",
      removal: { kind: "thumbnail" },
    });
  }
  return fields;
}

const SEGMENT_META: Record<
  SegmentKind,
  { label: string; group: string; name: string }
> = {
  xmp: { label: "XMP packet", group: "XMP", name: "XMPPacket" },
  iptc: { label: "IPTC / Photoshop block", group: "IPTC", name: "IPTCBlock" },
  icc: { label: "ICC color profile", group: "Color profile", name: "ICCProfile" },
  comment: { label: "JPEG comment", group: "Description & rights", name: "Comment" },
  "other-app": { label: "Other APP segments", group: "Other metadata", name: "OtherAppSegments" },
};

function childFields(
  output: ReaderOutput,
  namespaces: string[],
  group: string,
  parentId: string,
  cap: number,
): MetaField[] {
  if (!output) return [];
  const fields: MetaField[] = [];
  for (const namespace of namespaces) {
    const record = output[namespace];
    if (typeof record !== "object" || record === null) continue;
    for (const [name, value] of Object.entries(record)) {
      if (fields.length >= cap) return fields;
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
  }
  return fields;
}

/** Human-meaningful ICC children plus a summary row for the rest. */
function iccChildFields(output: ReaderOutput, parentId: string): MetaField[] {
  const all = childFields(output, ["icc"], "Color profile", parentId, 200);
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

function segmentFields(
  bytes: Uint8Array,
  output: ReaderOutput,
): MetaField[] {
  const segments = parseJpeg(bytes);
  const fields: MetaField[] = [];
  const kinds: SegmentKind[] = ["xmp", "iptc", "icc", "comment", "other-app"];

  for (const kind of kinds) {
    const matching = segments.filter((segment) => segment.kind === kind);
    if (matching.length === 0) continue;
    const totalBytes = matching.reduce(
      (sum, segment) => sum + (segment.end - segment.start),
      0,
    );
    const meta = SEGMENT_META[kind];
    const parentId = segmentFieldId(kind);
    let children: MetaField[] = [];
    if (kind === "xmp") children = childFields(output, ["xmp"], "XMP", parentId, 60);
    if (kind === "iptc") children = childFields(output, ["iptc"], "IPTC", parentId, 60);
    if (kind === "icc") children = iccChildFields(output, parentId);
    if (kind === "comment") {
      const text = matching
        .map((segment) =>
          new TextDecoder("utf-8", { fatal: false }).decode(
            bytes.subarray(segment.payloadStart, segment.payloadEnd),
          ),
        )
        .join(" / ");
      children = [
        {
          id: `${parentId}:text`,
          group: meta.group,
          name: "CommentText",
          label: "Comment text",
          value: text.length > 160 ? `${text.slice(0, 160)}…` : text,
          risk: "medium",
          riskReason: "Free-text comment stored in the file.",
          removal: { kind: "display" },
          parentId,
        },
      ];
    }
    const childRisk = children.some((child) => child.risk === "high")
      ? "high"
      : children.some((child) => child.risk === "medium")
        ? "medium"
        : null;
    const risk =
      kind === "icc"
        ? "low"
        : (childRisk ?? (kind === "xmp" || kind === "iptc" ? "medium" : "medium"));
    fields.push({
      id: parentId,
      group: meta.group,
      name: meta.name,
      label: meta.label,
      value: `${matching.length} segment${matching.length === 1 ? "" : "s"}, ${formatBytes(totalBytes)}; kept or removed as a whole`,
      risk,
      riskReason:
        kind === "icc"
          ? "Color profile; removing it can shift colors."
          : "Metadata block removed or kept as a whole; fields below show what is inside.",
      removal: { kind: "segment", segment: kind },
    });
    fields.push(...children);
  }
  return fields;
}

/** Display-only fields from a reader output (read-only formats). */
function displayFields(
  output: ReaderOutput,
  idPrefix: string,
): MetaField[] {
  if (!output) return [];
  const fields: MetaField[] = [];
  const groupByNamespace: Record<string, string> = {
    exif: "Other metadata",
    iptc: "IPTC",
    icc: "Color profile",
    ihdr: "File",
    gif: "File",
  };
  for (const [namespace, record] of Object.entries(output)) {
    const baseGroup = groupByNamespace[namespace] ?? "XMP";
    for (const [name, value] of Object.entries(record)) {
      if (
        name === "GPSLatitudeRef" ||
        name === "GPSLongitudeRef" ||
        name === "GPSAltitudeRef" ||
        name === "Exif IFD Pointer" ||
        name === "GPS Info IFD Pointer" ||
        name === "Interoperability IFD Pointer"
      ) {
        continue;
      }
      const group =
        namespace === "gif"
          ? "File"
          : namespace === "ihdr" &&
              ["ImageWidth", "ImageHeight", "BitDepth", "ColorType", "Compression", "Filter", "Interlace"].includes(name)
            ? "File"
            : groupFor(name, name.startsWith("GPS") ? "GPS" : baseGroup);
      const { risk, reason } = classifyField(name, group);
      fields.push({
        id: `${idPrefix}:${namespace}:${name}`,
        group,
        name,
        label: labelFor(name),
        value:
          name === "MakerNote"
            ? "(manufacturer-private data)"
            : name === "UserComment"
              ? cleanUserComment(value)
              : value,
        risk,
        riskReason: reason,
        removal: { kind: "display" },
      });
    }
  }
  return fields;
}

const GIF_EXTENSION_META: Record<
  ExtensionKind,
  { label: string; group: string; name: string; risk: MetaField["risk"]; reason: string }
> = {
  comment: {
    label: "GIF comment",
    group: "Description & rights",
    name: "GifComment",
    risk: "medium",
    reason: "Free-text comment stored in the file.",
  },
  "plain-text": {
    label: "GIF plain text",
    group: "Description & rights",
    name: "GifPlainText",
    risk: "medium",
    reason: "Free-text block stored in the file.",
  },
  xmp: {
    label: "XMP packet",
    group: "XMP",
    name: "GifXmpPacket",
    risk: "medium",
    reason:
      "XMP can repeat creator, location, and document history; removed as a whole.",
  },
  icc: {
    label: "ICC color profile",
    group: "Color profile",
    name: "GifIccProfile",
    risk: "low",
    reason: "Color profile; removing it can shift colors.",
  },
  "unknown-application": {
    label: "Unknown application extension",
    group: "Other metadata",
    name: "GifUnknownApplication",
    risk: "medium",
    reason:
      "Unrecognized application data; its contents are unknown, so the strip export removes it.",
  },
  "unknown-extension": {
    label: "Unknown extension block",
    group: "Other metadata",
    name: "GifUnknownExtension",
    risk: "medium",
    reason:
      "Unrecognized extension block; its contents are unknown, so the strip export removes it.",
  },
};

function gifText(payload: Uint8Array | undefined): string {
  if (!payload) return "";
  const text = new TextDecoder("utf-8", { fatal: false })
    .decode(payload)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim();
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

/**
 * GIF fields from our own block parse (ExifReader only reports the
 * version): one parent field per metadata extension kind, removed
 * as a whole like a JPEG segment, plus File facts for the
 * animation structure the strip export preserves.
 */
function gifFields(bytes: Uint8Array): MetaField[] {
  const info = parseGif(bytes);
  const fields: MetaField[] = [
    {
      id: "gif:file:dimensions",
      group: "File",
      name: "GifDimensions",
      label: "Dimensions",
      value: `${info.width} × ${info.height}`,
      risk: "low",
      riskReason: "Basic file facts.",
      removal: { kind: "display" },
    },
    {
      id: "gif:file:frames",
      group: "File",
      name: "GifFrameCount",
      label: "Frame count",
      value: String(info.frameCount),
      risk: "low",
      riskReason: "Basic file facts.",
      removal: { kind: "display" },
    },
  ];
  if (info.delaysCs.length > 0) {
    fields.push({
      id: "gif:file:delays",
      group: "File",
      name: "GifFrameDelays",
      label: "Frame delays",
      value: info.delaysCs.map((delay) => `${delay * 10} ms`).join(", "),
      risk: "low",
      riskReason: "Animation timing, preserved byte for byte on export.",
      removal: { kind: "display" },
    });
  }
  if (info.loopCount !== null) {
    fields.push({
      id: "gif:file:loop",
      group: "File",
      name: "GifLoopCount",
      label: "Loop count",
      value: info.loopCount === 0 ? "Forever" : String(info.loopCount),
      risk: "low",
      riskReason: "Animation looping, preserved byte for byte on export.",
      removal: { kind: "display" },
    });
  }
  const byKind = new Map<ExtensionKind, GifBlock[]>();
  for (const block of info.blocks) {
    if (block.kind !== "metadata" || !block.extension) continue;
    const list = byKind.get(block.extension) ?? [];
    list.push(block);
    byKind.set(block.extension, list);
  }
  for (const [kind, blocks] of byKind) {
    const meta = GIF_EXTENSION_META[kind];
    const totalBytes = blocks.reduce(
      (sum, block) => sum + (block.end - block.start),
      0,
    );
    let detail = `${blocks.length} block${blocks.length === 1 ? "" : "s"}, ${formatBytes(totalBytes)}; removed on export`;
    if (kind === "comment" || kind === "plain-text") {
      const text = blocks.map((block) => gifText(block.payload)).filter(Boolean).join(" / ");
      if (text) detail = text;
    }
    if (kind === "unknown-application") {
      const identifiers = [...new Set(blocks.map((block) => block.identifier ?? ""))]
        .filter(Boolean)
        .join(", ");
      if (identifiers) detail = `${identifiers}; ${detail}`;
    }
    if (kind === "unknown-extension") {
      const labels = [...new Set(blocks.map((block) => block.label ?? 0))]
        .map((label) => `0x${label.toString(16).toUpperCase().padStart(2, "0")}`)
        .join(", ");
      detail = `Label ${labels}; ${detail}`;
    }
    fields.push({
      id: `gif:extension:${kind}`,
      group: meta.group,
      name: meta.name,
      label: meta.label,
      value: detail,
      risk: meta.risk,
      riskReason: meta.reason,
      removal: { kind: "extension", extension: kind },
    });
  }
  return fields;
}

const PNG_COLOR_TYPES: Record<number, string> = {
  0: "Grayscale",
  2: "RGB",
  3: "Palette",
  4: "Grayscale with alpha",
  6: "RGB with alpha",
};

/**
 * PNG fields from our own chunk parse (v0.6.6 full support): EXIF
 * tags from the eXIf bare-TIFF block exactly like JPEG, one parent
 * field per text/tIME/iCCP/unknown ancillary chunk (duplicates
 * listed separately), XMP and ICC display children under their
 * parents, and File facts including the APNG frame count.
 * Structural and rendering chunks are never listed.
 */
async function pngFields(
  bytes: Uint8Array,
  output: ReaderOutput,
  warnings: string[],
): Promise<{
  fields: MetaField[];
  parsedExif: ParsedExif | null;
  unknownTags: LoadedMetadata["unknownTags"];
}> {
  const chunks = parsePngChunks(bytes);
  const fields: MetaField[] = [];
  let parsedExif: ParsedExif | null = null;
  const unknownTags: LoadedMetadata["unknownTags"] = [];
  const occurrences = new Map<string, number>();
  const seenSingletons = new Set<string>();
  const duplicateSingletons: string[] = [];
  const badCrc: string[] = [];

  const ihdr = chunks[0];
  if (ihdr && ihdr.type === "IHDR" && ihdr.dataEnd - ihdr.dataStart >= 10) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const fileFact = (name: string, label: string, value: string): MetaField => ({
      id: `png:file:${name}`,
      group: "File",
      name,
      label,
      value,
      risk: "low",
      riskReason: "Basic file facts.",
      removal: { kind: "display" },
    });
    fields.push(
      fileFact(
        "PngDimensions",
        "Dimensions",
        `${view.getUint32(ihdr.dataStart, false)} × ${view.getUint32(ihdr.dataStart + 4, false)}`,
      ),
      fileFact("PngBitDepth", "Bit depth", String(bytes[ihdr.dataStart + 8] ?? "")),
      fileFact(
        "PngColorType",
        "Color type",
        PNG_COLOR_TYPES[bytes[ihdr.dataStart + 9] ?? -1] ??
          String(bytes[ihdr.dataStart + 9] ?? ""),
      ),
    );
    const frames = pngFrameCount(bytes);
    if (frames !== null) {
      fields.push(fileFact("PngFrameCount", "Frame count", String(frames)));
    }
  }

  const chunkField = (
    chunk: PngChunk,
    index: number,
    identity: string,
    keyword: string | undefined,
  ): { id: string; removal: MetaField["removal"] } => {
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return {
      id: `png:chunk:${identity}:${occurrence}`,
      removal: {
        kind: "chunk",
        chunkType: chunk.type,
        index,
        identity,
        ...(keyword !== undefined ? { keyword } : {}),
      },
    };
  };

  for (const [index, chunk] of chunks.entries()) {
    const role = pngChunkRole(chunk.type);
    if (role === "structural") continue;
    if (!pngChunkCrcValid(bytes, chunk) && !badCrc.includes(chunk.type)) {
      badCrc.push(chunk.type);
    }
    // PNG allows one eXIf, tIME, and iCCP; extras are invalid and
    // are dropped on export, stated here instead of listed as
    // keepable fields the export would not honor.
    if (role === "exif" || role === "time" || role === "icc") {
      if (seenSingletons.has(chunk.type)) {
        duplicateSingletons.push(chunk.type);
        continue;
      }
      seenSingletons.add(chunk.type);
    }
    const size = formatBytes(chunk.dataEnd - chunk.dataStart);

    if (role === "exif") {
      try {
        parsedExif = parseExifEntries(
          bytes.subarray(chunk.dataStart, chunk.dataEnd),
        );
      } catch {
        warnings.push(
          "The eXIf chunk could not be parsed by the writer; it is listed as one high-risk field, kept byte-for-byte or removed whole.",
        );
        const { id, removal } = chunkField(chunk, index, "eXIf", undefined);
        fields.push({
          id,
          group: "Other metadata",
          name: "PngExifChunk",
          label: "PNG eXIf chunk (unparseable)",
          value: `${size}; kept or removed as a whole`,
          risk: "high",
          riskReason:
            "Unparseable EXIF block; its contents are unknown and may include location.",
          removal,
        });
        continue;
      }
      for (const ifd of ["0th", "Exif", "GPS", "Interop"] as IfdName[]) {
        for (const entry of parsedExif.ifds.get(ifd) ?? []) {
          if (tagName(ifd, entry.tag) === undefined) {
            unknownTags.push({ ifd, tag: entry.tag });
          }
        }
      }
      fields.push(...exifFields(parsedExif, output));
      continue;
    }

    if (role === "text") {
      const text = parsePngTextChunk(bytes, chunk);
      if (!text) {
        const { id, removal } = chunkField(
          chunk,
          index,
          `${chunk.type}:malformed`,
          undefined,
        );
        fields.push({
          id,
          group: "Other metadata",
          name: `PngChunk${chunk.type}`,
          label: `PNG ${chunk.type} chunk (malformed)`,
          value: `${size}; kept or removed as a whole`,
          risk: "medium",
          riskReason: "Malformed text chunk; its contents are unknown.",
          removal,
        });
        continue;
      }
      const identity = `${chunk.type}:${text.keyword}`;
      const { id, removal } = chunkField(chunk, index, identity, text.keyword);
      if (text.keyword === "XML:com.adobe.xmp") {
        const children = childFields(output, ["xmp"], "XMP", id, 60);
        const risk = children.some((child) => child.risk === "high")
          ? "high"
          : "medium";
        fields.push({
          id,
          group: "XMP",
          name: "XMPPacket",
          label: "XMP packet",
          value: `${chunk.type} chunk, ${size}; kept or removed as a whole`,
          risk,
          riskReason:
            "Metadata block removed or kept as a whole; fields below show what is inside.",
          removal,
        });
        fields.push(...children);
        continue;
      }
      let value = text.value;
      if (value === null) value = await inflatePngText(bytes, chunk);
      const display =
        value === null
          ? "(compressed text chunk; value not shown in this browser)"
          : value.length > 240
            ? `${value.slice(0, 240)}…`
            : value;
      const group = groupFor(text.keyword, "ihdr");
      const { risk, reason } = classifyField(text.keyword, group);
      const field: MetaField = {
        id,
        group,
        name: text.keyword,
        label: text.keyword,
        value: display,
        risk,
        riskReason: reason,
        removal,
      };
      if (
        textEditDefForKeyword(text.keyword) &&
        (chunk.type === "tEXt" || chunk.type === "iTXt")
      ) {
        field.editableKey = id;
      }
      fields.push(field);
      continue;
    }

    if (role === "time") {
      const { id, removal } = chunkField(chunk, index, "tIME", undefined);
      const d = bytes.subarray(chunk.dataStart, chunk.dataEnd);
      const view = new DataView(d.buffer, d.byteOffset, d.byteLength);
      const value =
        d.length >= 7
          ? `${view.getUint16(0, false)}-${String(d[2]).padStart(2, "0")}-${String(d[3]).padStart(2, "0")} ${String(d[4]).padStart(2, "0")}:${String(d[5]).padStart(2, "0")}:${String(d[6]).padStart(2, "0")} UTC`
          : size;
      fields.push({
        id,
        group: "Dates & software",
        name: "PngTime",
        label: "PNG modification time",
        value,
        risk: "medium",
        riskReason: "Exact timestamps reveal when you were somewhere.",
        removal,
      });
      continue;
    }

    if (role === "icc") {
      const { id, removal } = chunkField(chunk, index, "iCCP", undefined);
      const data = bytes.subarray(chunk.dataStart, chunk.dataEnd);
      const nul = data.indexOf(0);
      const profileName =
        nul > 0
          ? new TextDecoder("utf-8", { fatal: false }).decode(data.subarray(0, nul))
          : "";
      fields.push({
        id,
        group: "Color profile",
        name: "ICCProfile",
        label: "ICC color profile",
        value: `${profileName ? `${profileName}, ` : ""}${size}; kept or removed as a whole`,
        risk: "low",
        riskReason: "Color profile; removing it can shift colors.",
        removal,
      });
      fields.push(...iccChildFields(output, id));
      continue;
    }

    // Unknown ancillary chunk: listed, medium, byte-for-byte when
    // kept. Edit only is truly lossless on PNG, not strip in
    // disguise; Share-safe drops these.
    const { id, removal } = chunkField(chunk, index, chunk.type, undefined);
    fields.push({
      id,
      group: "Other metadata",
      name: `PngChunk${chunk.type}`,
      label:
        chunk.type === "caBX"
          ? "PNG caBX chunk (C2PA)"
          : `PNG ${chunk.type} chunk`,
      value: `${size}; kept byte-for-byte or removed as a whole`,
      risk: "medium",
      riskReason:
        "Unrecognized ancillary chunk; its contents are unknown, so Share-safe removes it. Keeping it copies it byte-for-byte.",
      removal,
    });
  }

  if (unknownTags.length > 0) {
    warnings.push(
      `${unknownTags.length} EXIF tag(s) are not recognized. They are listed as medium-risk fields; Share-safe removes them, and keeping one preserves it byte-for-byte.`,
    );
  }
  if (duplicateSingletons.length > 0) {
    warnings.push(
      `This PNG carries duplicate ${[...new Set(duplicateSingletons)].join(", ")} chunks, which the PNG spec does not allow. Export keeps the first and removes the duplicates.`,
    );
  }
  if (badCrc.length > 0) {
    warnings.push(
      `Chunk CRC check failed for: ${badCrc.join(", ")}. Kept chunks copy byte-for-byte, CRC included; rebuilt chunks get a fresh CRC.`,
    );
  }
  return { fields, parsedExif, unknownTags };
}

/**
 * WebP fields from our own chunk parse (v0.6.7 full support):
 * EXIF tags from the EXIF chunk bare-TIFF block exactly like
 * JPEG and PNG, XMP and ICCP parents with display children,
 * unknown chunks as medium-risk parents kept byte-for-byte under
 * Edit only, and File facts (canvas dimensions, animation frame
 * count and loop count). Structural chunks (VP8X, VP8/VP8L,
 * ALPH, ANIM, ANMF) are never listed.
 */
function webpFields(
  bytes: Uint8Array,
  output: ReaderOutput,
  warnings: string[],
): {
  fields: MetaField[];
  parsedExif: ParsedExif | null;
  unknownTags: LoadedMetadata["unknownTags"];
} {
  const chunks = parseWebpChunks(bytes);
  const info = webpInfo(bytes);
  const fields: MetaField[] = [];
  let parsedExif: ParsedExif | null = null;
  const unknownTags: LoadedMetadata["unknownTags"] = [];
  const occurrences = new Map<string, number>();
  const seenSingletons = new Set<string>();
  const duplicateSingletons: string[] = [];

  const fileFact = (name: string, label: string, value: string): MetaField => ({
    id: `webp:file:${name}`,
    group: "File",
    name,
    label,
    value,
    risk: "low",
    riskReason: "Basic file facts.",
    removal: { kind: "display" },
  });
  if (info.width !== null && info.height !== null) {
    fields.push(
      fileFact("WebpDimensions", "Dimensions", `${info.width} × ${info.height}`),
    );
  }
  if (info.animated) {
    fields.push(fileFact("WebpFrameCount", "Frame count", String(info.frameCount)));
    if (info.loopCount !== null) {
      fields.push(
        fileFact(
          "WebpLoopCount",
          "Loop count",
          info.loopCount === 0 ? "Forever" : String(info.loopCount),
        ),
      );
    }
  }

  const chunkField = (
    chunk: WebpChunk,
    index: number,
    identity: string,
  ): { id: string; removal: MetaField["removal"] } => {
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return {
      id: `webp:chunk:${identity}:${occurrence}`,
      removal: { kind: "chunk", chunkType: chunk.type, index, identity },
    };
  };

  for (const [index, chunk] of chunks.entries()) {
    const role = webpChunkRole(chunk.type);
    if (role === "structural") continue;
    // WebP allows one EXIF, XMP, and ICCP chunk; extras are
    // invalid and are dropped on export, stated here instead of
    // listed as keepable fields the export would not honor.
    if (role === "exif" || role === "xmp" || role === "icc") {
      if (seenSingletons.has(chunk.type)) {
        duplicateSingletons.push(chunk.type.trim());
        continue;
      }
      seenSingletons.add(chunk.type);
    }
    const size = formatBytes(chunk.dataEnd - chunk.dataStart);

    if (role === "exif") {
      try {
        parsedExif = parseExifEntries(
          bytes.subarray(chunk.dataStart, chunk.dataEnd),
        );
      } catch {
        warnings.push(
          "The EXIF chunk could not be parsed by the writer; it is listed as one high-risk field, kept byte-for-byte or removed whole.",
        );
        const { id, removal } = chunkField(chunk, index, "EXIF");
        fields.push({
          id,
          group: "Other metadata",
          name: "WebpExifChunk",
          label: "WebP EXIF chunk (unparseable)",
          value: `${size}; kept or removed as a whole`,
          risk: "high",
          riskReason:
            "Unparseable EXIF block; its contents are unknown and may include location.",
          removal,
        });
        continue;
      }
      for (const ifd of ["0th", "Exif", "GPS", "Interop"] as IfdName[]) {
        for (const entry of parsedExif.ifds.get(ifd) ?? []) {
          if (tagName(ifd, entry.tag) === undefined) {
            unknownTags.push({ ifd, tag: entry.tag });
          }
        }
      }
      fields.push(...exifFields(parsedExif, output));
      continue;
    }

    if (role === "xmp") {
      const { id, removal } = chunkField(chunk, index, "XMP");
      const children = childFields(output, ["xmp"], "XMP", id, 60);
      const risk = children.some((child) => child.risk === "high")
        ? "high"
        : "medium";
      fields.push({
        id,
        group: "XMP",
        name: "XMPPacket",
        label: "XMP packet",
        value: `XMP chunk, ${size}; kept or removed as a whole`,
        risk,
        riskReason:
          "Metadata block removed or kept as a whole; fields below show what is inside.",
        removal,
      });
      fields.push(...children);
      continue;
    }

    if (role === "icc") {
      const { id, removal } = chunkField(chunk, index, "ICCP");
      fields.push({
        id,
        group: "Color profile",
        name: "ICCProfile",
        label: "ICC color profile",
        value: `${size}; kept or removed as a whole`,
        risk: "low",
        riskReason: "Color profile; removing it can shift colors.",
        removal,
      });
      fields.push(...iccChildFields(output, id));
      continue;
    }

    // Unknown chunk: listed, medium, byte-for-byte when kept.
    // Edit only is truly lossless on WebP, not strip in disguise;
    // Share-safe drops these.
    const identity = chunk.type.trim() || chunk.type;
    const { id, removal } = chunkField(chunk, index, identity);
    const printable = /^[\x20-\x7e]+$/.test(identity);
    const typeHex = [...chunk.type]
      .map((char) => char.charCodeAt(0).toString(16).padStart(2, "0"))
      .join("");
    fields.push({
      id,
      group: "Other metadata",
      name: printable ? `WebpChunk${identity}` : "WebpChunkUnknown",
      label: printable
        ? `WebP ${identity} chunk`
        : `WebP chunk (type 0x${typeHex})`,
      value: `${size}; kept byte-for-byte or removed as a whole`,
      risk: "medium",
      riskReason:
        "Unrecognized chunk; its contents are unknown, so Share-safe removes it. Keeping it copies it byte-for-byte.",
      removal,
    });
  }

  if (unknownTags.length > 0) {
    warnings.push(
      `${unknownTags.length} EXIF tag(s) are not recognized. They are listed as medium-risk fields; Share-safe removes them, and keeping one preserves it byte-for-byte.`,
    );
  }
  if (duplicateSingletons.length > 0) {
    warnings.push(
      `This WebP carries duplicate ${[...new Set(duplicateSingletons)].join(", ")} chunks, which the WebP spec does not allow. Export keeps the first and removes the duplicates.`,
    );
  }
  if (
    info.flags !== null &&
    (info.flags & 0x3e) !== info.expectedFlags &&
    // Animated alpha rides inside frames, so a set alpha flag
    // with no ALPH chunk is expected there, not a lying header.
    !(info.animated && (info.flags & ~0x10 & 0x3e) === info.expectedFlags)
  ) {
    warnings.push(
      "The VP8X header flags do not match the chunks present. Export fixes the flags to match the chunks it emits.",
    );
  }
  if (
    !info.extended &&
    chunks.some((chunk) => ["EXIF", "XMP ", "ICCP", "ALPH"].includes(chunk.type))
  ) {
    warnings.push(
      "This simple WebP file carries metadata chunks without a VP8X header. Export adds a VP8X header so the flags can declare them.",
    );
  }
  if (!info.extended && info.width === null) {
    warnings.push(
      "Canvas dimensions could not be read from the image header, so metadata cannot be added to this simple WebP file (a VP8X header cannot be synthesized). Removing metadata still works.",
    );
  }
  return { fields, parsedExif, unknownTags };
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
function isobmffFields(
  bytes: Uint8Array,
  output: ReaderOutput,
  info: import("./isobmff").IsobmffInfo,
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
    if (!isobmffModule?.isobmffItemHasData(bytes, item)) continue;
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

export async function readMetadata(
  bytes: Uint8Array,
  format: ImageFormat,
): Promise<LoadedMetadata> {
  const warnings: string[] = [];

  if (format === "jpeg") {
    const output = await parseWithReader(bytes, format);
    let payload: Uint8Array | null = null;
    try {
      payload = exifPayloadOf(bytes);
    } catch {
      warnings.push("The JPEG segment structure is corrupt; the EXIF block could not be located.");
    }
    let parsedExif: ParsedExif | null = null;
    let unknownTags: LoadedMetadata["unknownTags"] = [];
    if (payload) {
      try {
        parsedExif = parseExifEntries(payload);
      } catch {
        warnings.push(
          "The EXIF block could not be parsed by the writer; export will remove it rather than rewrite it.",
        );
      }
      if (parsedExif) {
        for (const ifd of ["0th", "Exif", "GPS", "Interop"] as IfdName[]) {
          for (const entry of parsedExif.ifds.get(ifd) ?? []) {
            if (tagName(ifd, entry.tag) === undefined) {
              unknownTags.push({ ifd, tag: entry.tag });
            }
          }
        }
      }
      if (unknownTags.length > 0) {
        warnings.push(
          `${unknownTags.length} EXIF tag(s) are not recognized. They are listed as medium-risk fields; Share-safe removes them, and keeping one preserves it byte-for-byte.`,
        );
      }
    }
    let segments: MetaField[] = [];
    try {
      segments = segmentFields(bytes, output);
    } catch {
      warnings.push("The JPEG segment structure is corrupt; segment metadata could not be listed.");
    }
    const fields = [
      ...(parsedExif ? exifFields(parsedExif, output) : []),
      ...segments,
    ];
    return { fields, warnings, support: supportFor(format), supportReason: null, parsedExif, unknownTags };
  }

  if (format === "png") {
    const output = await parseWithReader(bytes, format);
    try {
      const chunks = parsePngChunks(bytes);
      const sane =
        chunks[0]?.type === "IHDR" &&
        chunks.some((chunk) => chunk.type === "IDAT") &&
        chunks[chunks.length - 1]?.type === "IEND";
      if (!sane) {
        throw new Error(
          "The PNG chunk structure is incomplete (missing IHDR, IDAT, or IEND).",
        );
      }
      const { fields, parsedExif, unknownTags } = await pngFields(
        bytes,
        output,
        warnings,
      );
      return { fields, warnings, support: supportFor(format), supportReason: null, parsedExif, unknownTags };
    } catch (error) {
      // Per-file downgrade, same as malformed GIF: viewable,
      // read-only with the reason, never a corrupt export.
      const reason =
        error instanceof Error
          ? error.message
          : "The PNG chunk structure could not be parsed.";
      warnings.push(`${reason} This file is read-only here.`);
      return {
        fields: displayFields(output, "png"),
        warnings,
        support: "read-only",
        supportReason: reason,
        parsedExif: null,
        unknownTags: [],
      };
    }
  }

  if (format === "webp") {
    const output = await parseWithReader(bytes, format);
    try {
      assertWebpStructure(bytes);
      const { fields, parsedExif, unknownTags } = webpFields(
        bytes,
        output,
        warnings,
      );
      return { fields, warnings, support: supportFor(format), supportReason: null, parsedExif, unknownTags };
    } catch (error) {
      // Per-file downgrade, same as malformed GIF and PNG:
      // viewable, read-only with the reason, never a corrupt export.
      const reason =
        error instanceof Error
          ? error.message
          : "The WebP chunk structure could not be parsed.";
      warnings.push(`${reason} This file is read-only here.`);
      return {
        fields: displayFields(output, "webp"),
        warnings,
        support: "read-only",
        supportReason: reason,
        parsedExif: null,
        unknownTags: [],
      };
    }
  }

  if (format === "gif") {
    const output = await parseWithReader(bytes, format);
    const readerFields = displayFields(output, "gif");
    try {
      const fields = [...readerFields, ...gifFields(bytes)];
      return { fields, warnings, support: supportFor(format), supportReason: null, parsedExif: null, unknownTags: [] };
    } catch (error) {
      // Per-file downgrade: a malformed GIF stays viewable but
      // read-only, with the parser's reason, never a corrupt export.
      const reason = error instanceof Error ? error.message : "The GIF block structure could not be parsed.";
      warnings.push(`${reason} This file is read-only here.`);
      return { fields: readerFields, warnings, support: "read-only", supportReason: reason, parsedExif: null, unknownTags: [] };
    }
  }

  if (format === "avif" || format === "heic") {
    const output = await parseWithReader(bytes, format);
    const isobmff = await loadIsobmff();
    try {
      const info = isobmff.parseIsobmff(bytes, format);
      const fields = isobmffFields(bytes, output, info, warnings, format);
      if (format === "heic") {
        warnings.push(
          "HEIC strip zeroes Exif, XMP, and thumbnail items in place. It is proven against libheif and a public iPhone-shaped sample, but opening the result on a real iPhone, in Safari, or in Windows Photos is unverified; keep your original until you have checked the cleaned copy on your device.",
        );
      }
      return { fields, warnings, support: supportFor(format), supportReason: null, parsedExif: null, unknownTags: [] };
    } catch (error) {
      // Per-file downgrade: sequences, fragmented files, and any
      // structure zeroing cannot prove safe stay viewable and
      // read-only with the reason, never a corrupt export.
      const reason =
        error instanceof Error
          ? error.message
          : `The ${format === "heic" ? "HEIC" : "AVIF"} item structure could not be parsed.`;
      warnings.push(`${reason} This file is read-only here.`);
      return {
        fields: displayFields(output, format),
        warnings,
        support: "read-only",
        supportReason: reason,
        parsedExif: null,
        unknownTags: [],
      };
    }
  }

  // TIFF / unknown: read-only display.
  const output = await parseWithReader(bytes, format);
  const fields = displayFields(output, format);
  return { fields, warnings, support: supportFor(format), supportReason: null, parsedExif: null, unknownTags: [] };
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

export interface ExportResult {
  bytes: Uint8Array;
  removedIds: string[];
  keptIds: string[];
  editedKeys: string[];
  exifRewritten: boolean;
}

/** Apply kept/removed EXIF fields plus whitelisted edits to a clone. */
function applyExifChanges(
  loaded: LoadedMetadata,
  keep: ReadonlySet<string>,
  exifEdits: Array<[string, string]>,
): ParsedExif {
  const parsed = loaded.parsedExif
    ? cloneParsedExif(loaded.parsedExif)
    : emptyParsedExif();
  for (const field of loaded.fields) {
    if (keep.has(field.id)) continue;
    if (field.removal.kind === "exif-tag") {
      deleteEntry(parsed, field.removal.ifd, field.removal.tag);
      for (const extra of field.removal.extraTags ?? []) {
        deleteEntry(parsed, field.removal.ifd, extra);
      }
    }
    if (field.removal.kind === "thumbnail") {
      parsed.ifds.set("1st", []);
      parsed.thumbnail = null;
    }
  }
  for (const [key, value] of exifEdits) {
    const def = editableDefForKey(key);
    if (!def) continue;
    // An edit to a field the user also deselected is ignored; the UI
    // auto-keeps on edit, so this only guards programmatic callers.
    const existing = loaded.fields.find((field) => field.id === key);
    if (existing && !keep.has(key)) continue;
    const trimmed = value.trim();
    if (def.kind === "latitude" || def.kind === "longitude") {
      const { rationals, ref } = decimalToGps(Number(trimmed), def.kind);
      setEntry(parsed, "GPS", gpsEntry(def.tag, rationals));
      setEntry(parsed, "GPS", asciiEntry(def.tag === 2 ? 1 : 3, ref));
    } else {
      setEntry(parsed, def.ifd, asciiEntry(def.tag, trimmed));
    }
  }
  return parsed;
}

export function buildExport(
  bytes: Uint8Array,
  format: ImageFormat,
  loaded: LoadedMetadata,
  keep: ReadonlySet<string>,
  edits: Record<string, string>,
): ExportResult {
  const fieldById = new Map(loaded.fields.map((field) => [field.id, field]));
  const exifEdits: Array<[string, string]> = [];
  const textEdits: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(edits)) {
    if (value.trim() === "") continue;
    const def = editableDefForKey(key);
    if (def) {
      const error = validateEdit(def, value);
      if (error) throw new Error(`${def.label}: ${error}`);
      exifEdits.push([key, value]);
      continue;
    }
    const field = fieldById.get(key);
    if (field?.removal.kind === "chunk" && field.editableKey === key) {
      const textDef = textEditDefForKeyword(field.removal.keyword);
      if (textDef) {
        const error = validateTextEdit(textDef, field.removal.chunkType, value);
        if (error) throw new Error(`${textDef.label}: ${error}`);
        textEdits.push([key, value]);
      }
    }
  }
  const editedKeys = [...exifEdits, ...textEdits].map(([key]) => key);

  if (format === "avif" || format === "heic") {
    const label = format === "heic" ? "HEIC" : "AVIF";
    if (loaded.support === "read-only") {
      throw new Error(
        loaded.supportReason ?? `${label} export is not supported (read-only).`,
      );
    }
    if (!isobmffModule) {
      throw new Error(
        `${label} module is not loaded; read the file before exporting.`,
      );
    }
    const out = isobmffModule.stripIsobmffMetadata(bytes, format);
    const isKept = keptPredicate(loaded.fields, keep, "strip-only");
    const meta = metadataFields(loaded.fields);
    const keptIds = meta.filter(isKept).map((field) => field.id);
    const removedIds = meta.filter((field) => !isKept(field)).map((field) => field.id);
    return { bytes: out, removedIds, keptIds, editedKeys: [], exifRewritten: false };
  }

  if (format === "tiff" || format === "unknown") {
    throw new Error(
      loaded.supportReason ??
        `${format.toUpperCase()} export is not supported (read-only).`,
    );
  }

  if (format === "gif") {
    if (loaded.support === "read-only") {
      throw new Error(
        loaded.supportReason ??
          `${format.toUpperCase()} export is not supported (read-only).`,
      );
    }
    const out = stripGifMetadata(bytes);
    // Same predicate and same metadata-only field set as the diff
    // line: File facts are not counted on either side.
    const isKept = keptPredicate(loaded.fields, keep, "strip-only");
    const meta = metadataFields(loaded.fields);
    const keptIds = meta.filter(isKept).map((field) => field.id);
    const removedIds = meta.filter((field) => !isKept(field)).map((field) => field.id);
    return { bytes: out, removedIds, keptIds, editedKeys: [], exifRewritten: false };
  }

  if (format === "webp") {
    if (loaded.support === "read-only") {
      throw new Error(
        loaded.supportReason ?? "WebP export is not supported (read-only).",
      );
    }
    const isKept = keptPredicate(loaded.fields, keep, "full");
    const meta = metadataFields(loaded.fields);
    const keptIds = meta.filter(isKept).map((field) => field.id);
    const removedIds = meta.filter((field) => !isKept(field)).map((field) => field.id);

    const chunks = parseWebpChunks(bytes);
    const decisions = new Map<number, Uint8Array | null>();
    // Duplicate singleton chunks (EXIF/XMP/ICCP) always go; the
    // read side warned about them and listed only the first.
    const seenSingletons = new Set<string>();
    let exifIndex = -1;
    chunks.forEach((chunk, index) => {
      const role = webpChunkRole(chunk.type);
      if (role !== "exif" && role !== "xmp" && role !== "icc") return;
      if (seenSingletons.has(chunk.type)) decisions.set(index, null);
      else {
        seenSingletons.add(chunk.type);
        if (role === "exif") exifIndex = index;
      }
    });

    for (const field of loaded.fields) {
      if (field.removal.kind !== "chunk") continue;
      if (!isKept(field)) decisions.set(field.removal.index, null);
    }

    const exifChanged =
      exifEdits.length > 0 ||
      loaded.fields.some(
        (field) =>
          (field.removal.kind === "exif-tag" ||
            field.removal.kind === "thumbnail") &&
          !isKept(field),
      );
    let insertExif: Uint8Array | null = null;
    let exifRewritten = false;
    if (exifChanged) {
      const unparseableKept = loaded.fields.some(
        (field) =>
          field.removal.kind === "chunk" &&
          field.removal.chunkType === "EXIF" &&
          isKept(field),
      );
      if (unparseableKept) {
        throw new Error(
          "The EXIF chunk could not be parsed, so EXIF edits cannot be applied while it is kept. Remove the EXIF chunk or clear the EXIF edits.",
        );
      }
      const parsed = applyExifChanges(loaded, keep, exifEdits);
      let bare: Uint8Array | null;
      try {
        bare = serializeExif(parsed, { bare: true, maxBytes: 0x7fffffff });
      } catch (error) {
        throw new Error(
          `Could not rebuild the EXIF block: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (bare === null) {
        if (exifIndex >= 0) decisions.set(exifIndex, null);
      } else if (exifIndex >= 0) {
        decisions.set(exifIndex, buildWebpChunk("EXIF", bare));
      } else {
        insertExif = buildWebpChunk("EXIF", bare);
      }
      exifRewritten = true;
    }

    return {
      bytes: rebuildWebp(bytes, decisions, insertExif),
      removedIds,
      keptIds,
      editedKeys,
      exifRewritten,
    };
  }

  if (format === "png") {
    if (loaded.support === "read-only") {
      throw new Error(
        loaded.supportReason ?? "PNG export is not supported (read-only).",
      );
    }
    const isKept = keptPredicate(loaded.fields, keep, "full");
    const meta = metadataFields(loaded.fields);
    const keptIds = meta.filter(isKept).map((field) => field.id);
    const removedIds = meta.filter((field) => !isKept(field)).map((field) => field.id);

    const chunks = parsePngChunks(bytes);
    const decisions = new Map<number, Uint8Array | null>();
    // Duplicate singleton chunks (eXIf/tIME/iCCP) always go; the
    // read side warned about them and listed only the first.
    const seenSingletons = new Set<string>();
    let exifIndex = -1;
    chunks.forEach((chunk, index) => {
      const role = pngChunkRole(chunk.type);
      if (role !== "exif" && role !== "time" && role !== "icc") return;
      if (seenSingletons.has(chunk.type)) decisions.set(index, null);
      else {
        seenSingletons.add(chunk.type);
        if (role === "exif") exifIndex = index;
      }
    });

    const textEditByKey = new Map(textEdits);
    for (const field of loaded.fields) {
      if (field.removal.kind !== "chunk") continue;
      if (!isKept(field)) {
        decisions.set(field.removal.index, null);
        continue;
      }
      const edit = textEditByKey.get(field.id);
      if (edit !== undefined && field.removal.keyword) {
        const original = chunks[field.removal.index];
        const parsedText = original
          ? parsePngTextChunk(bytes, original)
          : null;
        decisions.set(
          field.removal.index,
          buildPngTextChunk(
            field.removal.chunkType as "tEXt" | "iTXt",
            field.removal.keyword,
            edit.trim(),
            parsedText?.language ?? "",
            parsedText?.translatedKeyword ?? "",
          ),
        );
      }
    }

    const exifChanged =
      exifEdits.length > 0 ||
      loaded.fields.some(
        (field) =>
          (field.removal.kind === "exif-tag" ||
            field.removal.kind === "thumbnail") &&
          !isKept(field),
      );
    let insertAfterIhdr: Uint8Array[] = [];
    let exifRewritten = false;
    if (exifChanged) {
      const unparseableKept = loaded.fields.some(
        (field) =>
          field.removal.kind === "chunk" &&
          field.removal.chunkType === "eXIf" &&
          isKept(field),
      );
      if (unparseableKept) {
        throw new Error(
          "The eXIf chunk could not be parsed, so EXIF edits cannot be applied while it is kept. Remove the eXIf chunk or clear the EXIF edits.",
        );
      }
      const parsed = applyExifChanges(loaded, keep, exifEdits);
      let bare: Uint8Array | null;
      try {
        bare = serializeExif(parsed, { bare: true, maxBytes: 0x7fffffff });
      } catch (error) {
        throw new Error(
          `Could not rebuild the EXIF block: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (bare === null) {
        if (exifIndex >= 0) decisions.set(exifIndex, null);
      } else if (exifIndex >= 0) {
        decisions.set(exifIndex, buildPngChunk("eXIf", bare));
      } else {
        insertAfterIhdr = [buildPngChunk("eXIf", bare)];
      }
      exifRewritten = true;
    }

    return {
      bytes: rebuildPng(bytes, decisions, insertAfterIhdr),
      removedIds,
      keptIds,
      editedKeys,
      exifRewritten,
    };
  }

  if (format !== "jpeg") {
    throw new Error("Export is not supported for this format (read-only).");
  }

  const removedIds: string[] = [];
  const keptIds: string[] = [];
  const dropKinds = new Set<SegmentKind>();
  let exifChanged = exifEdits.length > 0;

  // One shared predicate with the diff line, group pills, mobile
  // bar, and JSON report, over metadata fields only, so the
  // verification counts always add up against the promised counts.
  const isKept = keptPredicate(loaded.fields, keep, "full");
  for (const field of metadataFields(loaded.fields)) {
    const kept = isKept(field);
    if (kept) keptIds.push(field.id);
    else removedIds.push(field.id);
    if (field.removal.kind === "display") continue;
    if (field.removal.kind === "segment" && !kept) {
      dropKinds.add(field.removal.segment);
    }
    if ((field.removal.kind === "exif-tag" || field.removal.kind === "thumbnail") && !kept) {
      exifChanged = true;
    }
  }

  let exifPayload: Uint8Array | null | undefined;
  let exifRewritten = false;
  if (!exifChanged) {
    exifPayload = undefined; // preserve original segment byte-for-byte
  } else if (!loaded.parsedExif && exifEdits.length === 0) {
    exifPayload = null;
    exifRewritten = true;
  } else {
    const parsed = applyExifChanges(loaded, keep, exifEdits);
    try {
      // Null when nothing remains: strip-all emits no EXIF segment.
      exifPayload = serializeExif(parsed);
    } catch (error) {
      throw new Error(
        `Could not rebuild the EXIF block: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    exifRewritten = true;
  }

  const out = spliceJpeg(bytes, { exifPayload, dropKinds });
  return {
    bytes: out,
    removedIds,
    keptIds,
    editedKeys: exifEdits.map(([key]) => key),
    exifRewritten,
  };
}

/* ------------------------------------------------------------------ */
/* Verification                                                        */
/* ------------------------------------------------------------------ */

export interface Verification {
  removedVerified: string[];
  removedStillPresent: string[];
  keptPresent: string[];
  keptMissing: string[];
  pixelIdentical: boolean;
  originalSize: number;
  exportedSize: number;
}

function imageBytesOf(bytes: Uint8Array, format: ImageFormat): Uint8Array {
  if (format === "jpeg") return jpegScanBytes(bytes);
  if (format === "png") return pngImageBytes(bytes);
  if (format === "webp") return webpImageBytes(bytes);
  if (format === "gif") return gifImageBytes(bytes);
  if ((format === "avif" || format === "heic") && isobmffModule) {
    return isobmffModule.isobmffImageBytes(bytes, format);
  }
  return bytes;
}

/**
 * Re-parse the exported bytes and prove the outcome: removed fields
 * are gone, kept fields are present, pixel data is byte-identical.
 */
export async function verifyExport(
  originalBytes: Uint8Array,
  exportedBytes: Uint8Array,
  format: ImageFormat,
  loaded: LoadedMetadata,
  result: ExportResult,
): Promise<Verification> {
  const reparsed = await readMetadata(exportedBytes, format);
  const presentIds = new Set(reparsed.fields.map((field) => field.id));
  const presentNames = new Set(
    reparsed.fields.map((field) => `${field.group}:${field.name}`),
  );
  const byId = new Map(loaded.fields.map((field) => [field.id, field]));

  const isPresent = (id: string): boolean => {
    if (presentIds.has(id)) return true;
    const field = byId.get(id);
    return field ? presentNames.has(`${field.group}:${field.name}`) : false;
  };

  // PNG/WebP chunk parents verify by identity count, not by id: with
  // duplicate keywords, removing one of two renumbers the survivor,
  // so presence is a multiset comparison per identity.
  const presentChunkCounts = new Map<string, number>();
  for (const field of reparsed.fields) {
    if (field.removal.kind === "chunk") {
      const identity = field.removal.identity;
      presentChunkCounts.set(identity, (presentChunkCounts.get(identity) ?? 0) + 1);
    }
  }
  const keptChunkCounts = new Map<string, number>();
  for (const id of result.keptIds) {
    const field = byId.get(id);
    if (field?.removal.kind === "chunk") {
      const identity = field.removal.identity;
      keptChunkCounts.set(identity, (keptChunkCounts.get(identity) ?? 0) + 1);
    }
  }
  const chunkAllocation = new Map<string, number>();
  const chunkPresent = (field: MetaField, keptSide: boolean): boolean => {
    if (field.removal.kind !== "chunk") return false;
    const identity = field.removal.identity;
    const present = presentChunkCounts.get(identity) ?? 0;
    const keptCount = keptChunkCounts.get(identity) ?? 0;
    // Kept side: the first `present` kept fields are present.
    // Removed side: still present only beyond the kept count.
    const budget = keptSide
      ? Math.min(present, keptCount)
      : Math.max(0, present - keptCount);
    const key = `${keptSide ? "kept" : "removed"}:${identity}`;
    const used = chunkAllocation.get(key) ?? 0;
    chunkAllocation.set(key, used + 1);
    return used < budget;
  };

  const removedVerified: string[] = [];
  const removedStillPresent: string[] = [];
  for (const id of result.removedIds) {
    const field = byId.get(id);
    if (!field) continue;
    const present =
      field.removal.kind === "chunk"
        ? chunkPresent(field, false)
        : isPresent(id);
    if (present) removedStillPresent.push(field.label);
    else removedVerified.push(field.label);
  }
  const keptPresent: string[] = [];
  const keptMissing: string[] = [];
  for (const id of result.keptIds) {
    const field = byId.get(id);
    if (!field) continue;
    const present =
      field.removal.kind === "chunk"
        ? chunkPresent(field, true)
        : isPresent(id);
    if (present) keptPresent.push(field.label);
    else keptMissing.push(field.label);
  }

  let pixelIdentical = bytesEqual(
    imageBytesOf(originalBytes, format),
    imageBytesOf(exportedBytes, format),
  );
  if (format === "avif" || format === "heic") {
    // In-place proof: same size, same extent layout (offsets did
    // not move), image extents byte-identical, metadata zeroed.
    const isobmff = await loadIsobmff();
    try {
      pixelIdentical =
        pixelIdentical &&
        originalBytes.length === exportedBytes.length &&
        isobmff.isobmffExtentSignature(originalBytes, format) ===
          isobmff.isobmffExtentSignature(exportedBytes, format) &&
        isobmff.isobmffMetadataZeroed(exportedBytes, format);
    } catch {
      pixelIdentical = false;
    }
  }

  return {
    removedVerified,
    removedStillPresent,
    keptPresent,
    keptMissing,
    pixelIdentical,
    originalSize: originalBytes.length,
    exportedSize: exportedBytes.length,
  };
}
