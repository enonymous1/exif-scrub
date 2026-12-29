/**
 * ExifReader adapter, lazy-loaded on first file read so the reader
 * (lean composable build, MPL-2.0) stays out of the initial bundle.
 * Same-origin chunk only; CSP script-src 'self' allows it and
 * connect-src 'none' still blocks every network request.
 */
import { createReader } from "exifreader/core";
import {
  avif,
  gif,
  heic,
  jpeg,
  png,
  tiff,
  webp,
} from "exifreader/formats";
import { exif, icc, iptc, xmp } from "exifreader/groups";
import { formatValue } from "./fields";
import type { ImageFormat } from "./format";

/**
 * Normalized reader output: namespace -> tag name -> display string.
 * Namespaces: exif, iptc, icc, xmp, ihdr (PNG header/text), gif.
 * File/JFIF/RIFF container groups are dropped so metadata-free files
 * stay in the no-metadata state instead of gaining phantom rows.
 */
export type ReaderOutput = Record<string, Record<string, string>> | undefined;

interface ReaderTag {
  value?: unknown;
  description?: string;
}

const reader = createReader({
  formats: [jpeg, png, webp, tiff, gif, heic, avif],
  groups: [exif, iptc, xmp, icc],
  // Browsers provide DOMParser; Node tests inject one via setup file.
  ...(typeof DOMParser !== "undefined"
    ? { domParser: new DOMParser() }
    : {}),
});

const PNG_NAME_MAP: Record<string, string> = {
  "Image Width": "ImageWidth",
  "Image Height": "ImageHeight",
  "Bit Depth": "BitDepth",
  "Color Type": "ColorType",
};

function tagDisplay(name: string, tag: ReaderTag): string {
  const description = formatValue(name, tag.description ?? "");
  if (name === "ExposureTime" && description && !description.endsWith(" s")) {
    return `${description} s`;
  }
  // EXIF dates arrive as "2026:01:02 03:04:05"; show ISO-style date.
  return description.replace(
    /^(\d{4}):(\d{2}):(\d{2})/,
    "$1-$2-$3",
  );
}

export async function parseWithReader(
  bytes: Uint8Array,
  format: ImageFormat,
): Promise<ReaderOutput> {
  let expanded: Record<string, Record<string, ReaderTag> | undefined>;
  try {
    void format;
    expanded = (await reader.load(bytes)) as typeof expanded;
  } catch {
    return undefined;
  }
  const output: Record<string, Record<string, string>> = {};
  for (const [group, tags] of Object.entries(expanded)) {
    if (!tags || group === "file" || group === "jfif" || group === "riff") {
      continue;
    }
    const namespace = group === "png" ? "ihdr" : group;
    const record: Record<string, string> = {};
    for (const [rawName, tag] of Object.entries(tags)) {
      if (rawName === "_raw" || rawName === "about") continue;
      if (!tag || typeof tag !== "object") continue;
      const name =
        namespace === "ihdr" ? (PNG_NAME_MAP[rawName] ?? rawName) : rawName;
      const display = tagDisplay(name, tag);
      if (display !== "") record[name] = display;
    }
    if (Object.keys(record).length > 0) output[namespace] = record;
  }
  return Object.keys(output).length > 0 ? output : undefined;
}

export function readerDisplayValue(
  output: ReaderOutput,
  name: string,
): string | null {
  const value = output?.exif?.[name];
  return value ? value : null;
}

