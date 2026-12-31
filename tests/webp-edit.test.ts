import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { summarizeBatchItem, type BatchItem } from "../src/lib/batch";
import { bytesEqual, concatBytes } from "../src/lib/bytes";
import { keepSetForPreset } from "../src/lib/fields";
import { supportFor } from "../src/lib/format";
import { buildExport, readMetadata, verifyExport } from "../src/lib/metadata";
import {
  buildWebpChunk,
  parseWebpChunks,
  webpChunkTypes,
  webpImageBytes,
  webpInfo,
} from "../src/lib/pngwebp";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

/** RIFF size exact, odd chunks padded with a zero byte, VP8X flags
 *  matching the chunks present (ICC 0x20, Alpha 0x10, EXIF 0x08,
 *  XMP 0x04, Anim 0x02). Returns chunk types and the flags byte. */
function expectValidWebp(bytes: Uint8Array): { types: string[]; flags: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(view.getUint32(4, true)).toBe(bytes.length - 8);
  const chunks = parseWebpChunks(bytes);
  for (const chunk of chunks) {
    const length = chunk.dataEnd - chunk.dataStart;
    expect(chunk.end - chunk.start, chunk.type).toBe(
      8 + length + (length % 2),
    );
    if (length % 2 === 1) expect(bytes[chunk.dataEnd], chunk.type).toBe(0);
  }
  const types = chunks.map((chunk) => chunk.type);
  const vp8x = chunks.find((chunk) => chunk.type === "VP8X");
  const flags = vp8x ? (bytes[vp8x.dataStart] ?? 0) : 0;
  if (vp8x) {
    expect(Boolean(flags & 0x20), "ICC flag").toBe(types.includes("ICCP"));
    expect(Boolean(flags & 0x08), "EXIF flag").toBe(types.includes("EXIF"));
    expect(Boolean(flags & 0x04), "XMP flag").toBe(types.includes("XMP "));
    expect(Boolean(flags & 0x02), "Anim flag").toBe(types.includes("ANIM"));
    if (types.includes("ALPH")) expect(flags & 0x10).toBe(0x10);
  }
  return { types, flags };
}

