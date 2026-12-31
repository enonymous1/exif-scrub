import { asciiAt, startsWithBytes } from "./bytes";

export type ImageFormat =
  | "jpeg"
  | "png"
  | "webp"
  | "gif"
  | "heic"
  | "avif"
  | "tiff"
  | "unknown";

/** What exif-scrub can do with each format. Labeled honestly in the UI. */
export type FormatSupport = "full" | "strip-only" | "read-only";

export function supportFor(format: ImageFormat): FormatSupport {
  if (format === "jpeg") return "full";
  if (format === "png" || format === "webp" || format === "gif") {
    return "strip-only";
  }
  return "read-only";
}

export const FORMAT_LABELS: Record<ImageFormat, string> = {
  jpeg: "JPEG",
  png: "PNG",
  webp: "WebP",
  gif: "GIF",
  heic: "HEIC/HEIF",
  avif: "AVIF",
  tiff: "TIFF",
  unknown: "Unknown",
};


const SUPPORT_ACTIONS: Record<FormatSupport, string> = {
  full: "view, edit, export",
  "strip-only": "view and strip",
  "read-only": "view only",
};

/**
 * Dropzone support pills, grouped by what actually works per format.
 * Derived from supportFor so the pills cannot promise more than the
 * tool delivers; seven identical pills would imply seven equal
 * outcomes. Guard-tested against supportFor for every format.
 */
export const SUPPORT_PILLS: Array<{
  support: FormatSupport;
  formats: ImageFormat[];
  text: string;
}> = (["full", "strip-only", "read-only"] as FormatSupport[]).map(
  (support) => {
    const formats = (
      ["jpeg", "png", "webp", "heic", "avif", "tiff", "gif"] as ImageFormat[]
    ).filter((format) => supportFor(format) === support);
    return {
      support,
      formats,
      text: `${formats.map((format) => FORMAT_LABELS[format]).join(", ")}: ${SUPPORT_ACTIONS[support]}`,
    };
  },
);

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
  if (
    startsWithBytes(bytes, [0x49, 0x49, 0x2a, 0x00]) ||
    startsWithBytes(bytes, [0x4d, 0x4d, 0x00, 0x2a])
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
    default:
      return "bin";
  }
}
