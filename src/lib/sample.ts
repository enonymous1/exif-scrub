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

function drawScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const sky = ctx.createLinearGradient(0, 0, 0, height * 0.62);
  sky.addColorStop(0, "#4682c8");
  sky.addColorStop(1, "#a0c8e0");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height * 0.62);
  const ground = ctx.createLinearGradient(0, height * 0.62, 0, height);
  ground.addColorStop(0, "#5a8c4a");
  ground.addColorStop(1, "#3c6e34");
  ctx.fillStyle = ground;
  ctx.fillRect(0, height * 0.62, width, height * 0.38);
  ctx.fillStyle = "#fad66e";
  ctx.beginPath();
  ctx.arc(width * 0.78, height * 0.18, height * 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#4a5c78";
  ctx.beginPath();
  ctx.moveTo(0, height * 0.62);
  ctx.lineTo(width * 0.3, height * 0.3);
  ctx.lineTo(width * 0.55, height * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#384a66";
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

async function canvasJpegBytes(
  width: number,
  height: number,
  quality: number,
): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  drawScene(ctx, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
  if (!blob) throw new Error("Could not encode the sample photo.");
  return new Uint8Array(await blob.arrayBuffer());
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
    canvasJpegBytes(1200, 900, 0.92),
    canvasJpegBytes(160, 120, 0.8),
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
