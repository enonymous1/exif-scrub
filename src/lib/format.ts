import { asciiAt, startsWithBytes } from "./bytes";

export type ImageFormat =
  | "jpeg"
  | "png"
  | "webp"
  | "gif"
  | "heic"
  | "avif"
  | "tiff"
  | "mp4"
  | "mov"
  | "unknown";

/** What exif-scrub can do with each format. Labeled honestly in the UI. */
export type FormatSupport = "full" | "strip-only" | "read-only";

export function isVideoFormat(format: ImageFormat): boolean {
  return format === "mp4" || format === "mov";
}

export function supportFor(format: ImageFormat): FormatSupport {
  if (
    format === "jpeg" ||
    format === "png" ||
    format === "webp" ||
    format === "tiff"
  ) {
    return "full";
  }
  if (
    format === "gif" ||
    format === "avif" ||
    format === "heic" ||
    format === "mp4" ||
    format === "mov"
  ) {
    return "strip-only";
  }
  return "read-only";
}

/**
 * The seven photo formats, in catalog order. MP4/MOV is video,
 * not a photo format: it has no Formats card or timeline marker
 * and stays out of this list, while pills and the matrix cover
 * every format the tool reads via ALL_FORMAT_ORDER.
 */
export const FORMAT_ORDER: ImageFormat[] = [
  "jpeg", "png", "webp", "heic", "avif", "tiff", "gif",
];

export const ALL_FORMAT_ORDER: ImageFormat[] = [
  ...FORMAT_ORDER,
  "mp4",
  "mov",
];

export const FORMAT_LABELS: Record<ImageFormat, string> = {
  jpeg: "JPEG",
  png: "PNG",
  webp: "WebP",
  gif: "GIF",
  heic: "HEIC/HEIF",
  avif: "AVIF",
  tiff: "TIFF",
  mp4: "MP4",
  mov: "MOV",
  unknown: "Unknown",
};


export const SUPPORT_ACTIONS: Record<FormatSupport, string> = {
  full: "view, edit, export",
  "strip-only": "view and strip",
  "read-only": "view only",
};

/**
 * Dropzone support pills, grouped by what actually works per format.
 * Derived from supportFor so the pills cannot promise more than the
 * tool delivers; identical pills would imply equal outcomes.
 * Guard-tested against supportFor for every format, video
 * included.
 */
export const SUPPORT_PILLS: Array<{
  support: FormatSupport;
  formats: ImageFormat[];
  text: string;
}> = (["full", "strip-only", "read-only"] as FormatSupport[])
  .map((support) => {
    const formats = ALL_FORMAT_ORDER.filter(
      (format) => supportFor(format) === support,
    );
    return {
      support,
      formats,
      text: `${formats.map((format) => FORMAT_LABELS[format]).join(", ")}: ${SUPPORT_ACTIONS[support]}`,
    };
  })
  .filter((pill) => pill.formats.length > 0);

/**
 * Detect format from magic bytes, never from the file name or MIME type
 * (both lie, and pasted clipboard images often have neither).
 */
export function detectFormat(bytes: Uint8Array): ImageFormat {
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "png";
  }
  if (asciiAt(bytes, 0, 4) === "RIFF" && asciiAt(bytes, 8, 4) === "WEBP") {
    return "webp";
  }
  if (asciiAt(bytes, 0, 6) === "GIF87a" || asciiAt(bytes, 0, 6) === "GIF89a") {
    return "gif";
  }
  // Classic TIFF magic 42 and BigTIFF magic 43, both byte orders.
  // BigTIFF is labeled read-only per file in metadata.ts.
  if (
    startsWithBytes(bytes, [0x49, 0x49, 0x2a, 0x00]) ||
    startsWithBytes(bytes, [0x4d, 0x4d, 0x00, 0x2a]) ||
    startsWithBytes(bytes, [0x49, 0x49, 0x2b, 0x00]) ||
    startsWithBytes(bytes, [0x4d, 0x4d, 0x00, 0x2b])
  ) {
    return "tiff";
  }
  // ISO-BMFF family: bytes 4-7 are "ftyp", brand follows.
  if (asciiAt(bytes, 4, 4) === "ftyp") {
    const brand = asciiAt(bytes, 8, 4);
    if (["heic", "heix", "hevc", "heim", "heis", "hevm", "hevs", "mif1", "mif2", "msf1"].includes(brand)) {
      return "heic";
    }
    if (brand === "avif" || brand === "avis") return "avif";
    if (brand === "qt  ") return "mov";
    // MP4 major brands, packed 4 chars each (bundle headroom).
    const brands =
      "isomiso2iso3iso4iso5iso6iso8iso9avc1avc2avc3avc4mp41mp42" +
      "mp4vmp4aM4V M4VHM4VPM4A M4B M4P dashav01";
    const at = brands.indexOf(brand);
    if (at >= 0 && at % 4 === 0) return "mp4";
  }
  return "unknown";
}

export function extensionFor(format: ImageFormat): string {
  switch (format) {
    case "jpeg":
      return "jpg";
    case "png":
      return "png";
    case "webp":
      return "webp";
    case "gif":
      return "gif";
    case "heic":
      return "heic";
    case "avif":
      return "avif";
    case "tiff":
      return "tif";
    case "mp4":
      return "mp4";
    case "mov":
      return "mov";
    default:
      return "bin";
  }
}

/**
 * Format matrix rows (tool view), derived from supportFor so the
 * table cannot promise more than the tool delivers. The export
 * wording names the container unit that is removed or rebuilt;
 * the level itself always comes from supportFor. Guard-tested.
 */
const STRIP_EXPORT_TEXT: Partial<Record<ImageFormat, string>> = {
  gif: "Strip comment/XMP/application extensions",
  heic: "Zero Exif/XMP/thumbnail items in place",
  avif: "Zero Exif/XMP/thumbnail items in place",
  mp4: "Zero boxes/dates in place",
  mov: "Zero boxes/dates in place",
};

/** Blob MIME type for preview and download, by detected format. */
export function mimeTypeFor(format: ImageFormat): string {
  if (format === "mp4") return "video/mp4";
  if (format === "mov") return "video/quicktime";
  return `image/${format === "jpeg" ? "jpeg" : format}`;
}

export const MATRIX_ROWS = ALL_FORMAT_ORDER.map((format) => {
  const support = supportFor(format);
  return {
    format,
    label: FORMAT_LABELS[format],
    support,
    view:
      format === "webp"
        ? "Yes (EXIF + XMP)"
        : isVideoFormat(format)
          ? "Yes (video)"
          : "Yes",
    edit: support === "full" ? "Yes" : "No",
    exportText:
      support === "full"
        ? "Lossless, per-field"
        : support === "strip-only"
          ? (STRIP_EXPORT_TEXT[format] ?? "Strip all metadata")
          : "Read-only",
  };
});
