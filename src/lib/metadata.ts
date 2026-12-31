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
  validateEdit,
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
  parsePngChunks,
  parseWebpChunks,
  pngImageBytes,
  stripPngMetadata,
  stripWebpMetadata,
  webpImageBytes,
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
  /** Raw-entry EXIF parse for JPEG (null when no EXIF segment). */
  parsedExif: ParsedExif | null;
  unknownTags: Array<{ ifd: IfdName; tag: number }>;
}

type ReaderOutput = import("./reader").ReaderOutput;

let readerModule: typeof import("./reader") | null = null;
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

function jpegExifFields(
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
    if (kind === "icc") {
      // ICC profiles carry dozens of curve/matrix tags; show the
      // human-meaningful ones and summarize the rest.
      const all = childFields(output, ["icc"], "Color profile", parentId, 200);
      const interesting = all.filter((child) =>
        [
          "ICC Description",
          "ICC Copyright",
          "ICC Device Model Description",
          "ICC Device Manufacturer for Display",
          "ICC Viewing Conditions Description",
          "Technology",
          "Profile/Device class",
        ].includes(child.name),
      );
      children = interesting.slice(0, 8);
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
    }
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

/** Display-only fields from a reader output (PNG/WebP/read-only formats). */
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
      ...(parsedExif ? jpegExifFields(parsedExif, output) : []),
      ...segments,
    ];
    return { fields, warnings, support: supportFor(format), supportReason: null, parsedExif, unknownTags };
  }

  if (format === "png") {
    const output = await parseWithReader(bytes, format);
    const fields = displayFields(output, "png");
    const chunkTypes = parsePngChunks(bytes).map((chunk) => chunk.type);
    const metadataChunks = [...new Set(chunkTypes)].filter((type) =>
      ["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "caBX"].includes(type),
    );
    for (const type of metadataChunks) {
      fields.push({
        id: `png:chunk:${type}`,
        group: "Other metadata",
        name: `PngChunk${type}`,
        label: `PNG ${type} chunk`,
        value: "Removed on export",
        risk: type === "eXIf" ? "high" : "medium",
        riskReason: "Metadata chunk removed by the strip export.",
        removal: { kind: "display" },
      });
    }
    return { fields, warnings, support: supportFor(format), supportReason: null, parsedExif: null, unknownTags: [] };
  }

  if (format === "webp") {
    // ExifReader parses WebP EXIF and XMP natively; chunk rows below
    // name what the strip export removes.
    const output = await parseWithReader(bytes, format);
    const fields: MetaField[] = displayFields(output, "webp");
    const chunks = parseWebpChunks(bytes);
    const exifChunk = chunks.find((chunk) => chunk.type === "EXIF");
    if (exifChunk) {
      fields.push({
        id: "webp:chunk:EXIF",
        group: "Other metadata",
        name: "WebpExifChunk",
        label: "WebP EXIF chunk",
        value: `${formatBytes(exifChunk.dataEnd - exifChunk.dataStart)}; removed on export`,
        risk: "high",
        riskReason: "EXIF block removed by the strip export.",
        removal: { kind: "display" },
      });
    }
    if (chunks.some((chunk) => chunk.type === "XMP ")) {
      fields.push({
        id: "webp:chunk:XMP",
        group: "XMP",
        name: "WebpXmpChunk",
        label: "WebP XMP chunk",
        value: "Removed on export",
        risk: "medium",
        riskReason: "XMP block removed by the strip export.",
        removal: { kind: "display" },
      });
    }
    return { fields, warnings, support: supportFor(format), supportReason: null, parsedExif: null, unknownTags: [] };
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

  // HEIC / AVIF / TIFF / unknown: read-only display.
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

export function buildExport(
  bytes: Uint8Array,
  format: ImageFormat,
  loaded: LoadedMetadata,
  keep: ReadonlySet<string>,
  edits: Record<string, string>,
): ExportResult {
  const activeEdits = Object.entries(edits).filter(
    ([key, value]) => value.trim() !== "" && editableDefForKey(key),
  );
  for (const [key, value] of activeEdits) {
    const def = editableDefForKey(key);
    if (def) {
      const error = validateEdit(def, value);
      if (error) throw new Error(`${def.label}: ${error}`);
    }
  }

  if (format === "png" || format === "webp" || format === "gif") {
    if (loaded.support === "read-only") {
      throw new Error(
        loaded.supportReason ??
          `${format.toUpperCase()} export is not supported (read-only).`,
      );
    }
    const out =
      format === "png"
        ? stripPngMetadata(bytes)
        : format === "webp"
          ? stripWebpMetadata(bytes)
          : stripGifMetadata(bytes);
    // Same predicate and same metadata-only field set as the diff
    // line: File facts are not counted on either side.
    const isKept = keptPredicate(loaded.fields, keep, "strip-only");
    const meta = metadataFields(loaded.fields);
    const keptIds = meta.filter(isKept).map((field) => field.id);
    const removedIds = meta.filter((field) => !isKept(field)).map((field) => field.id);
    return { bytes: out, removedIds, keptIds, editedKeys: [], exifRewritten: false };
  }

  if (format !== "jpeg") {
    throw new Error(`${format.toUpperCase()} export is not supported (read-only).`);
  }

  const removedIds: string[] = [];
  const keptIds: string[] = [];
  const dropKinds = new Set<SegmentKind>();
  let exifChanged = activeEdits.length > 0;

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
  } else if (!loaded.parsedExif && activeEdits.length === 0) {
    exifPayload = null;
    exifRewritten = true;
  } else {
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
    for (const [key, value] of activeEdits) {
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
    editedKeys: activeEdits.map(([key]) => key),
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

  const removedVerified: string[] = [];
  const removedStillPresent: string[] = [];
  for (const id of result.removedIds) {
    const field = byId.get(id);
    if (!field) continue;
    if (isPresent(id)) removedStillPresent.push(field.label);
    else removedVerified.push(field.label);
  }
  const keptPresent: string[] = [];
  const keptMissing: string[] = [];
  for (const id of result.keptIds) {
    const field = byId.get(id);
    if (!field) continue;
    if (isPresent(id)) keptPresent.push(field.label);
    else keptMissing.push(field.label);
  }

  return {
    removedVerified,
    removedStillPresent,
    keptPresent,
    keptMissing,
    pixelIdentical: bytesEqual(
      imageBytesOf(originalBytes, format),
      imageBytesOf(exportedBytes, format),
    ),
    originalSize: originalBytes.length,
    exportedSize: exportedBytes.length,
  };
}
