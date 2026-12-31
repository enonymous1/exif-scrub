import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { processBatch, summarizeBatchItem, type BatchItem } from "../src/lib/batch";
import { bytesEqual } from "../src/lib/bytes";
import {
  exportDiffSummary,
  keepSetForPreset,
  keptPredicate,
  metadataFields,
} from "../src/lib/fields";
import { detectFormat, MATRIX_ROWS, SUPPORT_PILLS, supportFor } from "../src/lib/format";
import {
  buildExport,
  readMetadata,
  verifyExport,
} from "../src/lib/metadata";
import {
  isBigTiff,
  parseTiff,
  rebuildTiff,
  tiffImageBytes,
  tiffTagClass,
} from "../src/lib/tiff";
import { readText } from "./helpers";

const ROOT = join(__dirname, "..");
const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

/** Offset of one IFD entry in a classic TIFF fixture. */
function entryOffset(bytes: Uint8Array, ifdOffset: number, tag: number): number {
  const le = bytes[0] === 0x49;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(ifdOffset, le);
  for (let i = 0; i < count; i += 1) {
    const at = ifdOffset + 2 + i * 12;
    if (view.getUint16(at, le) === tag) return at;
  }
  throw new Error(`tag ${tag} not found`);
}

function ifd0Offset(bytes: Uint8Array): number {
  const le = bytes[0] === 0x49;
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    .getUint32(4, le);
}

function retag(bytes: Uint8Array, from: number, to: number, pointerTag?: number): Uint8Array {
  const out = new Uint8Array(bytes);
  const le = out[0] === 0x49;
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let ifd = ifd0Offset(out);
  if (pointerTag !== undefined) {
    ifd = view.getUint32(entryOffset(out, ifd, pointerTag) + 8, le);
  }
  view.setUint16(entryOffset(out, ifd, from), to, le);
  return out;
}

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

describe("classic TIFF parser (v0.6.11)", () => {
  it("inventories strips, sub-IFDs, parents, and the thumbnail", () => {
    const info = parseTiff(fixture("sample.tif"));
    expect(info.width).toBe(120);
    expect(info.height).toBe(90);
    expect(info.layout).toBe("strips");
    expect(info.imageExtents).toHaveLength(2);
    expect(info.thumbnail?.length).toBeGreaterThan(0);
    expect(info.entries.some((e) => e.ifd === "Exif" && e.tag === 42033)).toBe(true);
    expect(info.entries.some((e) => e.ifd === "GPS" && e.tag === 2)).toBe(true);
    // Whitelist classes the rebuild relies on.
    expect(tiffTagClass(273)).toBe("structural");
    expect(tiffTagClass(315)).toBe("descriptive");
    expect(tiffTagClass(700)).toBe("xmp");
    expect(tiffTagClass(33723)).toBe("iptc");
    expect(tiffTagClass(34675)).toBe("icc");
    expect(tiffTagClass(34377)).toBe("photoshop");
    expect(tiffTagClass(65000)).toBeNull();
  });

  it("parses big-endian tiles and JPEG-compressed strips", () => {
    const tiled = parseTiff(fixture("sample-tiled.tif"));
    expect(tiled.littleEndian).toBe(false);
    expect(tiled.layout).toBe("tiles");
    expect(tiled.imageExtents).toHaveLength(6);
    const jpeg = parseTiff(fixture("sample-jpeg.tif"));
    expect(jpeg.compression).toBe(7);
    expect(jpeg.entries.some((e) => e.tag === 347)).toBe(true);
  });

  it("refuses BigTIFF, multi-page, SubIFD, DNG, and unknown tags", () => {
    expect(isBigTiff(fixture("sample-bigtiff.tif"))).toBe(true);
    expect(detectFormat(fixture("sample-bigtiff.tif"))).toBe("tiff");
    expect(() => parseTiff(fixture("sample-bigtiff.tif"))).toThrow(/BigTIFF/);
    expect(() => parseTiff(fixture("sample-multipage.tif"))).toThrow(/more than one page/);
    const sample = fixture("sample.tif");
    expect(() => parseTiff(retag(sample, 316, 330))).toThrow(/SubIFDs/);
    expect(() => parseTiff(retag(sample, 316, 50706))).toThrow(/DNG/);
    expect(() => parseTiff(retag(sample, 316, 288))).toThrow(/free-space/);
    expect(() => parseTiff(retag(sample, 316, 65000))).toThrow(/whitelist/);
    expect(() => parseTiff(sample.subarray(0, sample.length - 500))).toThrow(
      /TIFF rebuild refused/,
    );
  });

  it("refuses geometry that does not add up and overlapping extents", () => {
    const sample = fixture("sample.tif");
    // RowsPerStrip 45 -> 30 would need 3 strips, the table lists 2.
    const badRows = new Uint8Array(sample);
    const view = new DataView(badRows.buffer, badRows.byteOffset, badRows.byteLength);
    view.setUint32(entryOffset(badRows, ifd0Offset(badRows), 278) + 8, 30, true);
    expect(() => parseTiff(badRows)).toThrow(/geometry needs 3/);
    // Point the first strip at the header: overlap with directories.
    const overlap = new Uint8Array(sample);
    const oView = new DataView(overlap.buffer, overlap.byteOffset, overlap.byteLength);
    const offsetsAt = oView.getUint32(
      entryOffset(overlap, ifd0Offset(overlap), 273) + 8,
      true,
    );
    oView.setUint32(offsetsAt, 0, true);
    expect(() => parseTiff(overlap)).toThrow(/overlap/);
  });
});

