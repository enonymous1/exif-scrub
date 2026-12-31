import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { processBatch, summarizeBatchItem, type BatchItem } from "../src/lib/batch";
import { bytesEqual } from "../src/lib/bytes";
import {
  exportDiffSummary,
  keptPredicate,
  metadataFields,
} from "../src/lib/fields";
import { detectFormat, MATRIX_ROWS, SUPPORT_PILLS, supportFor } from "../src/lib/format";
import {
  heicExtentSignature,
  heicImageBytes,
  heicMetadataZeroed,
  parseHeic,
  stripHeicMetadata,
} from "../src/lib/isobmff";
import {
  buildExport,
  readMetadata,
  verifyExport,
} from "../src/lib/metadata";
import { readText } from "./helpers";

const ROOT = join(__dirname, "..");
const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

function mutate(bytes: Uint8Array, from: string, to: string): Uint8Array {
  const out = new Uint8Array(bytes);
  const needle = new TextEncoder().encode(from);
  outer: for (let i = 0; i + needle.length <= out.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (out[i + j] !== needle[j]) continue outer;
    }
    out.set(new TextEncoder().encode(to), i);
    return out;
  }
  throw new Error(`mutation target ${from} not found`);
}

describe("HEIC ISOBMFF parser (v0.6.10)", () => {
  it("inventories items, thumbnail reference, and Exif offset 6", () => {
    const info = parseHeic(fixture("sample.heic"));
    expect(info.primaryId).toBe(1);
    expect(info.width).toBe(160);
    expect(info.height).toBe(120);
    expect(info.items.map((item) => item.type)).toEqual([
      "hvc1",
      "Exif",
      "mime",
      "iptc",
      "hvc1",
    ]);
    expect(info.targetItemIds).toEqual([2, 3, 4, 5]);
    expect(info.thumbnailItemIds).toEqual([5]);
    // Fixture plants the real-writer shape: TIFF offset 6 behind
    // an "Exif\0\0" prefix, honored rather than assumed zero.
    expect(info.items[1]?.exifTiffOffset).toBe(6);
    expect(info.auxiliaries).toEqual([]);
  });

  it("strip zeroes in place: size, offsets, image bytes unchanged", () => {
    const original = fixture("sample.heic");
    const stripped = stripHeicMetadata(original);
    expect(stripped.length).toBe(original.length);
    expect(heicExtentSignature(stripped)).toBe(heicExtentSignature(original));
    expect(bytesEqual(heicImageBytes(original), heicImageBytes(stripped))).toBe(true);
    expect(heicMetadataZeroed(stripped)).toBe(true);
    const text = Buffer.from(stripped).toString("latin1");
    expect(text).not.toContain("Sample Photographer");
    expect(text).not.toContain("SampleCam");
    expect(text).not.toContain("Fictional IPTC");
    // Stripping a stripped HEIC is a byte-for-byte no-op.
    expect(bytesEqual(stripHeicMetadata(stripped), stripped)).toBe(true);
  });

  it("refuses sequences, fragmented files, unknown boxes, truncation", () => {
    const original = fixture("sample.heic");
    const sequence = mutate(original, "miaf", "msf1");
    expect(detectFormat(sequence)).toBe("heic");
    expect(() => parseHeic(sequence)).toThrow(/sequence/);
    const moof = new Uint8Array([0, 0, 0, 8, ...new TextEncoder().encode("moof")]);
    const fragmented = new Uint8Array([...original, ...moof]);
    expect(() => parseHeic(fragmented)).toThrow(/fragmented/);
    const unknownBox = mutate(original, "dinf", "sefd");
    expect(() => parseHeic(unknownBox)).toThrow(/not understood/);
    const unknownItem = mutate(original, "iptc", "zzzz");
    expect(() => parseHeic(unknownItem)).toThrow(/unknown type/);
    const truncated = original.subarray(0, original.length - 40);
    expect(() => parseHeic(truncated)).toThrow(/HEIC strip refused/);
    const badOffset = new Uint8Array(original);
    const exif = parseHeic(original).items[1]!;
    badOffset[exif.extents[0]!.start + 3] = 0xff;
    expect(() => parseHeic(badOffset)).toThrow(/TIFF/);
  });
});

