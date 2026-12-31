import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bytesEqual } from "../src/lib/bytes";
import {
  exportDiffSummary,
  keepSetForPreset,
  keptPredicate,
  metadataFields,
} from "../src/lib/fields";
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

/* The diff line, mobile bar, JSON report, and verification panel
   must never disagree: one shared keptPredicate, metadata fields
   only, on both sides of the export. Caught by the 2026-12-29
   pre-push audit (33/21 promised vs 32/22 verified in one state,
   and PNG verification counting File facts the diff excludes). */
describe("export count parity (diff line equals verification)", () => {
  it("sample JPEG: every preset, diff equals verified, total constant", async () => {
    const original = fixture("sample.jpg");
    const loaded = await readMetadata(original, "jpeg");
    const total = metadataFields(loaded.fields).length;
    for (const preset of ["share-safe", "strip-all", "edit-only"] as const) {
      const keep = keepSetForPreset(loaded.fields, preset);
      const diff = exportDiffSummary(
        loaded.fields,
        keptPredicate(loaded.fields, keep, "full"),
      );
      const result = buildExport(original, "jpeg", loaded, keep, {});
      const verification = await verifyExport(
        original,
        result.bytes,
        "jpeg",
        loaded,
        result,
      );
      expect(diff.removed, preset).toBe(result.removedIds.length);
      expect(diff.kept, preset).toBe(result.keptIds.length);
      expect(diff.removed, preset).toBe(verification.removedVerified.length);
      expect(diff.kept, preset).toBe(verification.keptPresent.length);
      expect(diff.removed + diff.kept, preset).toBe(total);
      expect(verification.removedStillPresent, preset).toEqual([]);
      expect(verification.keptMissing, preset).toEqual([]);
      // The panel's expandable kept-fields list (v0.5.2) is exactly
      // the kept metadata fields, no more and no fewer.
      const isKept = keptPredicate(loaded.fields, keep, "full");
      const keptLabels = metadataFields(loaded.fields)
        .filter((field) => isKept(field))
        .map((field) => field.label)
        .sort();
      expect([...verification.keptPresent].sort(), preset).toEqual(
        keptLabels,
      );
    }
  });

  it("display children mirror the parent even if the keep set desyncs", async () => {
    const original = fixture("sample.jpg");
    const loaded = await readMetadata(original, "jpeg");
    const keep = keepSetForPreset(loaded.fields, "share-safe");
    // Keep the XMP segment parent but drop its display children
    // from the keep set: the old diff line counted the children
    // removed while the export builder counted them kept.
    keep.add("segment:xmp");
    for (const field of loaded.fields) {
      if (field.parentId === "segment:xmp") keep.delete(field.id);
    }
    const diff = exportDiffSummary(
      loaded.fields,
      keptPredicate(loaded.fields, keep, "full"),
    );
    const result = buildExport(original, "jpeg", loaded, keep, {});
    const verification = await verifyExport(
      original,
      result.bytes,
      "jpeg",
      loaded,
      result,
    );
    expect(diff.removed).toBe(verification.removedVerified.length);
    expect(diff.kept).toBe(verification.keptPresent.length);
    expect(diff.removed + diff.kept).toBe(
      metadataFields(loaded.fields).length,
    );
  });

  it("PNG full: every preset, diff equals verified, File facts excluded", async () => {
    const original = fixture("sample.png");
    const loaded = await readMetadata(original, "png");
    expect(loaded.support).toBe("full");
    const total = metadataFields(loaded.fields).length;
    for (const preset of ["share-safe", "strip-all", "edit-only"] as const) {
      const keep = keepSetForPreset(loaded.fields, preset);
      const diff = exportDiffSummary(
        loaded.fields,
        keptPredicate(loaded.fields, keep, "full"),
      );
      const result = buildExport(original, "png", loaded, keep, {});
      const verification = await verifyExport(
        original,
        result.bytes,
        "png",
        loaded,
        result,
      );
      expect(diff.removed, preset).toBe(result.removedIds.length);
      expect(diff.kept, preset).toBe(result.keptIds.length);
      expect(diff.removed, preset).toBe(verification.removedVerified.length);
      expect(diff.kept, preset).toBe(verification.keptPresent.length);
      expect(diff.removed + diff.kept, preset).toBe(total);
      expect(verification.removedStillPresent, preset).toEqual([]);
      expect(verification.keptMissing, preset).toEqual([]);
      expect(verification.pixelIdentical, preset).toBe(true);
    }
  });

  it("WebP full: every preset, diff equals verified, File facts excluded", async () => {
    const original = fixture("sample.webp");
    const loaded = await readMetadata(original, "webp");
    expect(loaded.support).toBe("full");
    const total = metadataFields(loaded.fields).length;
    for (const preset of ["share-safe", "strip-all", "edit-only"] as const) {
      const keep = keepSetForPreset(loaded.fields, preset);
      const diff = exportDiffSummary(
        loaded.fields,
        keptPredicate(loaded.fields, keep, "full"),
      );
      const result = buildExport(original, "webp", loaded, keep, {});
      const verification = await verifyExport(
        original,
        result.bytes,
        "webp",
        loaded,
        result,
      );
      expect(diff.removed, preset).toBe(result.removedIds.length);
      expect(diff.kept, preset).toBe(result.keptIds.length);
      expect(diff.removed, preset).toBe(verification.removedVerified.length);
      expect(diff.kept, preset).toBe(verification.keptPresent.length);
      expect(diff.removed + diff.kept, preset).toBe(total);
      expect(verification.removedStillPresent, preset).toEqual([]);
      expect(verification.keptMissing, preset).toEqual([]);
      expect(verification.pixelIdentical, preset).toBe(true);
    }
  });

  it("GIF strip: File facts counted on neither side", async () => {
    const original = fixture("sample.gif");
    const loaded = await readMetadata(original, "gif");
    const diff = exportDiffSummary(
      loaded.fields,
      keptPredicate(loaded.fields, new Set(), "strip-only"),
    );
    const result = buildExport(original, "gif", loaded, new Set(), {});
    const verification = await verifyExport(
      original,
      result.bytes,
      "gif",
      loaded,
      result,
    );
    expect(diff.removed).toBe(verification.removedVerified.length);
    expect(diff.kept).toBe(verification.keptPresent.length);
    expect(diff.kept).toBe(0);
    expect(diff.removed + diff.kept).toBe(
      metadataFields(loaded.fields).length,
    );
  });
});

