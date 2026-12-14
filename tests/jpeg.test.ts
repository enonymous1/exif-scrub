import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bytesEqual } from "../src/lib/bytes";
import {
  buildJpegSegment,
  exifPayloadOf,
  jpegScanBytes,
  listExifTags,
  parseJpeg,
  spliceJpeg,
} from "../src/lib/jpeg";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

describe("JPEG segment parsing", () => {
  it("classifies EXIF, XMP, comment, JFIF, and scan segments", () => {
    const segments = parseJpeg(fixture("sample.jpg"));
    const kinds = segments.map((segment) => segment.kind);
    expect(kinds).toContain("soi");
    expect(kinds).toContain("jfif");
    expect(kinds).toContain("exif");
    expect(kinds).toContain("xmp");
    expect(kinds).toContain("comment");
    expect(kinds[kinds.length - 1]).toBe("scan");
  });

  it("rejects non-JPEG bytes", () => {
    expect(() => parseJpeg(new Uint8Array([1, 2, 3]))).toThrow(/Not a JPEG/);
  });

  it("lists EXIF tags across IFDs", () => {
    const payload = exifPayloadOf(fixture("sample.jpg"));
    expect(payload).not.toBeNull();
    const tags = listExifTags(payload!);
    expect(tags).toContainEqual({ ifd: "0th", tag: 315 }); // Artist
    expect(tags).toContainEqual({ ifd: "Exif", tag: 42033 }); // BodySerialNumber
    expect(tags).toContainEqual({ ifd: "GPS", tag: 2 }); // GPSLatitude
    expect(tags).toContainEqual({ ifd: "1st", tag: 513 }); // thumbnail offset
  });
});

describe("JPEG splicing", () => {
  it("removing EXIF + XMP + comment leaves scan bytes identical", () => {
    const original = fixture("sample.jpg");
    const out = spliceJpeg(original, {
      exifPayload: null,
      dropKinds: new Set(["xmp", "comment"]),
    });
    const kinds = parseJpeg(out).map((segment) => segment.kind);
    expect(kinds).not.toContain("exif");
    expect(kinds).not.toContain("xmp");
    expect(kinds).not.toContain("comment");
    expect(bytesEqual(jpegScanBytes(original), jpegScanBytes(out))).toBe(true);
    expect(out.length).toBeLessThan(original.length);
  });

  it("undefined EXIF payload preserves the segment byte-for-byte", () => {
    const original = fixture("sample.jpg");
    const out = spliceJpeg(original, { dropKinds: new Set() });
    expect(bytesEqual(original, out)).toBe(true);
  });

  it("inserts EXIF into a JPEG that had none", () => {
    const plain = fixture("plain.jpg");
    expect(exifPayloadOf(plain)).toBeNull();
    const payload = new TextEncoder().encode("Exif\0\0MM\0*\0\0\0\x08\0\0\0\0\0\0\0\0");
    const out = spliceJpeg(plain, { exifPayload: payload, dropKinds: new Set() });
    expect(exifPayloadOf(out)).not.toBeNull();
    expect(bytesEqual(jpegScanBytes(plain), jpegScanBytes(out))).toBe(true);
  });

  it("builds well-formed segments and rejects oversize payloads", () => {
    const segment = buildJpegSegment(0xe1, new Uint8Array([1, 2, 3]));
    expect([...segment]).toEqual([0xff, 0xe1, 0, 5, 1, 2, 3]);
    expect(() => buildJpegSegment(0xe1, new Uint8Array(70000))).toThrow(/64 KB/);
  });
});
