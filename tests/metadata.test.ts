import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bytesEqual } from "../src/lib/bytes";
import { keepSetForPreset } from "../src/lib/fields";
import { exifPayloadOf, jpegScanBytes, parseJpeg } from "../src/lib/jpeg";
import {
  buildExport,
  readMetadata,
  verifyExport,
} from "../src/lib/metadata";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

describe("reading the fictional sample JPEG", () => {
  it("finds GPS, serials, artist, exposure, XMP, comment, thumbnail", async () => {
    const loaded = await readMetadata(fixture("sample.jpg"), "jpeg");
    const names = loaded.fields.map((field) => field.name);
    expect(names).toContain("GPSLatitude");
    expect(names).toContain("BodySerialNumber");
    expect(names).toContain("Artist");
    expect(names).toContain("FNumber");
    expect(names).toContain("XMPPacket");
    expect(names).toContain("Comment");
    expect(names).toContain("Thumbnail");
    const serial = loaded.fields.find((field) => field.name === "BodySerialNumber");
    expect(serial?.value).toBe("FICTIONAL-0001");
    expect(serial?.risk).toBe("high");
    const gps = loaded.fields.find((field) => field.name === "GPSLatitude");
    expect(gps?.value).toContain("0.000000");
    const creator = loaded.fields.find((field) => field.name === "creator");
    expect(creator?.value).toBe("Sample Photographer");
    expect(creator?.removal.kind).toBe("display");
  });

  it("reports no metadata for a plain JPEG", async () => {
    const loaded = await readMetadata(fixture("plain.jpg"), "jpeg");
    expect(loaded.fields).toHaveLength(0);
  });
});

describe("share-safe round trip (the core promise)", () => {
  it("removes GPS/serial/artist, keeps exposure, pixels identical", async () => {
    const original = fixture("sample.jpg");
    const loaded = await readMetadata(original, "jpeg");
    const keep = keepSetForPreset(loaded.fields, "share-safe");
    const result = buildExport(original, "jpeg", loaded, keep, {});
    const verification = await verifyExport(
      original,
      result.bytes,
      "jpeg",
      loaded,
      result,
    );
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.keptMissing).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    expect(bytesEqual(jpegScanBytes(original), jpegScanBytes(result.bytes))).toBe(true);

    const reparsed = await readMetadata(result.bytes, "jpeg");
    const names = reparsed.fields.map((field) => field.name);
    expect(names).not.toContain("GPSLatitude");
    expect(names).not.toContain("BodySerialNumber");
    expect(names).not.toContain("Artist");
    expect(names).not.toContain("MakerNote");
    expect(names).not.toContain("Thumbnail");
    expect(names).not.toContain("XMPPacket");
    expect(names).not.toContain("Comment");
    expect(names).toContain("FNumber");
    expect(names).toContain("ExposureTime");
    expect(names).toContain("Orientation");
    // No trace of the fictional identity anywhere in the bytes.
    const text = Buffer.from(result.bytes).toString("latin1");
    expect(text).not.toContain("FICTIONAL-0001");
    expect(text).not.toContain("Sample Photographer");
    expect(text).not.toContain("Sample City");
  });
});

describe("strip-all and edit-only", () => {
  it("strip-all removes the EXIF segment entirely", async () => {
    const original = fixture("sample.jpg");
    const loaded = await readMetadata(original, "jpeg");
    const keep = keepSetForPreset(loaded.fields, "strip-all");
    const result = buildExport(original, "jpeg", loaded, keep, {});
    expect(exifPayloadOf(result.bytes)).toBeNull();
    const kinds = parseJpeg(result.bytes).map((segment) => segment.kind);
    expect(kinds).not.toContain("xmp");
    expect(kinds).not.toContain("comment");
    expect(bytesEqual(jpegScanBytes(original), jpegScanBytes(result.bytes))).toBe(true);
  });

  it("edit-only with no edits preserves the file byte-for-byte", async () => {
    const original = fixture("sample.jpg");
    const loaded = await readMetadata(original, "jpeg");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const result = buildExport(original, "jpeg", loaded, keep, {});
    expect(result.exifRewritten).toBe(false);
    expect(bytesEqual(original, result.bytes)).toBe(true);
  });
});

describe("editing whitelisted fields", () => {
  it("edits artist and GPS, adds a missing copyright", async () => {
    const original = fixture("sample.jpg");
    const loaded = await readMetadata(original, "jpeg");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const result = buildExport(original, "jpeg", loaded, keep, {
      "exif:0th:315": "Edited Artist",
      "exif:GPS:2": "-33.8568",
      "exif:GPS:4": "151.2153",
    });
    const reparsed = await readMetadata(result.bytes, "jpeg");
    const artist = reparsed.fields.find((field) => field.name === "Artist");
    expect(artist?.value).toBe("Edited Artist");
    const lat = reparsed.fields.find((field) => field.name === "GPSLatitude");
    expect(lat?.value).toContain("-33.856800");
    const lon = reparsed.fields.find((field) => field.name === "GPSLongitude");
    expect(lon?.value).toContain("151.215300");
    expect(bytesEqual(jpegScanBytes(original), jpegScanBytes(result.bytes))).toBe(true);
  });

  it("rejects invalid edits", async () => {
    const original = fixture("sample.jpg");
    const loaded = await readMetadata(original, "jpeg");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    expect(() =>
      buildExport(original, "jpeg", loaded, keep, { "exif:GPS:2": "999" }),
    ).toThrow(/Latitude/);
  });
});

describe("PNG and WebP strip exports", () => {
  it("PNG: reads text fields, strips them, verifies", async () => {
    const original = fixture("sample.png");
    const loaded = await readMetadata(original, "png");
    const names = loaded.fields.map((field) => field.name);
    expect(names).toContain("Author");
    const result = buildExport(original, "png", loaded, new Set(), {});
    const verification = await verifyExport(
      original,
      result.bytes,
      "png",
      loaded,
      result,
    );
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    expect(Buffer.from(result.bytes).toString("latin1")).not.toContain(
      "Sample Photographer",
    );
  });

  it("WebP: reads EXIF chunk fields, strips them, verifies", async () => {
    const original = fixture("sample.webp");
    const loaded = await readMetadata(original, "webp");
    const names = loaded.fields.map((field) => field.name);
    expect(names).toContain("Make");
    expect(names).toContain("WebpExifChunk");
    const result = buildExport(original, "webp", loaded, new Set(), {});
    const verification = await verifyExport(
      original,
      result.bytes,
      "webp",
      loaded,
      result,
    );
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    expect(Buffer.from(result.bytes).toString("latin1")).not.toContain(
      "FICTIONAL-0001",
    );
  });

  it("read-only formats refuse export", async () => {
    const loaded = await readMetadata(fixture("sample.jpg"), "jpeg");
    expect(() =>
      buildExport(fixture("sample.jpg"), "heic", loaded, new Set(), {}),
    ).toThrow(/read-only/);
  });
});