describe("WebP full support (v0.6.7)", () => {
  it("promotes WebP to full; GIF stays strip-only", () => {
    expect(supportFor("webp")).toBe("full");
    expect(supportFor("gif")).toBe("strip-only");
  });

  it("lists EXIF tags, chunk parents, and File facts", async () => {
    const loaded = await readMetadata(fixture("sample.webp"), "webp");
    expect(loaded.support).toBe("full");
    const names = loaded.fields.map((field) => field.name);
    for (const name of [
      "GPSLatitude",
      "Artist",
      "FNumber",
      "XMPPacket",
      "creator",
      "ICCProfile",
      "WebpChunkzzzz",
      "WebpDimensions",
    ]) {
      expect(names, name).toContain(name);
    }
    expect(
      loaded.fields.find((f) => f.name === "WebpDimensions")?.value,
    ).toBe("400 × 300");
    // Risk tiers: ICCP low (kept Share-safe), unknown chunk medium.
    expect(loaded.fields.find((f) => f.name === "ICCProfile")?.risk).toBe("low");
    expect(loaded.fields.find((f) => f.name === "WebpChunkzzzz")?.risk).toBe(
      "medium",
    );
    expect(loaded.fields.find((f) => f.name === "FNumber")?.risk).toBe("low");
    // Structural chunks are never listed as fields.
    for (const structural of ["VP8X", "VP8 ", "ALPH", "ANIM", "ANMF"]) {
      expect(names).not.toContain(`WebpChunk${structural.trim()}`);
    }
    // Editable whitelist lights up exactly like JPEG/PNG.
    const artist = loaded.fields.find((f) => f.name === "Artist");
    expect(artist?.editableKey).toBe("exif:0th:315");
  });

  it("Share-safe keeps low-risk fields and ICCP, drops the rest", async () => {
    const original = fixture("sample.webp");
    const loaded = await readMetadata(original, "webp");
    const keep = keepSetForPreset(loaded.fields, "share-safe");
    const result = buildExport(original, "webp", loaded, keep, {});
    const { types, flags } = expectValidWebp(result.bytes);
    expect(types).toContain("EXIF");
    expect(types).toContain("ICCP");
    expect(types).not.toContain("XMP ");
    expect(types).not.toContain("zzzz");
    expect(flags).toBe(0x20 | 0x08);
    expect(bytesEqual(webpImageBytes(original), webpImageBytes(result.bytes))).toBe(
      true,
    );
    const text = latin1(result.bytes);
    expect(text).not.toContain("Sample Photographer");
    expect(text).not.toContain("FICTIONAL-0001");
    expect(text).not.toContain("Sample City");
    const reparsed = await readMetadata(result.bytes, "webp");
    const names = reparsed.fields.map((field) => field.name);
    expect(names).toContain("FNumber");
    expect(names).toContain("Orientation");
    expect(names).toContain("ICCProfile");
    expect(names).not.toContain("GPSLatitude");
    expect(names).not.toContain("Artist");
    expect(names).not.toContain("creator");
    const verification = await verifyExport(
      original,
      result.bytes,
      "webp",
      loaded,
      result,
    );
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.keptMissing).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
  });

  it("Strip everything removes every metadata chunk, flags cleared", async () => {
    const original = fixture("sample.webp");
    const loaded = await readMetadata(original, "webp");
    const keep = keepSetForPreset(loaded.fields, "strip-all");
    const result = buildExport(original, "webp", loaded, keep, {});
    const { types, flags } = expectValidWebp(result.bytes);
    expect(types).toEqual(["VP8X", "VP8 "]);
    expect(flags).toBe(0);
    expect(result.keptIds).toEqual([]);
    expect(bytesEqual(webpImageBytes(original), webpImageBytes(result.bytes))).toBe(
      true,
    );
  });

  it("Edit only with no edits reproduces the file byte-for-byte", async () => {
    const original = fixture("sample.webp");
    const loaded = await readMetadata(original, "webp");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const result = buildExport(original, "webp", loaded, keep, {});
    expect(result.exifRewritten).toBe(false);
    expect(bytesEqual(original, result.bytes)).toBe(true);
  });

  it("Custom keeps the unknown chunk byte-for-byte, drops the rest", async () => {
    const original = fixture("sample.webp");
    const loaded = await readMetadata(original, "webp");
    const unknown = loaded.fields.find((f) => f.name === "WebpChunkzzzz")!;
    const result = buildExport(original, "webp", loaded, new Set([unknown.id]), {});
    const { types, flags } = expectValidWebp(result.bytes);
    expect(types).toContain("zzzz");
    expect(types).not.toContain("EXIF");
    expect(types).not.toContain("XMP ");
    expect(types).not.toContain("ICCP");
    expect(flags).toBe(0);
    expect(latin1(result.bytes)).toContain("Fictional private chunk payload");
    const verification = await verifyExport(
      original,
      result.bytes,
      "webp",
      loaded,
      result,
    );
    expect(verification.keptPresent).toEqual([unknown.label]);
    expect(verification.removedStillPresent).toEqual([]);
  });

  it("Custom keeps XMP whole while EXIF is stripped", async () => {
    const original = fixture("sample.webp");
    const loaded = await readMetadata(original, "webp");
    const keep = keepSetForPreset(loaded.fields, "strip-all");
    const xmp = loaded.fields.find((f) => f.name === "XMPPacket")!;
    keep.add(xmp.id);
    const result = buildExport(original, "webp", loaded, keep, {});
    const { types, flags } = expectValidWebp(result.bytes);
    expect(types).toContain("XMP ");
    expect(types).not.toContain("EXIF");
    expect(flags).toBe(0x04);
    const verification = await verifyExport(
      original,
      result.bytes,
      "webp",
      loaded,
      result,
    );
    expect(verification.keptMissing).toEqual([]);
    expect(verification.removedStillPresent).toEqual([]);
  });

  it("edits EXIF fields with validation parity", async () => {
    const original = fixture("sample.webp");
    const loaded = await readMetadata(original, "webp");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const result = buildExport(original, "webp", loaded, keep, {
      "exif:0th:315": "Edited Artist",
      "exif:GPS:2": "-33.8568",
      "exif:GPS:4": "151.2153",
    });
    expectValidWebp(result.bytes);
    const reparsed = await readMetadata(result.bytes, "webp");
    expect(reparsed.fields.find((f) => f.name === "Artist")?.value).toBe(
      "Edited Artist",
    );
    expect(reparsed.fields.find((f) => f.name === "GPSLatitude")?.value).toContain(
      "-33.856800",
    );
    expect(
      reparsed.fields.find((f) => f.name === "GPSLongitude")?.value,
    ).toContain("151.215300");
    expect(bytesEqual(webpImageBytes(original), webpImageBytes(result.bytes))).toBe(
      true,
    );
    expect(() =>
      buildExport(original, "webp", loaded, keep, { "exif:GPS:2": "999" }),
    ).toThrow(/Latitude/);
    expect(() =>
      buildExport(original, "webp", loaded, keep, {
        "exif:0th:306": "2026-01-02 03:04:05",
      }),
    ).toThrow(/YYYY:MM:DD/);
  });

  it("adding a field to a simple VP8L file synthesizes VP8X", async () => {
    const original = fixture("sample-simple.webp");
    expect(webpChunkTypes(original)).toEqual(["VP8L"]);
    const loaded = await readMetadata(original, "webp");
    expect(loaded.support).toBe("full");
    expect(loaded.fields.filter((f) => f.group !== "File")).toEqual([]);
    expect(
      loaded.fields.find((f) => f.name === "WebpDimensions")?.value,
    ).toBe("160 × 120");
    // No edits, no synthesis: the simple file copies exactly.
    const untouched = buildExport(original, "webp", loaded, new Set(), {});
    expect(bytesEqual(original, untouched.bytes)).toBe(true);

    const result = buildExport(original, "webp", loaded, new Set(), {
      "exif:0th:315": "Added Artist",
    });
    const { types, flags } = expectValidWebp(result.bytes);
    expect(types).toEqual(["VP8X", "VP8L", "EXIF"]);
    // EXIF flag set, alpha flag set (VP8L alpha is used), rest clear.
    expect(flags).toBe(0x08 | 0x10);
    const info = webpInfo(result.bytes);
    expect(info.width).toBe(160);
    expect(info.height).toBe(120);
    expect(bytesEqual(webpImageBytes(original), webpImageBytes(result.bytes))).toBe(
      true,
    );
    const reparsed = await readMetadata(result.bytes, "webp");
    expect(reparsed.fields.find((f) => f.name === "Artist")?.value).toBe(
      "Added Artist",
    );
  });

  it("adding a field to a simple VP8 file synthesizes VP8X", async () => {
    const original = fixture("sample-base.webp");
    expect(webpChunkTypes(original)).toEqual(["VP8 "]);
    const loaded = await readMetadata(original, "webp");
    expect(
      loaded.fields.find((f) => f.name === "WebpDimensions")?.value,
    ).toBe("400 × 300");
    const result = buildExport(original, "webp", loaded, new Set(), {
      "exif:0th:33432": "Added Copyright",
    });
    const { types, flags } = expectValidWebp(result.bytes);
    expect(types).toEqual(["VP8X", "VP8 ", "EXIF"]);
    expect(flags).toBe(0x08);
    const info = webpInfo(result.bytes);
    expect(info.width).toBe(400);
    expect(info.height).toBe(300);
    expect(bytesEqual(webpImageBytes(original), webpImageBytes(result.bytes))).toBe(
      true,
    );
    const reparsed = await readMetadata(result.bytes, "webp");
    expect(reparsed.fields.find((f) => f.name === "Copyright")?.value).toBe(
      "Added Copyright",
    );
  });

  it("simple file carrying EXIF without VP8X warns and gains one", async () => {
    const base = fixture("sample-base.webp");
    const extended = fixture("sample.webp");
    const exif = parseWebpChunks(extended).find((c) => c.type === "EXIF")!;
    const spliced = concatBytes([
      base,
      extended.subarray(exif.start, exif.end),
    ]);
    new DataView(spliced.buffer).setUint32(4, spliced.length - 8, true);
    const loaded = await readMetadata(spliced, "webp");
    expect(loaded.warnings.join(" ")).toContain("without a VP8X header");
    const result = buildExport(
      spliced,
      "webp",
      loaded,
      keepSetForPreset(loaded.fields, "edit-only"),
      {},
    );
    const { types, flags } = expectValidWebp(result.bytes);
    expect(types).toEqual(["VP8X", "VP8 ", "EXIF"]);
    expect(flags).toBe(0x08);
    expect(bytesEqual(webpImageBytes(spliced), webpImageBytes(result.bytes))).toBe(
      true,
    );
  });

  it("animated WebP: ANIM/ANMF verbatim, flags track EXIF/XMP", async () => {
    const original = fixture("sample-animated.webp");
    const loaded = await readMetadata(original, "webp");
    expect(loaded.support).toBe("full");
    expect(loaded.fields.find((f) => f.name === "WebpFrameCount")?.value).toBe("3");
    expect(loaded.fields.find((f) => f.name === "WebpLoopCount")?.value).toBe(
      "Forever",
    );
    expect(loaded.fields.find((f) => f.name === "WebpDimensions")?.value).toBe(
      "120 × 90",
    );

    const shareSafe = buildExport(
      original,
      "webp",
      loaded,
      keepSetForPreset(loaded.fields, "share-safe"),
      {},
    );
    const kept = expectValidWebp(shareSafe.bytes);
    expect(kept.types.filter((t) => t === "ANMF")).toHaveLength(3);
    expect(kept.types).toContain("ANIM");
    expect(kept.types).toContain("EXIF");
    expect(kept.types).not.toContain("XMP ");
    // Alpha rides inside the frames, so its flag is preserved.
    expect(kept.flags).toBe(0x02 | 0x10 | 0x08);
    // Image bytes include ANIM, so loop/background are proven too.
    expect(bytesEqual(webpImageBytes(original), webpImageBytes(shareSafe.bytes))).toBe(
      true,
    );
    const verification = await verifyExport(
      original,
      shareSafe.bytes,
      "webp",
      loaded,
      shareSafe,
    );
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.keptMissing).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);

    const stripped = buildExport(
      original,
      "webp",
      loaded,
      keepSetForPreset(loaded.fields, "strip-all"),
      {},
    );
    const gone = expectValidWebp(stripped.bytes);
    expect(gone.types).toEqual(["VP8X", "ANIM", "ANMF", "ANMF", "ANMF"]);
    expect(gone.flags).toBe(0x02 | 0x10);
    expect(bytesEqual(webpImageBytes(original), webpImageBytes(stripped.bytes))).toBe(
      true,
    );
  });

  it("ALPH chunk copies untouched and keeps the alpha flag", async () => {
    const original = fixture("sample.webp");
    const chunks = parseWebpChunks(original);
    const vp8x = chunks[0]!;
    const alph = buildWebpChunk("ALPH", new Uint8Array([0, 1, 2, 3, 4]));
    const withAlpha = new Uint8Array(original);
    withAlpha[vp8x.dataStart] = (withAlpha[vp8x.dataStart] ?? 0) | 0x10;
    const spliced = concatBytes([
      withAlpha.subarray(0, vp8x.end),
      alph,
      withAlpha.subarray(vp8x.end),
    ]);
    new DataView(spliced.buffer).setUint32(4, spliced.length - 8, true);
    const loaded = await readMetadata(spliced, "webp");
    expect(loaded.fields.map((f) => f.name)).not.toContain("WebpChunkALPH");
    const result = buildExport(
      spliced,
      "webp",
      loaded,
      keepSetForPreset(loaded.fields, "share-safe"),
      {},
    );
    const { types, flags } = expectValidWebp(result.bytes);
    expect(types).toContain("ALPH");
    expect(flags & 0x10).toBe(0x10);
    expect(bytesEqual(webpImageBytes(spliced), webpImageBytes(result.bytes))).toBe(
      true,
    );
  });

  it("lying VP8X flags warn and are fixed on export, both directions", async () => {
    const original = fixture("sample.webp");
    const vp8x = parseWebpChunks(original)[0]!;
    const lying = new Uint8Array(original);
    // Clear EXIF/XMP/ICC flags while the chunks are present.
    lying[vp8x.dataStart] = 0;
    const loaded = await readMetadata(lying, "webp");
    expect(loaded.warnings.join(" ")).toContain("flags do not match");
    const result = buildExport(
      lying,
      "webp",
      loaded,
      keepSetForPreset(loaded.fields, "edit-only"),
      {},
    );
    const { flags } = expectValidWebp(result.bytes);
    expect(flags).toBe(0x20 | 0x08 | 0x04);
  });

  it("duplicate EXIF/XMP/ICCP warn and export keeps the first", async () => {
    const original = fixture("sample.webp");
    const chunks = parseWebpChunks(original);
    const duplicates = ["EXIF", "XMP ", "ICCP"].map((type) => {
      const chunk = chunks.find((c) => c.type === type)!;
      return original.subarray(chunk.start, chunk.end);
    });
    const doubled = concatBytes([original, ...duplicates]);
    new DataView(doubled.buffer).setUint32(4, doubled.length - 8, true);
    const loaded = await readMetadata(doubled, "webp");
    expect(loaded.warnings.join(" ")).toContain("duplicate EXIF, XMP, ICCP");
    const result = buildExport(
      doubled,
      "webp",
      loaded,
      keepSetForPreset(loaded.fields, "edit-only"),
      {},
    );
    const { types } = expectValidWebp(result.bytes);
    for (const type of ["EXIF", "XMP ", "ICCP"]) {
      expect(types.filter((t) => t === type), type).toHaveLength(1);
    }
  });

  it("unparseable EXIF is one high-risk parent, edits refuse while kept", async () => {
    const original = fixture("sample.webp");
    const chunks = parseWebpChunks(original);
    const exif = chunks.find((c) => c.type === "EXIF")!;
    const broken = concatBytes([
      original.subarray(0, exif.start),
      buildWebpChunk("EXIF", new TextEncoder().encode("not a tiff block")),
      original.subarray(exif.end),
    ]);
    new DataView(broken.buffer).setUint32(4, broken.length - 8, true);
    const loaded = await readMetadata(broken, "webp");
    const parent = loaded.fields.find((f) => f.name === "WebpExifChunk");
    expect(parent?.risk).toBe("high");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const kept = buildExport(broken, "webp", loaded, keep, {});
    expect(latin1(kept.bytes)).toContain("not a tiff block");
    expect(() =>
      buildExport(broken, "webp", loaded, keep, {
        "exif:0th:315": "Edited Artist",
      }),
    ).toThrow(/could not be parsed/);
    const shareSafe = buildExport(
      broken,
      "webp",
      loaded,
      keepSetForPreset(loaded.fields, "share-safe"),
      {},
    );
    expect(latin1(shareSafe.bytes)).not.toContain("not a tiff block");
    expect(webpChunkTypes(shareSafe.bytes)).not.toContain("EXIF");
  });

  it("unreadable simple-file dimensions state the Add-field limit", async () => {
    const original = fixture("sample-simple.webp");
    const broken = new Uint8Array(original);
    const vp8l = parseWebpChunks(broken)[0]!;
    broken[vp8l.dataStart] = 0x00; // VP8L signature gone
    const loaded = await readMetadata(broken, "webp");
    expect(loaded.support).toBe("full");
    expect(loaded.warnings.join(" ")).toContain("cannot be added");
    // Removing/copying still works; adding refuses with the reason.
    const copy = buildExport(broken, "webp", loaded, new Set(), {});
    expect(bytesEqual(broken, copy.bytes)).toBe(true);
    expect(() =>
      buildExport(broken, "webp", loaded, new Set(), {
        "exif:0th:315": "Added Artist",
      }),
    ).toThrow(/VP8X header cannot be synthesized/);
  });

  it("malformed WebP downgrades to read-only with a reason", async () => {
    const original = fixture("sample.webp");
    const truncated = original.subarray(0, original.length - 30);
    const loaded = await readMetadata(truncated, "webp");
    expect(loaded.support).toBe("read-only");
    expect(loaded.supportReason).toBeTruthy();
    expect(() => buildExport(truncated, "webp", loaded, new Set(), {})).toThrow(
      /read-only|runs past/,
    );

    // VP8X with no image chunk at all.
    const vp8xOnly = concatBytes([
      new TextEncoder().encode("RIFF"),
      new Uint8Array([18, 0, 0, 0]),
      new TextEncoder().encode("WEBP"),
      buildWebpChunk("VP8X", new Uint8Array(10)),
    ]);
    const noImage = await readMetadata(vp8xOnly, "webp");
    expect(noImage.support).toBe("read-only");
    expect(noImage.supportReason).toMatch(/no VP8 or VP8L/);
  });

  it("batch rows use presets, not strip-only, for WebP", async () => {
    const bytes = fixture("sample.webp");
    const metadata = await readMetadata(bytes, "webp");
    const item: BatchItem = {
      id: 1,
      name: "sample.webp",
      bytes,
      format: "webp",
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
