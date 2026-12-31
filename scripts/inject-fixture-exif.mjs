#!/usr/bin/env node
/**
 * Inject fictional metadata into the synthetic fixtures:
 *  - tests/fixtures/sample.jpg  EXIF (GPS at Null Island 0,0, fictional
 *    serials, artist, exposure) + XMP packet + JPEG comment + thumbnail
 *  - tests/fixtures/sample.webp EXIF + XMP + ICCP + unknown chunks
 *    (VP8X flags fixed up)
 *  - tests/fixtures/sample-animated.webp EXIF + XMP after the frames
 *  - tests/fixtures/sample.png  eXIf (bare TIFF), tIME, iCCP, and an
 *    unknown ancillary chunk before IDAT
 *  - tests/fixtures/sample-apng.png Author text + eXIf before IDAT
 *
 * Every value is obviously fictional. Run via: npm run fixtures
 */
import { readFileSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// The in-repo writer is TypeScript; Node >= 22.18 strips types on
// import, which is all this dev-only fixture script needs.
import {
  asciiEntry,
  byteEntry,
  rationalEntry,
  serializeExif,
  shortEntry,
  undefinedEntry,
} from "../src/lib/exif-writer.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = join(ROOT, "tests", "fixtures");

/** Fictional EXIF payload bytes; thumbnail is a Uint8Array or null. */
export function fictionalExifPayload(thumbnail) {
  const encoder = new TextEncoder();
  const parsed = {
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
          shortEntry(40962, 800),
          shortEntry(40963, 600),
          shortEntry(40961, 1),
          shortEntry(41987, 0),
          shortEntry(37385, 0),
          shortEntry(37383, 5),
          shortEntry(34850, 3),
          undefinedEntry(37500, encoder.encode("FICTIONAL-MAKERNOTE-DATA")),
          undefinedEntry(
            37510,
            Buffer.concat([
              Buffer.from("ASCII"),
              Buffer.from([0, 0, 0]),
              Buffer.from("Fictional user comment"),
            ]),
          ),
        ],
      ],
      [
        "GPS",
        [
          byteEntry(0, [2, 3, 0, 0]),
          // Null Island (0, 0 in the Atlantic): obviously fictional.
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
    thumbnail,
  };
  const payload = serializeExif(parsed);
  if (!payload) throw new Error("fixture EXIF serialization failed");
  return Buffer.from(payload);
}

const XMP_PACKET = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><dc:creator><rdf:Seq><rdf:li>Sample Photographer</rdf:li></rdf:Seq></dc:creator><photoshop:City>Sample City</photoshop:City><photoshop:Country>Fictionaland</photoshop:Country><xmp:CreateDate>2026-01-02T03:04:05</xmp:CreateDate></rdf:Description></rdf:RDF></x:xmpmeta>`;

function jpegSegment(marker, payload) {
  const length = payload.length + 2;
  const out = Buffer.alloc(2 + length);
  out[0] = 0xff;
  out[1] = marker;
  out.writeUInt16BE(length, 2);
  payload.copy(out, 4);
  return out;
}

/** Insert segments right after SOI + JFIF APP0. */
function insertAfterApp0(jpeg, segments) {
  let pos = 2;
  if (jpeg[pos] === 0xff && jpeg[pos + 1] === 0xe0) {
    pos += 2 + jpeg.readUInt16BE(pos + 2);
  }
  return Buffer.concat([jpeg.subarray(0, pos), ...segments, jpeg.subarray(pos)]);
}

function makeSampleJpeg() {
  const base = readFileSync(join(FIXTURES, "sample-base.jpg"));
  const thumb = readFileSync(join(FIXTURES, "sample-thumb.jpg"));
  const withExif = insertAfterApp0(base, [
    jpegSegment(0xe1, fictionalExifPayload(thumb)),
  ]);
  const xmp = jpegSegment(
    0xe1,
    Buffer.concat([
      Buffer.from("http://ns.adobe.com/xap/1.0/\0", "ascii"),
      Buffer.from(XMP_PACKET, "utf8"),
    ]),
  );
  const comment = jpegSegment(0xfe, Buffer.from("Fictional sample comment", "ascii"));
  const out = insertAfterApp0(withExif, [xmp, comment]);
  writeFileSync(join(FIXTURES, "sample.jpg"), out);
  console.log(`sample.jpg ${out.length} B`);
}

function buildWebpChunk(type, data) {
  const payload = Buffer.from(data);
  const out = Buffer.alloc(8 + payload.length + (payload.length % 2));
  out.write(type, 0, "ascii");
  out.writeUInt32LE(payload.length, 4);
  payload.copy(out, 8);
  return out;
}

function parseWebpChunks(webp) {
  const chunks = [];
  let pos = 12;
  while (pos + 8 <= webp.length) {
    const length = webp.readUInt32LE(pos + 4);
    const end = Math.min(pos + 8 + length + (length % 2), webp.length);
    chunks.push({
      type: webp.toString("ascii", pos, pos + 4),
      start: pos,
      end,
      raw: webp.subarray(pos, end),
    });
    pos = end;
  }
  return chunks;
}

function assembleWebp(chunkBuffers) {
  const body = Buffer.concat(chunkBuffers);
  const out = Buffer.alloc(12 + body.length);
  out.write("RIFF", 0, "ascii");
  out.writeUInt32LE(out.length - 8, 4);
  out.write("WEBP", 8, "ascii");
  body.copy(out, 12);
  return out;
}

function makeSampleWebp() {
  const base = readFileSync(join(FIXTURES, "sample-base.webp"));
  const exifPayload = fictionalExifPayload(null).subarray(6);
  const chunks = parseWebpChunks(base);
  const image = chunks.find((c) => c.type === "VP8 " || c.type === "VP8L");
  if (!image) throw new Error("base webp has no image chunk");
  // Extended sample (v0.6.7 full support): VP8X with ICC, EXIF,
  // and XMP flags, an ICCP profile before the image, EXIF and XMP
  // after it, and an unknown chunk with an odd-length payload so
  // padding is exercised. Dimensions are 400x300 by construction
  // (make-fixtures.py).
  const vp8xData = Buffer.alloc(10);
  vp8xData[0] = 0x20 | 0x08 | 0x04; // ICC + EXIF + XMP
  vp8xData.writeUIntLE(400 - 1, 4, 3);
  vp8xData.writeUIntLE(300 - 1, 7, 3);
  // Minimal fictional ICC profile: 128-byte header, no tags.
  const profile = Buffer.alloc(132);
  profile.writeUInt32BE(132, 0);
  profile.write("acsp", 36, "ascii");
  const out = assembleWebp([
    buildWebpChunk("VP8X", vp8xData),
    buildWebpChunk("ICCP", profile),
    image.raw,
    buildWebpChunk("EXIF", exifPayload),
    buildWebpChunk("XMP ", Buffer.from(XMP_PACKET, "utf8")),
    buildWebpChunk(
      "zzzz",
      Buffer.from("Fictional private chunk payload", "ascii"),
    ),
  ]);
  writeFileSync(join(FIXTURES, "sample.webp"), out);
  console.log(`sample.webp ${out.length} B`);
}

function makeAnimatedWebp() {
  const base = readFileSync(join(FIXTURES, "sample-animated.webp"));
  const exifPayload = fictionalExifPayload(null).subarray(6);
  const chunks = parseWebpChunks(base);
  const vp8x = chunks.find((c) => c.type === "VP8X");
  if (!vp8x) throw new Error("animated webp has no VP8X chunk");
  const fixedVp8x = Buffer.from(vp8x.raw);
  fixedVp8x[8] |= 0x08 | 0x04; // EXIF + XMP, animation flag already set
  const out = assembleWebp([
    ...chunks.map((chunk) => (chunk === vp8x ? fixedVp8x : chunk.raw)),
    buildWebpChunk("EXIF", exifPayload),
    buildWebpChunk("XMP ", Buffer.from(XMP_PACKET, "utf8")),
  ]);
  writeFileSync(join(FIXTURES, "sample-animated.webp"), out);
  console.log(`sample-animated.webp ${out.length} B`);
}

/* Local PNG chunk helpers: pngwebp.ts imports extensionless paths
   Node type-stripping cannot resolve, so the fixture script keeps
   its own minimal builder (CRC via node:zlib). */
function buildPngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)) >>> 0, 8 + data.length);
  return out;
}

function parsePngChunks(png) {
  const chunks = [];
  let pos = 8;
  while (pos + 8 <= png.length) {
    const length = png.readUInt32BE(pos);
    const type = png.toString("ascii", pos + 4, pos + 8);
    chunks.push({ type, start: pos, end: pos + 12 + length });
    pos += 12 + length;
    if (type === "IEND") break;
  }
  return chunks;
}

/** Small fictional EXIF for PNG eXIf: identity + GPS + low-risk exposure. */
function fictionalPngExif() {
  const parsed = {
    ifds: new Map([
      [
        "0th",
        [
          asciiEntry(271, "SampleCam"),
          asciiEntry(315, "Sample Photographer"),
          asciiEntry(306, "2026:01:02 03:04:05"),
          shortEntry(274, 1),
        ],
      ],
      [
        "Exif",
        [
          asciiEntry(36867, "2026:01:02 03:04:05"),
          rationalEntry(33434, [1, 125]),
          rationalEntry(33437, [28, 10]),
          shortEntry(34855, 200),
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
  };
  // PNG eXIf holds bare TIFF, no "Exif\0\0" prefix.
  const payload = serializeExif(parsed, { bare: true });
  if (!payload) throw new Error("fixture PNG EXIF serialization failed");
  return payload;
}

function insertBeforeIdat(png, planted) {
  const chunks = parsePngChunks(png);
  const idat = chunks.find((chunk) => chunk.type === "IDAT");
  if (!idat) throw new Error("PNG fixture has no IDAT chunk");
  return Buffer.concat([
    png.subarray(0, idat.start),
    ...planted.map((chunk) => Buffer.from(chunk)),
    png.subarray(idat.start),
  ]);
}

function makeSamplePng() {
  const base = readFileSync(join(FIXTURES, "sample.png"));
  const encoder = new TextEncoder();
  // Minimal fictional ICC profile: 128-byte header, no tags.
  const profile = Buffer.alloc(132);
  profile.writeUInt32BE(132, 0);
  profile.write("acsp", 36, "ascii");
  const iccp = buildPngChunk(
    "iCCP",
    Buffer.concat([
      Buffer.from("Fictional sRGB\0\0", "latin1"),
      deflateSync(profile),
    ]),
  );
  const time = buildPngChunk(
    "tIME",
    new Uint8Array([0x07, 0xea, 1, 2, 3, 4, 5]),
  );
  const unknown = buildPngChunk(
    "prVt",
    encoder.encode("Fictional private chunk payload"),
  );
  const out = insertBeforeIdat(base, [
    buildPngChunk("eXIf", fictionalPngExif()),
    iccp,
    time,
    unknown,
  ]);
  writeFileSync(join(FIXTURES, "sample.png"), out);
  console.log(`sample.png ${out.length} B`);
}

function makeSampleApng() {
  const base = readFileSync(join(FIXTURES, "sample-apng.png"));
  const encoder = new TextEncoder();
  const author = buildPngChunk(
    "tEXt",
    Buffer.concat([
      Buffer.from("Author\0", "latin1"),
      encoder.encode("Sample Photographer"),
    ]),
  );
  const out = insertBeforeIdat(base, [
    author,
    buildPngChunk("eXIf", fictionalPngExif()),
  ]);
  writeFileSync(join(FIXTURES, "sample-apng.png"), out);
  console.log(`sample-apng.png ${out.length} B`);
}

makeSampleJpeg();
makeSampleWebp();
makeAnimatedWebp();
makeSamplePng();
makeSampleApng();
