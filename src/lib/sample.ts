/**
 * The fictional sample photo: drawn on a canvas in the browser, then
 * injected with obviously-fictional metadata (GPS at Null Island 0,0,
 * serial FICTIONAL-0001, artist "Sample Photographer") so the demo,
 * screenshots, and first-run experience never need a real photo.
 * Values mirror scripts/inject-fixture-exif.mjs (test fixture).
 */
import { concatBytes } from "./bytes";
import {
  asciiEntry,
  byteEntry,
  rationalEntry,
  serializeExif,
  shortEntry,
  undefinedEntry,
  type ParsedExif,
} from "./exif-writer";
import { buildJpegSegment, parseJpeg, spliceJpeg } from "./jpeg";
import { buildPngChunk, parsePngChunks } from "./pngwebp";

export type SampleVariant = "jpeg" | "png" | "heic";

const PALETTES: Record<
  SampleVariant,
  { sky: [string, string]; ground: [string, string]; sun: string; far: string; near: string }
> = {
  jpeg: {
    sky: ["#4682c8", "#a0c8e0"],
    ground: ["#5a8c4a", "#3c6e34"],
    sun: "#fad66e",
    far: "#4a5c78",
    near: "#384a66",
  },
  png: {
    sky: ["#5b4a8a", "#d98a68"],
    ground: ["#3e5c46", "#2c4434"],
    sun: "#f2a65a",
    far: "#4a4468",
    near: "#36304e",
  },
  // Matches the offline-generated HEIC scene
  // (scripts/make-heic-sample.py); the tile is a canvas drawing
  // of that scene, not a decode of the HEIC bytes.
  heic: {
    sky: ["#1f7a6d", "#a8d8c8"],
    ground: ["#3e6b4f", "#2c4a38"],
    sun: "#ffe08a",
    far: "#2f5d5a",
    near: "#1f4442",
  },
};

function drawScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  variant: SampleVariant = "jpeg",
): void {
  const palette = PALETTES[variant];
  const sky = ctx.createLinearGradient(0, 0, 0, height * 0.62);
  sky.addColorStop(0, palette.sky[0]);
  sky.addColorStop(1, palette.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height * 0.62);
  const ground = ctx.createLinearGradient(0, height * 0.62, 0, height);
  ground.addColorStop(0, palette.ground[0]);
  ground.addColorStop(1, palette.ground[1]);
  ctx.fillStyle = ground;
  ctx.fillRect(0, height * 0.62, width, height * 0.38);
  ctx.fillStyle = palette.sun;
  ctx.beginPath();
  ctx.arc(width * 0.78, height * 0.18, height * 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = palette.far;
  ctx.beginPath();
  ctx.moveTo(0, height * 0.62);
  ctx.lineTo(width * 0.3, height * 0.3);
  ctx.lineTo(width * 0.55, height * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = palette.near;
  ctx.beginPath();
  ctx.moveTo(width * 0.38, height * 0.62);
  ctx.lineTo(width * 0.68, height * 0.36);
  ctx.lineTo(width, height * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = `600 ${Math.round(height * 0.045)}px system-ui, sans-serif`;
  ctx.fillText("FICTIONAL SAMPLE", width * 0.03, height * 0.94);
}

async function canvasBytes(
  width: number,
  height: number,
  type: "image/jpeg" | "image/png",
  quality: number,
  variant: SampleVariant = "jpeg",
): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  drawScene(ctx, width, height, variant);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, quality),
  );
  if (!blob) throw new Error("Could not encode the sample photo.");
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Dropzone sample thumbnail: the same canvas scene the sample file
 * itself draws, so the preview is the actual sample, not stock
 * imagery. A data URL, so no network and no shipped asset.
 */
export function sampleThumbnailDataUrl(variant: SampleVariant): string | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 224;
    canvas.height = 168;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    drawScene(ctx, canvas.width, canvas.height, variant);
    return canvas.toDataURL("image/jpeg", 0.8);
  } catch {
    return null;
  }
}

const XMP_PACKET =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
  'xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/">' +
  "<dc:creator><rdf:Seq><rdf:li>Sample Photographer</rdf:li></rdf:Seq></dc:creator>" +
  "<photoshop:City>Sample City</photoshop:City><photoshop:Country>Fictionaland</photoshop:Country>" +
  "<xmp:CreateDate>2026-01-02T03:04:05</xmp:CreateDate></rdf:Description></rdf:RDF></x:xmpmeta>";

