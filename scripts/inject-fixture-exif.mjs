#!/usr/bin/env node
/**
 * Inject fictional metadata into the synthetic fixtures:
 *  - tests/fixtures/sample.jpg  EXIF (GPS at Null Island 0,0, fictional
 *    serials, artist, exposure) + XMP packet + JPEG comment + thumbnail
 *  - tests/fixtures/sample.webp EXIF chunk (VP8X flags fixed up)
 *
 * Every value is obviously fictional. Run via: npm run fixtures
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import piexif from "piexifjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = join(ROOT, "tests", "fixtures");

const toBinary = (bytes) => Buffer.from(bytes).toString("binary");
const fromBinary = (text) => Buffer.from(text, "binary");

export function fictionalExif(thumbnailBinary) {
  return {
    "0th": {
      [piexif.ImageIFD.Make]: "SampleCam",
      [piexif.ImageIFD.Model]: "SampleCam X100 (fictional)",
      [piexif.ImageIFD.Software]: "Sample Editor 1.0",
      [piexif.ImageIFD.Artist]: "Sample Photographer",
      [piexif.ImageIFD.Copyright]: "Copyright Sample Photographer (fictional)",
      [piexif.ImageIFD.ImageDescription]: "Fictional sample photo for exif-scrub",
      [piexif.ImageIFD.DateTime]: "2026:01:02 03:04:05",
      [piexif.ImageIFD.Orientation]: 1,
      [piexif.ImageIFD.XResolution]: [72, 1],
      [piexif.ImageIFD.YResolution]: [72, 1],
      [piexif.ImageIFD.ResolutionUnit]: 2,
      [piexif.ImageIFD.HostComputer]: "Sample Workstation",
    },
    Exif: {
      [piexif.ExifIFD.DateTimeOriginal]: "2026:01:02 03:04:05",
      [piexif.ExifIFD.DateTimeDigitized]: "2026:01:02 03:04:06",
      [piexif.ExifIFD.ExposureTime]: [1, 125],
      [piexif.ExifIFD.FNumber]: [28, 10],
      [piexif.ExifIFD.ISOSpeedRatings]: 200,
      [piexif.ExifIFD.FocalLength]: [35, 1],
      [piexif.ExifIFD.FocalLengthIn35mmFilm]: 35,
      [piexif.ExifIFD.LensMake]: "SampleLens",
      [piexif.ExifIFD.LensModel]: "SampleLens 35mm f/2.8 (fictional)",
      [piexif.ExifIFD.BodySerialNumber]: "FICTIONAL-0001",
      [piexif.ExifIFD.LensSerialNumber]: "FICTIONAL-LENS-0002",
      [piexif.ExifIFD.CameraOwnerName]: "Sample Photographer",
      [piexif.ExifIFD.ImageUniqueID]: "FICTIONAL-UNIQUE-ID-0001",
      [piexif.ExifIFD.PixelXDimension]: 800,
      [piexif.ExifIFD.PixelYDimension]: 600,
      [piexif.ExifIFD.ColorSpace]: 1,
      [piexif.ExifIFD.WhiteBalance]: 0,
      [piexif.ExifIFD.Flash]: 0,
      [piexif.ExifIFD.MeteringMode]: 5,
      [piexif.ExifIFD.ExposureProgram]: 3,
      [piexif.ExifIFD.MakerNote]: "FICTIONAL-MAKERNOTE-DATA",
      [piexif.ExifIFD.UserComment]: "ASCII\0\0\0Fictional user comment",
    },
    GPS: {
      [piexif.GPSIFD.GPSVersionID]: [2, 3, 0, 0],
      // Null Island (0, 0 in the Atlantic): obviously fictional.
      [piexif.GPSIFD.GPSLatitudeRef]: "N",
      [piexif.GPSIFD.GPSLatitude]: [[0, 1], [0, 1], [0, 1]],
      [piexif.GPSIFD.GPSLongitudeRef]: "E",
      [piexif.GPSIFD.GPSLongitude]: [[0, 1], [0, 1], [0, 1]],
      [piexif.GPSIFD.GPSAltitudeRef]: 0,
      [piexif.GPSIFD.GPSAltitude]: [15, 1],
      [piexif.GPSIFD.GPSDateStamp]: "2026:01:02",
      [piexif.GPSIFD.GPSImgDirectionRef]: "T",
      [piexif.GPSIFD.GPSImgDirection]: [90, 1],
    },
    "1st": {
      [piexif.ImageIFD.Compression]: 6,
      [piexif.ImageIFD.XResolution]: [72, 1],
      [piexif.ImageIFD.YResolution]: [72, 1],
      [piexif.ImageIFD.ResolutionUnit]: 2,
    },
    thumbnail: thumbnailBinary,
  };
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
  const exifStr = piexif.dump(fictionalExif(toBinary(thumb)));
  const withExif = fromBinary(piexif.insert(exifStr, toBinary(base)));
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

function makeSampleWebp() {
  const base = readFileSync(join(FIXTURES, "sample-base.webp"));
  const exifPayload = fromBinary(piexif.dump(fictionalExif(null))).subarray(6);
  // Walk chunks; ensure a VP8X chunk exists to carry the EXIF flag.
  const chunks = [];
  let pos = 12;
  while (pos + 8 <= base.length) {
    const length = base.readUInt32LE(pos + 4);
    const end = Math.min(pos + 8 + length + (length % 2), base.length);
    chunks.push({ type: base.toString("ascii", pos, pos + 4), raw: base.subarray(pos, end) });
    pos = end;
  }
  const image = chunks.find((c) => c.type === "VP8 " || c.type === "VP8L");
  if (!image) throw new Error("base webp has no image chunk");
  // Dimensions from the base file via VP8L/VP8 header are fiddly; the
  // fixture is 400x300 by construction (make-fixtures.py).
  const vp8x = Buffer.alloc(8 + 10);
  vp8x.write("VP8X", 0, "ascii");
  vp8x.writeUInt32LE(10, 4);
  vp8x[8] = 0x08; // EXIF flag
  vp8x.writeUIntLE(400 - 1, 12, 3);
  vp8x.writeUIntLE(300 - 1, 15, 3);
  const exifChunk = Buffer.alloc(8 + exifPayload.length + (exifPayload.length % 2));
  exifChunk.write("EXIF", 0, "ascii");
  exifChunk.writeUInt32LE(exifPayload.length, 4);
  exifPayload.copy(exifChunk, 8);
  const body = Buffer.concat([vp8x, image.raw, exifChunk]);
  const out = Buffer.alloc(12 + body.length);
  out.write("RIFF", 0, "ascii");
  out.writeUInt32LE(out.length - 8, 4);
  out.write("WEBP", 8, "ascii");
  body.copy(out, 12);
  writeFileSync(join(FIXTURES, "sample.webp"), out);
  console.log(`sample.webp ${out.length} B`);
}

makeSampleJpeg();
makeSampleWebp();
