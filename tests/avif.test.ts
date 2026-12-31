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
import { detectFormat, supportFor } from "../src/lib/format";
import {
  avifExtentSignature,
  avifImageBytes,
  avifMetadataZeroed,
  parseAvif,
  stripAvifMetadata,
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

describe("AVIF ISOBMFF parser (v0.6.8)", () => {
  it("inventories items, thumbnail reference, and Exif offset", () => {
    const info = parseAvif(fixture("sample.avif"));
    expect(info.primaryId).toBe(1);
    expect(info.width).toBe(160);
    expect(info.height).toBe(120);
    expect(info.items.map((item) => item.type)).toEqual([
      "av01",
      "Exif",
      "mime",
      "av01",
    ]);
    expect(info.targetItemIds).toEqual([2, 3, 4]);
    expect(info.thumbnailItemIds).toEqual([4]);
    // Fixture plants a nonzero TIFF offset; honored, not assumed.
    expect(info.items[1]?.exifTiffOffset).toBe(8);
    expect(info.auxiliaries).toEqual([]);
  });

  it("strip zeroes in place: size, offsets, image bytes unchanged", () => {
    const original = fixture("sample.avif");
    const stripped = stripAvifMetadata(original);
    expect(stripped.length).toBe(original.length);
    expect(avifExtentSignature(stripped)).toBe(avifExtentSignature(original));
    expect(bytesEqual(avifImageBytes(original), avifImageBytes(stripped))).toBe(true);
    expect(avifMetadataZeroed(stripped)).toBe(true);
    const text = Buffer.from(stripped).toString("latin1");
    expect(text).not.toContain("Sample Photographer");
    expect(text).not.toContain("SampleCam");
    // Stripping a stripped AVIF is a byte-for-byte no-op.
    expect(bytesEqual(stripAvifMetadata(stripped), stripped)).toBe(true);
  });

  it("refuses sequences, fragmented files, unknown items, truncation", () => {
    const original = fixture("sample.avif");
    const sequence = mutate(original, "avif", "avis");
    expect(detectFormat(sequence)).toBe("avif");
    expect(() => parseAvif(sequence)).toThrow(/sequence/);
    const moof = new Uint8Array([0, 0, 0, 8, ...new TextEncoder().encode("moof")]);
    const fragmented = new Uint8Array([...original, ...moof]);
    expect(() => parseAvif(fragmented)).toThrow(/fragmented/);
    const unknownItem = mutate(original, "mime", "zzzz");
    expect(() => parseAvif(unknownItem)).toThrow(/unknown type/);
    const truncated = original.subarray(0, original.length - 40);
    expect(() => parseAvif(truncated)).toThrow(/AVIF strip refused/);
    const badOffset = new Uint8Array(original);
    const exif = parseAvif(original).items[1]!;
    badOffset[exif.extents[0]!.start + 3] = 0xff;
    expect(() => parseAvif(badOffset)).toThrow(/TIFF/);
  });
});

describe("AVIF strip export (v0.6.8)", () => {
  it("AVIF is strip-only; HEIC stays read-only even after AVIF loads", async () => {
    expect(supportFor("avif")).toBe("strip-only");
    expect(supportFor("heic")).toBe("read-only");
    const loaded = await readMetadata(fixture("sample.avif"), "avif");
    expect(loaded.support).toBe("strip-only");
    expect(loaded.supportReason).toBeNull();
    const names = loaded.fields.map((field) => field.name);
    expect(names).toContain("AvifExifItem");
    expect(names).toContain("XMPPacket");
    expect(names).toContain("Thumbnail");
    expect(names).toContain("Artist");
    expect(names).toContain("GPSLatitude");
    // The shared parser must not enable HEIC: export refuses even
    // with the ISOBMFF module now loaded, and the module loads
    // only from the AVIF branch.
    expect(() =>
      buildExport(fixture("sample.avif"), "heic", loaded, new Set(), {}),
    ).toThrow(/HEIC export is not supported/);
    const metadata = readText(join(ROOT, "src/lib/metadata.ts"));
    expect(metadata.match(/loadIsobmff\(\)/g)).toHaveLength(3);
    expect(metadata).not.toContain('format === "heic" || format === "avif"');
  });

  it("export verifies: removed gone, counts parity, in-place proof", async () => {
    const original = fixture("sample.avif");
    const loaded = await readMetadata(original, "avif");
    const diff = exportDiffSummary(
      loaded.fields,
      keptPredicate(loaded.fields, new Set(), "strip-only"),
    );
    const result = buildExport(original, "avif", loaded, new Set(), {});
    const verification = await verifyExport(
      original,
      result.bytes,
      "avif",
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
    const reparsed = await readMetadata(result.bytes, "avif");
    expect(metadataFields(reparsed.fields)).toHaveLength(0);
  });

  it("sequence downgrades to read-only with the reason", async () => {
    const sequence = mutate(fixture("sample.avif"), "avif", "avis");
    const loaded = await readMetadata(sequence, "avif");
    expect(loaded.support).toBe("read-only");
    expect(loaded.supportReason).toMatch(/sequence/);
    expect(() => buildExport(sequence, "avif", loaded, new Set(), {})).toThrow(
      /sequence/,
    );
  });

  it("auxiliary images are kept and disclosed, never counted removed", async () => {
    // Retag the thumbnail reference as an auxiliary reference: the
    // item becomes a kept residual instead of a strip target.
    const aux = mutate(fixture("sample.avif"), "thmb", "auxl");
    const loaded = await readMetadata(aux, "avif");
    expect(loaded.support).toBe("strip-only");
    expect(loaded.warnings.join(" ")).toContain("auxiliary images");
    expect(loaded.fields.some((field) => field.name === "AvifAuxiliary4")).toBe(true);
    expect(loaded.fields.some((field) => field.name === "Thumbnail")).toBe(false);
    const result = buildExport(aux, "avif", loaded, new Set(), {});
    const verification = await verifyExport(aux, result.bytes, "avif", loaded, result);
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    // Auxiliary extent bytes survive untouched.
    expect(bytesEqual(avifImageBytes(aux), avifImageBytes(result.bytes))).toBe(true);
  });

  it("metadata-free AVIF is a verified copy, not an error", async () => {
    const stripped = stripAvifMetadata(fixture("sample.avif"));
    const loaded = await readMetadata(stripped, "avif");
    expect(loaded.support).toBe("strip-only");
    expect(metadataFields(loaded.fields)).toHaveLength(0);
    const result = buildExport(stripped, "avif", loaded, new Set(), {});
    expect(bytesEqual(result.bytes, stripped)).toBe(true);
  });

  it("batch includes AVIF cleaned and excludes sequences", async () => {
    const makeItem = async (
      id: number,
      name: string,
      bytes: Uint8Array,
    ): Promise<BatchItem> => ({
      id,
      name,
      bytes,
      format: "avif",
      metadata: await readMetadata(bytes, "avif"),
      error: null,
      previewUrl: null,
    });
    const still = await makeItem(1, "still.avif", fixture("sample.avif"));
    const sequence = await makeItem(
      2,
      "seq.avif",
      mutate(fixture("sample.avif"), "avif", "avis"),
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