export async function makeSamplePhoto(): Promise<Uint8Array> {
  const [base, thumb] = await Promise.all([
    canvasBytes(1200, 900, "image/jpeg", 0.92),
    canvasBytes(160, 120, "image/jpeg", 0.8),
  ]);
  const encoder0 = new TextEncoder();
  const parsed: ParsedExif = {
    ifds: new Map([
      [
        "0th",
        [
          asciiEntry(271, "SampleCam"),
          asciiEntry(272, "SampleCam X100 (fictional)"),
          asciiEntry(305, "Sample Editor 1.0"),
          asciiEntry(315, "Sample Photographer"),
          asciiEntry(33432, "Copyright Sample Photographer (fictional)"),
          asciiEntry(270, "Fictional sample photo for exif-scrub"),
          asciiEntry(306, "2026:01:02 03:04:05"),
          shortEntry(274, 1),
          rationalEntry(282, [72, 1]),
          rationalEntry(283, [72, 1]),
          shortEntry(296, 2),
          asciiEntry(316, "Sample Workstation"),
        ],
      ],
      [
        "Exif",
        [
          asciiEntry(36867, "2026:01:02 03:04:05"),
          asciiEntry(36868, "2026:01:02 03:04:06"),
          rationalEntry(33434, [1, 125]),
          rationalEntry(33437, [28, 10]),
          shortEntry(34855, 200),
          rationalEntry(37386, [35, 1]),
          shortEntry(41989, 35),
          asciiEntry(42035, "SampleLens"),
          asciiEntry(42036, "SampleLens 35mm f/2.8 (fictional)"),
          asciiEntry(42033, "FICTIONAL-0001"),
          asciiEntry(42037, "FICTIONAL-LENS-0002"),
          asciiEntry(42032, "Sample Photographer"),
          asciiEntry(42016, "FICTIONAL-UNIQUE-ID-0001"),
          shortEntry(40962, 1200),
          shortEntry(40963, 900),
          shortEntry(40961, 1),
          shortEntry(41987, 0),
          shortEntry(37385, 0),
          shortEntry(37383, 5),
          shortEntry(34850, 3),
          undefinedEntry(37500, encoder0.encode("FICTIONAL-MAKERNOTE-DATA")),
          undefinedEntry(
            37510,
            concatBytes([
              encoder0.encode("ASCII"),
              new Uint8Array([0, 0, 0]),
              encoder0.encode("Fictional user comment"),
            ]),
          ),
        ],
      ],
      [
        "GPS",
        [
          byteEntry(0, [2, 3, 0, 0]),
          asciiEntry(1, "N"),
          rationalEntry(2, [[0, 1], [0, 1], [0, 1]]),
          asciiEntry(3, "E"),
          rationalEntry(4, [[0, 1], [0, 1], [0, 1]]),
          byteEntry(5, [0]),
          rationalEntry(6, [15, 1]),
          asciiEntry(29, "2026:01:02"),
          asciiEntry(16, "T"),
          rationalEntry(17, [90, 1]),
        ],
      ],
      [
        "1st",
        [
          shortEntry(259, 6),
          rationalEntry(282, [72, 1]),
          rationalEntry(283, [72, 1]),
          shortEntry(296, 2),
        ],
      ],
    ]),
    thumbnail: thumb,
  };
  const exifPayload = serializeExif(parsed);
  if (!exifPayload) throw new Error("Sample EXIF serialization failed.");
  const withExif = spliceJpeg(base, { exifPayload, dropKinds: new Set() });

  // Add an XMP packet and a JPEG comment after the EXIF segment so the
  // demo shows segment-level removal too.
  const encoder = new TextEncoder();
  const xmpSegment = buildJpegSegment(
    0xe1,
    concatBytes([
      encoder.encode("http://ns.adobe.com/xap/1.0/\0"),
      encoder.encode(XMP_PACKET),
    ]),
  );
  const commentSegment = buildJpegSegment(
    0xfe,
    encoder.encode("Fictional sample comment"),
  );
  const segments = parseJpeg(withExif);
  const exifSegment = segments.find((segment) => segment.kind === "exif");
  const insertAt = exifSegment ? exifSegment.end : 2;
  return concatBytes([
    withExif.subarray(0, insertAt),
    xmpSegment,
    commentSegment,
    withExif.subarray(insertAt),
  ]);
}

/**
 * The fictional PNG sample: same drawn scene at dusk, planted with
 * text chunks (author, software, creation time, and an AI prompt in
 * the "parameters" keyword generators write) plus an eXIf chunk with
 * artist and Null Island GPS, so the full PNG path has a demo
 * that shows what Share-safe removes and keeps. Chunk injection is pure and
 * guard-tested; only the canvas encode needs a browser.
 */
export const PNG_SAMPLE_TEXT: ReadonlyArray<readonly [string, string]> = [
  ["Author", "Sample Photographer"],
  ["Software", "Sample Generator 1.0 (fictional)"],
  ["Creation Time", "2026:01:02 03:04:05"],
  [
    "parameters",
    "fictional mountains at Null Island, sample prompt, Steps: 20, Seed: 0001",
  ],
];

export function injectPngSampleMetadata(base: Uint8Array): Uint8Array {
  const encoder = new TextEncoder();
  const textChunks = PNG_SAMPLE_TEXT.map(([keyword, value]) =>
    buildPngChunk(
      "tEXt",
      concatBytes([encoder.encode(keyword), new Uint8Array([0]), encoder.encode(value)]),
    ),
  );
  const exifPayload = serializeExif({
    ifds: new Map([
      [
        "0th",
        [
          asciiEntry(315, "Sample Photographer"),
          asciiEntry(305, "Sample Generator 1.0 (fictional)"),
          asciiEntry(306, "2026:01:02 03:04:05"),
        ],
      ],
      [
        "GPS",
        [
          byteEntry(0, [2, 3, 0, 0]),
          asciiEntry(1, "N"),
          rationalEntry(2, [[0, 1], [0, 1], [0, 1]]),
          asciiEntry(3, "E"),
          rationalEntry(4, [[0, 1], [0, 1], [0, 1]]),
        ],
      ],
    ]),
    thumbnail: null,
  }, { bare: true });
  if (!exifPayload) throw new Error("Sample PNG EXIF serialization failed.");
  const chunks = parsePngChunks(base);
  const ihdr = chunks[0];
  if (!ihdr || ihdr.type !== "IHDR") throw new Error("Sample PNG has no IHDR chunk.");
  return concatBytes([
    base.subarray(0, ihdr.end),
    ...textChunks,
    buildPngChunk("eXIf", exifPayload),
    base.subarray(ihdr.end),
  ]);
}

export async function makeSamplePng(): Promise<Uint8Array> {
  const base = await canvasBytes(1200, 900, "image/png", 0.92, "png");
  return injectPngSampleMetadata(base);
}