describe("HEIC strip export (v0.6.10)", () => {
  it("HEIC is strip-only everywhere support is derived", async () => {
    expect(supportFor("heic")).toBe("strip-only");
    expect(supportFor("tiff")).toBe("full");
    expect(SUPPORT_PILLS.map((pill) => pill.text)).toContain(
      "HEIC/HEIF, AVIF, GIF, MP4, MOV: view and strip",
    );
    const row = MATRIX_ROWS.find((entry) => entry.format === "heic")!;
    expect(row.support).toBe("strip-only");
    expect(row.exportText).toBe("Zero Exif/XMP/thumbnail items in place");
    const loaded = await readMetadata(fixture("sample.heic"), "heic");
    expect(loaded.support).toBe("strip-only");
    expect(loaded.supportReason).toBeNull();
    const names = loaded.fields.map((field) => field.name);
    expect(names).toContain("HeicExifItem");
    expect(names).toContain("XMPPacket");
    expect(names).toContain("Thumbnail");
    expect(names).toContain("Artist");
    expect(names).toContain("GPSLatitude");
    // Copy discloses the unverified real-device check.
    expect(loaded.warnings.join(" ")).toContain("unverified");
    expect(loaded.warnings.join(" ")).toContain("Windows Photos");
    const faq = readText(join(ROOT, "src/lib/faq.ts"));
    const index = readText(join(ROOT, "index.html"));
    const readme = readText(join(ROOT, "README.md"));
    for (const text of [faq, index, readme]) {
      expect(text).toContain("unverified");
      expect(text).not.toContain("HEIC and TIFF are read-only");
      expect(text).not.toContain("HEIC/TIFF remain read-only");
    }
    expect(readme).toContain("Justin iOS and");
  });

  it("export verifies: removed gone, counts parity, in-place proof", async () => {
    const original = fixture("sample.heic");
    const loaded = await readMetadata(original, "heic");
    const diff = exportDiffSummary(
      loaded.fields,
      keptPredicate(loaded.fields, new Set(), "strip-only"),
    );
    const result = buildExport(original, "heic", loaded, new Set(), {});
    const verification = await verifyExport(
      original,
      result.bytes,
      "heic",
      loaded,
      result,
    );
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.keptMissing).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    expect(verification.originalSize).toBe(verification.exportedSize);
    expect(diff.removed).toBe(result.removedIds.length);
    expect(diff.removed).toBe(verification.removedVerified.length);
    expect(diff.kept).toBe(0);
    const reparsed = await readMetadata(result.bytes, "heic");
    expect(metadataFields(reparsed.fields)).toHaveLength(0);
  });

  it("sequence downgrades to read-only with the reason", async () => {
    const sequence = mutate(fixture("sample.heic"), "miaf", "msf1");
    const loaded = await readMetadata(sequence, "heic");
    expect(loaded.support).toBe("read-only");
    expect(loaded.supportReason).toMatch(/sequence/);
    expect(() => buildExport(sequence, "heic", loaded, new Set(), {})).toThrow(
      /sequence/,
    );
  });

  it("auxiliary images are kept and disclosed, never counted removed", async () => {
    const aux = mutate(fixture("sample.heic"), "thmb", "auxl");
    const loaded = await readMetadata(aux, "heic");
    expect(loaded.support).toBe("strip-only");
    expect(loaded.warnings.join(" ")).toContain("auxiliary images");
    expect(loaded.fields.some((field) => field.name === "HeicAuxiliary5")).toBe(true);
    expect(loaded.fields.some((field) => field.name === "Thumbnail")).toBe(false);
    const result = buildExport(aux, "heic", loaded, new Set(), {});
    const verification = await verifyExport(aux, result.bytes, "heic", loaded, result);
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    expect(bytesEqual(heicImageBytes(aux), heicImageBytes(result.bytes))).toBe(true);
  });

  it("metadata-free HEIC is a verified copy, not an error", async () => {
    const stripped = stripHeicMetadata(fixture("sample.heic"));
    const loaded = await readMetadata(stripped, "heic");
    expect(loaded.support).toBe("strip-only");
    expect(metadataFields(loaded.fields)).toHaveLength(0);
    const result = buildExport(stripped, "heic", loaded, new Set(), {});
    expect(bytesEqual(result.bytes, stripped)).toBe(true);
  });

  it("batch includes HEIC cleaned and excludes sequences", async () => {
    const makeItem = async (
      id: number,
      name: string,
      bytes: Uint8Array,
    ): Promise<BatchItem> => ({
      id,
      name,
      bytes,
      format: "heic",
      metadata: await readMetadata(bytes, "heic"),
      error: null,
      previewUrl: null,
    });
    const still = await makeItem(1, "still.heic", fixture("sample.heic"));
    const sequence = await makeItem(
      2,
      "seq.heic",
      mutate(fixture("sample.heic"), "miaf", "msf1"),
    );
    expect(summarizeBatchItem(still, "share-safe").excluded).toBe(false);
    expect(summarizeBatchItem(sequence, "share-safe").excluded).toBe(true);
    const outcome = await processBatch([still, sequence], "share-safe", {
      includeManifest: true,
      yieldControl: async () => {},
    });
    expect(outcome.included).toBe(1);
    expect(outcome.excluded).toBe(1);
  });
});
