import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { summarizeBatchItem, type BatchItem } from "../src/lib/batch";
import { bytesEqual, concatBytes } from "../src/lib/bytes";
import {
  asciiEntry,
  parseExifEntries,
  serializeExif,
} from "../src/lib/exif-writer";
import { keepSetForPreset } from "../src/lib/fields";
import { supportFor } from "../src/lib/format";
import { buildExport, readMetadata, verifyExport } from "../src/lib/metadata";
import {
  buildPngChunk,
  parsePngChunks,
  pngChunkCrcValid,
  pngChunkTypes,
  pngFrameCount,
  pngImageBytes,
} from "../src/lib/pngwebp";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

function expectValidPng(bytes: Uint8Array) {
  const chunks = parsePngChunks(bytes);
  for (const chunk of chunks) {
    expect(pngChunkCrcValid(bytes, chunk), chunk.type).toBe(true);
  }
  const types = chunks.map((chunk) => chunk.type);
  expect(types.filter((type) => type === "eXIf").length).toBeLessThanOrEqual(1);
  const exifAt = types.indexOf("eXIf");
  if (exifAt >= 0) expect(exifAt).toBeLessThan(types.indexOf("IDAT"));
  return types;
}

describe("bare-TIFF serializer (phase 0)", () => {
  const parsed = {
    ifds: new Map([["0th" as const, [asciiEntry(315, "Sample Photographer")]]]),
    thumbnail: null,
  };

  it("default output keeps the Exif prefix, bare drops it", () => {
    const prefixed = serializeExif(parsed)!;
    const bare = serializeExif(parsed, { bare: true })!;
    expect(latin1(prefixed.subarray(0, 6))).toBe("Exif\0\0");
    expect(bare.length).toBe(prefixed.length - 6);
    expect(bytesEqual(bare, prefixed.subarray(6))).toBe(true);
    // Both shapes parse back to the same entries.
    expect(parseExifEntries(bare).ifds.get("0th")?.[0]?.tag).toBe(315);
  });

  it("caller-set limit replaces the JPEG segment limit in bare mode", () => {
    expect(() => serializeExif(parsed, { bare: true, maxBytes: 10 })).toThrow(
      /over the 10-byte limit/,
    );
    expect(serializeExif(parsed, { bare: true, maxBytes: 100000 })).not.toBeNull();
  });
});