describe("TIFF strip/edit export (v0.6.11)", () => {
  it("TIFF is full everywhere support is derived, BigTIFF labeled", async () => {
    expect(supportFor("tiff")).toBe("full");
    expect(SUPPORT_PILLS.map((pill) => pill.text)).toEqual([
      "JPEG, PNG, WebP, TIFF: view, edit, export",
      "HEIC/HEIF, AVIF, GIF, MP4, MOV: view and strip",
    ]);
    const row = MATRIX_ROWS.find((entry) => entry.format === "tiff")!;
    expect(row.edit).toBe("Yes");
    expect(row.exportText).toBe("Lossless, per-field");
    const loaded = await readMetadata(fixture("sample.tif"), "tiff");
    expect(loaded.support).toBe("full");
    const names = loaded.fields.map((field) => field.name);
    for (const name of [
      "Artist", "GPSLatitude", "XMPPacket", "IPTCBlock",
      "PhotoshopBlock", "ICCProfile", "Thumbnail", "MakerNote",
      "BodySerialNumber", "Orientation",
    ]) {
      expect(names).toContain(name);
    }
    // Structural tags are never removable fields.
    for (const name of ["StripOffsets", "ImageWidth", "Compression"]) {
      expect(metadataFields(loaded.fields).map((f) => f.name)).not.toContain(name);
    }
    expect(loaded.warnings.join(" ")).toContain("MakerNote");
    // BigTIFF: detected, listed, read-only with the reason.
    const big = await readMetadata(fixture("sample-bigtiff.tif"), "tiff");
    expect(big.support).toBe("read-only");
    expect(big.supportReason).toMatch(/BigTIFF/);
    expect(big.fields.map((field) => field.name)).toContain("Artist");
    expect(big.fields.map((field) => field.name)).toContain("XMPPacket");
    expect(() =>
      buildExport(fixture("sample-bigtiff.tif"), "tiff", big, new Set(), {}),
    ).toThrow(/BigTIFF/);
    // Multi-page downgrades with the reason, fields still listed.
    const multi = await readMetadata(fixture("sample-multipage.tif"), "tiff");
    expect(multi.support).toBe("read-only");
    expect(multi.supportReason).toMatch(/more than one page/);
    expect(multi.fields.map((field) => field.name)).toContain("Artist");
  });

  it("Share-safe verifies: removed gone, kept present, extents identical, counts parity", async () => {
    const original = fixture("sample.tif");
    const loaded = await readMetadata(original, "tiff");
    const keep = keepSetForPreset(loaded.fields, "share-safe");
    const diff = exportDiffSummary(
      loaded.fields,
      keptPredicate(loaded.fields, keep, "full"),
    );
    const result = buildExport(original, "tiff", loaded, keep, {});
    const verification = await verifyExport(original, result.bytes, "tiff", loaded, result);
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.keptMissing).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    expect(diff.removed).toBe(result.removedIds.length);
    expect(diff.removed).toBe(verification.removedVerified.length);
    expect(diff.kept).toBe(result.keptIds.length);
    expect(diff.kept).toBe(verification.keptPresent.length);
    expect(bytesEqual(tiffImageBytes(original), tiffImageBytes(result.bytes))).toBe(true);
    const out = text(result.bytes);
    expect(out).not.toContain("Sample Photographer");
    expect(out).not.toContain("FICTIONAL-0001");
    expect(out).not.toContain("Sample City");
    expect(out).not.toContain("Fictional IPTC");
    // Low-risk fields and the ICC profile survive Share-safe.
    const reparsed = await readMetadata(result.bytes, "tiff");
    const names = reparsed.fields.map((field) => field.name);
    expect(names).toContain("Orientation");
    expect(names).toContain("ICCProfile");
    expect(names).toContain("ExposureTime");
    expect(names).not.toContain("GPSLatitude");
    expect(names).not.toContain("Thumbnail");
  });

  it("Strip everything leaves only structural tags and File facts", async () => {
    const original = fixture("sample.tif");
    const loaded = await readMetadata(original, "tiff");
    const keep = keepSetForPreset(loaded.fields, "strip-all");
    const result = buildExport(original, "tiff", loaded, keep, {});
    const verification = await verifyExport(original, result.bytes, "tiff", loaded, result);
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.keptMissing).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    const reparsed = await readMetadata(result.bytes, "tiff");
    expect(metadataFields(reparsed.fields)).toHaveLength(0);
    expect(parseTiff(result.bytes).imageExtents).toHaveLength(2);
  });

  it("Edit only with no edits is byte-identical; edits rebuild", async () => {
    const original = fixture("sample.tif");
    const loaded = await readMetadata(original, "tiff");
    const keepAll = keepSetForPreset(loaded.fields, "edit-only");
    const exact = buildExport(original, "tiff", loaded, keepAll, {});
    expect(bytesEqual(exact.bytes, original)).toBe(true);

    const edited = buildExport(original, "tiff", loaded, keepAll, {
      "exif:0th:315": "Edited Photographer",
      "exif:GPS:2": "1.5",
      "exif:GPS:4": "-2.5",
    });
    const verification = await verifyExport(original, edited.bytes, "tiff", loaded, edited);
    expect(verification.pixelIdentical).toBe(true);
    expect(verification.keptMissing).toEqual([]);
    const reparsed = await readMetadata(edited.bytes, "tiff");
    const artist = reparsed.fields.find((field) => field.name === "Artist");
    expect(artist?.value).toBe("Edited Photographer");
    const lat = reparsed.fields.find((field) => field.name === "GPSLatitude");
    const lon = reparsed.fields.find((field) => field.name === "GPSLongitude");
    expect(lat?.value).toContain("1.500000");
    expect(lon?.value).toContain("-2.500000");
  });

  it("adding a missing field creates its directory (tiled BE)", async () => {
    const original = fixture("sample-tiled.tif");
    const loaded = await readMetadata(original, "tiff");
    expect(loaded.fields.some((field) => field.name === "Copyright")).toBe(false);
    const keep = keepSetForPreset(loaded.fields, "share-safe");
    keep.add("exif:0th:33432");
    const result = buildExport(original, "tiff", loaded, keep, {
      "exif:0th:33432": "Copyright Edited Photographer",
      "exif:GPS:2": "0",
      "exif:GPS:4": "0",
    });
    const verification = await verifyExport(original, result.bytes, "tiff", loaded, result);
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    const reparsed = await readMetadata(result.bytes, "tiff");
    expect(
      reparsed.fields.find((field) => field.name === "Copyright")?.value,
    ).toBe("Copyright Edited Photographer");
    expect(reparsed.fields.some((field) => field.name === "GPSLatitude")).toBe(true);
    // Byte order preserved, tiles byte-identical.
    expect(result.bytes[0]).toBe(0x4d);
    expect(bytesEqual(tiffImageBytes(original), tiffImageBytes(result.bytes))).toBe(true);
  });

  it("JPEG-in-TIFF strips copy verbatim and JPEGTables survive", async () => {
    const original = fixture("sample-jpeg.tif");
    const loaded = await readMetadata(original, "tiff");
    const keep = keepSetForPreset(loaded.fields, "share-safe");
    const result = buildExport(original, "tiff", loaded, keep, {});
    const verification = await verifyExport(original, result.bytes, "tiff", loaded, result);
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    expect(parseTiff(result.bytes).entries.some((e) => e.tag === 347)).toBe(true);
    expect(text(result.bytes)).not.toContain("Sample Photographer");
  });

  it("unknown Exif tags are listed, removed by Share-safe, preserved when kept", async () => {
    const mutated = retag(fixture("sample.tif"), 42035, 65001, 34665);
    const loaded = await readMetadata(mutated, "tiff");
    expect(loaded.support).toBe("full");
    const unknown = loaded.fields.find((field) => field.name === "UnknownTag65001");
    expect(unknown?.risk).toBe("medium");
    const shareSafe = buildExport(
      mutated,
      "tiff",
      loaded,
      keepSetForPreset(loaded.fields, "share-safe"),
      {},
    );
    expect(text(shareSafe.bytes)).not.toContain("SampleLens");
    // Custom: keep everything except Artist; the unknown tag bytes
    // survive the rebuild verbatim.
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    keep.delete("exif:0th:315");
    const custom = buildExport(mutated, "tiff", loaded, keep, {});
    const reparsed = await readMetadata(custom.bytes, "tiff");
    expect(reparsed.fields.some((field) => field.name === "UnknownTag65001")).toBe(true);
    expect(text(custom.bytes)).toContain("SampleLens");
  });

  it("rebuild drops unreferenced bytes instead of carrying them", () => {
    const original = fixture("sample.tif");
    const withDead = new Uint8Array([
      ...original,
      ...new TextEncoder().encode("DEAD-METADATA-TAIL"),
    ]);
    const out = rebuildTiff(withDead, new Set(["exif:0th:315"]), []);
    expect(text(out)).not.toContain("DEAD-METADATA-TAIL");
    expect(parseTiff(out).entries.some((e) => e.tag === 315)).toBe(false);
    expect(bytesEqual(tiffImageBytes(original), tiffImageBytes(out))).toBe(true);
  });

  it("batch includes classic TIFF cleaned and excludes downgrades", async () => {
    const makeItem = async (
      id: number,
      name: string,
      bytes: Uint8Array,
    ): Promise<BatchItem> => ({
      id,
      name,
      bytes,
      format: "tiff",
      metadata: await readMetadata(bytes, "tiff"),
      error: null,
      previewUrl: null,
    });
    const classic = await makeItem(1, "classic.tif", fixture("sample.tif"));
    const big = await makeItem(2, "big.tif", fixture("sample-bigtiff.tif"));
    const multi = await makeItem(3, "multi.tif", fixture("sample-multipage.tif"));
    const classicSummary = summarizeBatchItem(classic, "share-safe");
    expect(classicSummary.excluded).toBe(false);
    const loaded = classic.metadata!;
    const diff = exportDiffSummary(
      loaded.fields,
      keptPredicate(
        loaded.fields,
        keepSetForPreset(loaded.fields, "share-safe"),
        "full",
      ),
    );
    expect(classicSummary.removed).toBe(diff.removed);
    expect(classicSummary.kept).toBe(diff.kept);
    expect(summarizeBatchItem(big, "share-safe").excluded).toBe(true);
    expect(summarizeBatchItem(big, "share-safe").excludeReason).toMatch(/BigTIFF/);
    expect(summarizeBatchItem(multi, "share-safe").excluded).toBe(true);
    const outcome = await processBatch([classic, big, multi], "share-safe", {
      includeManifest: true,
      yieldControl: async () => {},
    });
    expect(outcome.included).toBe(1);
    expect(outcome.excluded).toBe(2);
    expect(outcome.results[0]?.removed).toBe(diff.removed);
  });

  it("copy surfaces agree: FAQ, JSON-LD source, README, lazy module", () => {
    const faq = readText(join(ROOT, "src/lib/faq.ts"));
    const index = readText(join(ROOT, "index.html"));
    const readme = readText(join(ROOT, "README.md"));
    const history = readText(join(ROOT, "src/lib/history.ts"));
    for (const source of [faq, index, readme]) {
      expect(source).toContain("BigTIFF");
      expect(source).not.toContain("TIFF is read-only");
      expect(source).not.toContain("TIFF remains read-only");
      expect(source).not.toContain("TIFF view only");
    }
    expect(history).toContain("BigTIFF, multi-page");
    const metadata = readText(join(ROOT, "src/lib/metadata.ts"));
    expect(metadata).toContain('await import("./tiff")');
    expect(metadata).not.toContain('from "./tiff"');
  });
});