describe("PNG and WebP full exports", () => {
  it("PNG: reads text fields, empty keep removes all, verifies", async () => {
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

  it("WebP: reads EXIF fields, empty keep removes all, verifies", async () => {
    const original = fixture("sample.webp");
    const loaded = await readMetadata(original, "webp");
    const names = loaded.fields.map((field) => field.name);
    expect(names).toContain("Make");
    expect(names).toContain("XMPPacket");
    expect(names).toContain("ICCProfile");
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
    const readOnly = { ...loaded, support: "read-only" as const, supportReason: "TIFF is read-only here." };
    expect(() =>
      buildExport(fixture("sample.jpg"), "tiff", readOnly, new Set(), {}),
    ).toThrow(/read-only/);
  });
});

describe("ExifReader paths (v0.5.0)", () => {
  it("displays WebP XMP contents under the parent field", async () => {
    const loaded = await readMetadata(fixture("sample.webp"), "webp");
    const creator = loaded.fields.find((field) => field.name === "creator");
    expect(creator?.value).toBe("Sample Photographer");
    expect(creator?.removal.kind).toBe("display");
    const parent = loaded.fields.find((field) => field.name === "XMPPacket");
    expect(parent?.removal.kind).toBe("chunk");
    expect(creator?.parentId).toBe(parent?.id);
  });

  it("parses a GIF comment as a strip-only field", async () => {
    const comment = new TextEncoder().encode("Fictional GIF comment");
    const gif = new Uint8Array([
      ...new TextEncoder().encode("GIF89a"),
      1, 0, 1, 0, 0, 0, 0,
      0x21, 0xfe, comment.length, ...comment, 0x00, 0x3b,
    ]);
    const loaded = await readMetadata(gif, "gif");
    // No image descriptor: per-file downgrade to read-only, the
    // reader version row still shows, export refuses with reason.
    expect(loaded.support).toBe("read-only");
    expect(loaded.supportReason).toMatch(/no image/);
    expect(
      loaded.fields.some((field) => field.name === "GIF Version"),
    ).toBe(true);
  });

  it("malformed bytes yield no fields, not a crash", async () => {
    const loaded = await readMetadata(
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 1, 2, 3]),
      "jpeg",
    );
    expect(Array.isArray(loaded.fields)).toBe(true);
    const garbage = await readMetadata(
      new TextEncoder().encode("not an image at all"),
      "tiff",
    );
    expect(garbage.fields).toHaveLength(0);
  });
});