describe("PNG full support (v0.6.6)", () => {
  it("promotes PNG only; WebP and GIF stay strip-only", () => {
    expect(supportFor("png")).toBe("full");
    expect(supportFor("webp")).toBe("strip-only");
    expect(supportFor("gif")).toBe("strip-only");
  });

  it("lists EXIF tags, chunk parents, duplicates, and File facts", async () => {
    const loaded = await readMetadata(fixture("sample.png"), "png");
    expect(loaded.support).toBe("full");
    const names = loaded.fields.map((field) => field.name);
    for (const name of [
      "GPSLatitude",
      "Artist",
      "FNumber",
      "Author",
      "Software",
      "Comment",
      "Creation Time",
      "Description",
      "Warning",
      "XMPPacket",
      "creator",
      "PngTime",
      "ICCProfile",
      "PngChunkprVt",
    ]) {
      expect(names, name).toContain(name);
    }
    // Duplicate Author chunks are separate fields with separate ids.
    const authors = loaded.fields.filter(
      (field) => field.name === "Author" && field.removal.kind === "chunk",
    );
    expect(authors).toHaveLength(2);
    expect(new Set(authors.map((field) => field.id)).size).toBe(2);
    expect(authors.map((field) => field.value).sort()).toEqual([
      "Sample Photographer",
      "Second Sample Author",
    ]);
    // zTXt value inflated for display; zTXt is not editable.
    const warning = loaded.fields.find((field) => field.name === "Warning");
    expect(warning?.value).toBe("Fictional compressed warning");
    expect(warning?.editableKey).toBeUndefined();
    // Whitelisted text keywords are editable on tEXt/iTXt.
    expect(authors[0]?.editableKey).toBe(authors[0]?.id);
    const description = loaded.fields.find(
      (field) => field.name === "Description",
    );
    expect(description?.value).toBe("Fictional PNG description");
    expect(description?.editableKey).toBe(description?.id);
    // Risk tiers: iCCP low, unknown ancillary medium, tIME medium.
    expect(loaded.fields.find((f) => f.name === "ICCProfile")?.risk).toBe("low");
    expect(loaded.fields.find((f) => f.name === "PngChunkprVt")?.risk).toBe(
      "medium",
    );
    expect(loaded.fields.find((f) => f.name === "PngTime")?.risk).toBe("medium");
    expect(loaded.fields.find((f) => f.name === "FNumber")?.risk).toBe("low");
    // File facts present, structural chunks never listed.
    expect(names).toContain("PngDimensions");
    expect(names).not.toContain("PngChunkIDAT");
    expect(names).not.toContain("PngChunkIHDR");
  });

  it("Share-safe keeps low-risk fields and the profile, drops the rest", async () => {
    const original = fixture("sample.png");
    const loaded = await readMetadata(original, "png");
    const keep = keepSetForPreset(loaded.fields, "share-safe");
    const result = buildExport(original, "png", loaded, keep, {});
    const types = expectValidPng(result.bytes);
    expect(types).toContain("eXIf");
    expect(types).toContain("iCCP");
    for (const gone of ["tEXt", "zTXt", "iTXt", "tIME", "prVt"]) {
      expect(types, gone).not.toContain(gone);
    }
    expect(bytesEqual(pngImageBytes(original), pngImageBytes(result.bytes))).toBe(
      true,
    );
    const text = latin1(result.bytes);
    expect(text).not.toContain("Sample Photographer");
    expect(text).not.toContain("Second Sample Author");
    const reparsed = await readMetadata(result.bytes, "png");
    const names = reparsed.fields.map((field) => field.name);
    expect(names).toContain("FNumber");
    expect(names).toContain("ExposureTime");
    expect(names).toContain("Orientation");
    expect(names).not.toContain("GPSLatitude");
    expect(names).not.toContain("Artist");
    const verification = await verifyExport(
      original,
      result.bytes,
      "png",
      loaded,
      result,
    );
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.keptMissing).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
  });

  it("Strip everything removes every metadata chunk including iCCP", async () => {
    const original = fixture("sample.png");
    const loaded = await readMetadata(original, "png");
    const keep = keepSetForPreset(loaded.fields, "strip-all");
    const result = buildExport(original, "png", loaded, keep, {});
    const types = expectValidPng(result.bytes);
    for (const gone of ["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "iCCP", "prVt"]) {
      expect(types, gone).not.toContain(gone);
    }
    expect(result.keptIds).toEqual([]);
    expect(bytesEqual(pngImageBytes(original), pngImageBytes(result.bytes))).toBe(
      true,
    );
  });

  it("Edit only with no edits reproduces the file byte-for-byte", async () => {
    const original = fixture("sample.png");
    const loaded = await readMetadata(original, "png");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const result = buildExport(original, "png", loaded, keep, {});
    expect(result.exifRewritten).toBe(false);
    expect(bytesEqual(original, result.bytes)).toBe(true);
  });

  it("Custom keeps the unknown chunk byte-for-byte, drops the rest", async () => {
    const original = fixture("sample.png");
    const loaded = await readMetadata(original, "png");
    const unknown = loaded.fields.find((field) => field.name === "PngChunkprVt")!;
    const result = buildExport(
      original,
      "png",
      loaded,
      new Set([unknown.id]),
      {},
    );
    expect(pngChunkTypes(result.bytes)).toContain("prVt");
    expect(latin1(result.bytes)).toContain("Fictional private chunk payload");
    const verification = await verifyExport(
      original,
      result.bytes,
      "png",
      loaded,
      result,
    );
    expect(verification.keptPresent).toEqual([unknown.label]);
    expect(verification.removedStillPresent).toEqual([]);
  });

  it("Custom duplicate removal keeps the chosen Author only", async () => {
    const original = fixture("sample.png");
    const loaded = await readMetadata(original, "png");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const authors = loaded.fields.filter(
      (field) => field.name === "Author" && field.removal.kind === "chunk",
    );
    const dropped = authors.find(
      (field) => field.value === "Sample Photographer",
    )!;
    keep.delete(dropped.id);
    const result = buildExport(original, "png", loaded, keep, {});
    const reparsed = await readMetadata(result.bytes, "png");
    const remaining = reparsed.fields.filter(
      (field) => field.name === "Author" && field.removal.kind === "chunk",
    );
    expect(remaining.map((field) => field.value)).toEqual([
      "Second Sample Author",
    ]);
    const verification = await verifyExport(
      original,
      result.bytes,
      "png",
      loaded,
      result,
    );
    expect(verification.removedVerified).toHaveLength(1);
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.keptMissing).toEqual([]);
  });

  it("edits EXIF and whitelisted text fields with validation parity", async () => {
    const original = fixture("sample.png");
    const loaded = await readMetadata(original, "png");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const author = loaded.fields.find(
      (field) =>
        field.name === "Author" &&
        field.removal.kind === "chunk" &&
        field.value === "Sample Photographer",
    )!;
    const description = loaded.fields.find(
      (field) => field.name === "Description",
    )!;
    const result = buildExport(original, "png", loaded, keep, {
      "exif:0th:315": "Edited Artist",
      "exif:GPS:2": "-33.8568",
      [author.id]: "Edited Author",
      [description.id]: "Edited description café",
    });
    expectValidPng(result.bytes);
    const reparsed = await readMetadata(result.bytes, "png");
    expect(reparsed.fields.find((f) => f.name === "Artist")?.value).toBe(
      "Edited Artist",
    );
    expect(reparsed.fields.find((f) => f.name === "GPSLatitude")?.value).toContain(
      "-33.856800",
    );
    expect(
      reparsed.fields.some(
        (f) => f.name === "Author" && f.value === "Edited Author",
      ),
    ).toBe(true);
    expect(reparsed.fields.find((f) => f.name === "Description")?.value).toBe(
      "Edited description café",
    );
    expect(bytesEqual(pngImageBytes(original), pngImageBytes(result.bytes))).toBe(
      true,
    );
    // Invalid edits refuse, same rules as JPEG.
    const creation = loaded.fields.find(
      (field) => field.name === "Creation Time",
    )!;
    expect(() =>
      buildExport(original, "png", loaded, keep, {
        [creation.id]: "2026-01-02 03:04:05",
      }),
    ).toThrow(/YYYY:MM:DD/);
    expect(() =>
      buildExport(original, "png", loaded, keep, {
        [author.id]: "Author with emoji 😀",
      }),
    ).toThrow(/Latin-1/);
    expect(() =>
      buildExport(original, "png", loaded, keep, { "exif:GPS:2": "999" }),
    ).toThrow(/Latitude/);
  });

  it("adding an EXIF field to a metadata-free PNG creates one eXIf", async () => {
    const original = fixture("sample.png");
    const loaded = await readMetadata(original, "png");
    const stripped = buildExport(
      original,
      "png",
      loaded,
      keepSetForPreset(loaded.fields, "strip-all"),
      {},
    ).bytes;
    const bareLoaded = await readMetadata(stripped, "png");
    expect(bareLoaded.fields.filter((f) => f.group !== "File")).toEqual([]);
    const result = buildExport(stripped, "png", bareLoaded, new Set(), {
      "exif:0th:315": "Added Artist",
    });
    const types = expectValidPng(result.bytes);
    expect(types.filter((type) => type === "eXIf")).toHaveLength(1);
    const reparsed = await readMetadata(result.bytes, "png");
    expect(reparsed.fields.find((f) => f.name === "Artist")?.value).toBe(
      "Added Artist",
    );
    expect(bytesEqual(pngImageBytes(stripped), pngImageBytes(result.bytes))).toBe(
      true,
    );
  });

  it("APNG structure and frame count survive Share-safe", async () => {
    const original = fixture("sample-apng.png");
    expect(pngFrameCount(original)).toBe(3);
    const loaded = await readMetadata(original, "png");
    const frames = loaded.fields.find((field) => field.name === "PngFrameCount");
    expect(frames?.group).toBe("File");
    expect(frames?.value).toBe("3");
    const keep = keepSetForPreset(loaded.fields, "share-safe");
    const result = buildExport(original, "png", loaded, keep, {});
    const before = pngChunkTypes(original);
    const after = expectValidPng(result.bytes);
    for (const structural of ["acTL", "fcTL", "fdAT"]) {
      expect(after.filter((t) => t === structural).length, structural).toBe(
        before.filter((t) => t === structural).length,
      );
    }
    expect(pngFrameCount(result.bytes)).toBe(3);
    expect(bytesEqual(pngImageBytes(original), pngImageBytes(result.bytes))).toBe(
      true,
    );
    expect(latin1(result.bytes)).not.toContain("Sample Photographer");
  });

  it("moves a kept eXIf from after IDAT to before it", async () => {
    const original = fixture("sample.png");
    const chunks = parsePngChunks(original);
    const exif = chunks.find((chunk) => chunk.type === "eXIf")!;
    const rest = chunks.filter((chunk) => chunk !== exif);
    const iend = rest[rest.length - 1]!;
    const moved = concatBytes([
      original.subarray(0, 8),
      ...rest
        .slice(0, -1)
        .map((chunk) => original.subarray(chunk.start, chunk.end)),
      original.subarray(exif.start, exif.end),
      original.subarray(iend.start, iend.end),
    ]);
    expect(pngChunkTypes(moved).indexOf("eXIf")).toBeGreaterThan(
      pngChunkTypes(moved).indexOf("IDAT"),
    );
    const loaded = await readMetadata(moved, "png");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const result = buildExport(moved, "png", loaded, keep, {});
    const types = expectValidPng(result.bytes);
    expect(types.indexOf("eXIf")).toBeLessThan(types.indexOf("IDAT"));
    expect(bytesEqual(pngImageBytes(moved), pngImageBytes(result.bytes))).toBe(
      true,
    );
  });

  it("duplicate eXIf warns and exports a single eXIf", async () => {
    const original = fixture("sample.png");
    const chunks = parsePngChunks(original);
    const exif = chunks.find((chunk) => chunk.type === "eXIf")!;
    const duplicated = concatBytes([
      original.subarray(0, exif.end),
      original.subarray(exif.start, exif.end),
      original.subarray(exif.end),
    ]);
    const loaded = await readMetadata(duplicated, "png");
    expect(loaded.warnings.join(" ")).toContain("duplicate eXIf");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const result = buildExport(duplicated, "png", loaded, keep, {});
    expect(
      pngChunkTypes(result.bytes).filter((type) => type === "eXIf"),
    ).toHaveLength(1);
  });

  it("unparseable eXIf is one high-risk parent, edits refuse while kept", async () => {
    const original = fixture("sample.png");
    const chunks = parsePngChunks(original);
    const ihdr = chunks[0]!;
    const broken = concatBytes([
      original.subarray(0, ihdr.end),
      buildPngChunk("eXIf", new TextEncoder().encode("not a tiff block")),
      original.subarray(ihdr.end),
    ]);
    const loaded = await readMetadata(broken, "png");
    const parent = loaded.fields.find((field) => field.name === "PngExifChunk");
    expect(parent?.risk).toBe("high");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const kept = buildExport(broken, "png", loaded, keep, {});
    expect(latin1(kept.bytes)).toContain("not a tiff block");
    expect(() =>
      buildExport(broken, "png", loaded, keep, {
        "exif:0th:315": "Edited Artist",
      }),
    ).toThrow(/could not be parsed/);
    const shareSafe = buildExport(
      broken,
      "png",
      loaded,
      keepSetForPreset(loaded.fields, "share-safe"),
      {},
    );
    expect(latin1(shareSafe.bytes)).not.toContain("not a tiff block");
  });

  it("malformed PNG downgrades to read-only with a reason", async () => {
    const original = fixture("sample.png");
    const truncated = original.subarray(0, original.length - 30);
    const loaded = await readMetadata(truncated, "png");
    expect(loaded.support).toBe("read-only");
    expect(loaded.supportReason).toBeTruthy();
    expect(() => buildExport(truncated, "png", loaded, new Set(), {})).toThrow(
      /read-only|runs past|incomplete/,
    );
  });

  it("batch rows use presets, not strip-only, for PNG", async () => {
    const bytes = fixture("sample.png");
    const metadata = await readMetadata(bytes, "png");
    const item: BatchItem = {
      id: 1,
      name: "sample.png",
      bytes,
      format: "png",
      metadata,
      error: null,
      previewUrl: null,
    };
    const summary = summarizeBatchItem(item, "share-safe");
    expect(summary.status).toBe("ready");
    expect(summary.excluded).toBe(false);
    expect(summary.kept).toBeGreaterThan(0);
    expect(summary.removed).toBeGreaterThan(0);
  });
});
