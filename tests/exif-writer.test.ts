import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keepSetForPreset } from "../src/lib/fields";
import {
  asciiEntry,
  byteEntry,
  decodeEntry,
  deleteEntry,
  emptyParsedExif,
  findEntry,
  longEntry,
  parseExifEntries,
  rationalEntry,
  serializeExif,
  setEntry,
  shortEntry,
  undefinedEntry,
} from "../src/lib/exif-writer";
import { exifPayloadOf, jpegScanBytes, listExifTags, spliceJpeg } from "../src/lib/jpeg";
import { buildExport, readMetadata, verifyExport } from "../src/lib/metadata";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

describe("own EXIF writer (v0.4.0)", () => {
  it("sample Share-safe: 33 removed gone, 16 kept present, pixels identical", async () => {
    const bytes = fixture("sample.jpg");
    const loaded = await readMetadata(bytes, "jpeg");
    const keep = keepSetForPreset(loaded.fields, "share-safe");
    const result = buildExport(bytes, "jpeg", loaded, keep, {});
    const verification = await verifyExport(bytes, result.bytes, "jpeg", loaded, result);
    expect(verification.removedVerified).toHaveLength(33);
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.keptPresent).toHaveLength(16);
    expect(verification.keptMissing).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
  });

  it("Strip everything emits no EXIF segment", async () => {
    const bytes = fixture("sample.jpg");
    const loaded = await readMetadata(bytes, "jpeg");
    const keep = keepSetForPreset(loaded.fields, "strip-all");
    const result = buildExport(bytes, "jpeg", loaded, keep, {});
    expect(exifPayloadOf(result.bytes)).toBeNull();
    expect(jpegScanBytes(result.bytes)).toEqual(jpegScanBytes(bytes));
  });

  it("Edit only with no edits preserves the EXIF segment byte-for-byte", async () => {
    const bytes = fixture("sample.jpg");
    const loaded = await readMetadata(bytes, "jpeg");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const result = buildExport(bytes, "jpeg", loaded, keep, {});
    expect(result.exifRewritten).toBe(false);
    expect(exifPayloadOf(result.bytes)).toEqual(exifPayloadOf(bytes));
  });

  it("Artist and GPS latitude edits round-trip, scan bytes unchanged", async () => {
    const bytes = fixture("sample.jpg");
    const loaded = await readMetadata(bytes, "jpeg");
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const artist = loaded.fields.find((f) => f.name === "Artist")!;
    const lat = loaded.fields.find((f) => f.name === "GPSLatitude")!;
    const result = buildExport(bytes, "jpeg", loaded, keep, {
      [artist.id]: "Writer Photographer",
      [lat.id]: "38.3032",
    });
    const reparsed = await readMetadata(result.bytes, "jpeg");
    expect(reparsed.fields.find((f) => f.name === "Artist")?.value).toContain(
      "Writer Photographer",
    );
    expect(reparsed.fields.find((f) => f.name === "GPSLatitude")?.value).toContain(
      "38.303200",
    );
    expect(jpegScanBytes(result.bytes)).toEqual(jpegScanBytes(bytes));
  });

  it("add-field on a photo with no EXIF creates a valid block", async () => {
    const bytes = fixture("plain.jpg");
    const loaded = await readMetadata(bytes, "jpeg");
    const result = buildExport(bytes, "jpeg", loaded, new Set(), {
      "exif:0th:315": "Added Artist",
    });
    const reparsed = await readMetadata(result.bytes, "jpeg");
    expect(reparsed.fields.find((f) => f.name === "Artist")?.value).toContain(
      "Added Artist",
    );
    expect(jpegScanBytes(result.bytes)).toEqual(jpegScanBytes(bytes));
  });

  it("unknown tag is listed, Share-safe removes it, keeping preserves it byte-for-byte", async () => {
    const bytes = fixture("sample.jpg");
    const parsed = parseExifEntries(exifPayloadOf(bytes)!);
    setEntry(parsed, "0th", undefinedEntry(0xc001, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])));
    const injected = spliceJpeg(bytes, {
      exifPayload: serializeExif(parsed),
      dropKinds: new Set(),
    });
    const loaded = await readMetadata(injected, "jpeg");
    const unknown = loaded.fields.find((f) => f.name === "UnknownTag49153");
    expect(unknown).toBeTruthy();
    expect(unknown?.risk).toBe("medium");
    expect(loaded.warnings.join(" ")).toContain("preserves it byte-for-byte");

    const shareSafe = keepSetForPreset(loaded.fields, "share-safe");
    expect(shareSafe.has(unknown!.id)).toBe(false);
    const stripped = buildExport(injected, "jpeg", loaded, shareSafe, {});
    expect(
      listExifTags(exifPayloadOf(stripped.bytes)!).some((r) => r.tag === 0xc001),
    ).toBe(false);

    const keep = new Set(shareSafe);
    keep.add(unknown!.id);
    const kept = buildExport(injected, "jpeg", loaded, keep, {});
    const reparsed = parseExifEntries(exifPayloadOf(kept.bytes)!);
    expect(findEntry(reparsed, "0th", 0xc001)?.data).toEqual(
      new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
    );
  });

  it("MakerNote raw bytes survive a rewrite that keeps it", async () => {
    const bytes = fixture("sample.jpg");
    const loaded = await readMetadata(bytes, "jpeg");
    const before = parseExifEntries(exifPayloadOf(bytes)!);
    const makerBefore = findEntry(before, "Exif", 37500);
    expect(makerBefore).toBeTruthy();
    const keep = keepSetForPreset(loaded.fields, "edit-only");
    const artist = loaded.fields.find((f) => f.name === "Artist")!;
    const result = buildExport(bytes, "jpeg", loaded, keep, { [artist.id]: "X" });
    const after = parseExifEntries(exifPayloadOf(result.bytes)!);
    expect(findEntry(after, "Exif", 37500)?.data).toEqual(makerBefore!.data);
  });

  it("thumbnail kept byte-identical, removed under Share-safe", async () => {
    const bytes = fixture("sample.jpg");
    const loaded = await readMetadata(bytes, "jpeg");
    const before = parseExifEntries(exifPayloadOf(bytes)!);
    expect(before.thumbnail).toBeTruthy();

    const keepAll = keepSetForPreset(loaded.fields, "edit-only");
    const artist = loaded.fields.find((f) => f.name === "Artist")!;
    const kept = buildExport(bytes, "jpeg", loaded, keepAll, { [artist.id]: "Y" });
    expect(parseExifEntries(exifPayloadOf(kept.bytes)!).thumbnail).toEqual(
      before.thumbnail,
    );

    const shareSafe = keepSetForPreset(loaded.fields, "share-safe");
    const removed = buildExport(bytes, "jpeg", loaded, shareSafe, {});
    const payload = exifPayloadOf(removed.bytes);
    if (payload) {
      const reparsed = parseExifEntries(payload);
      expect(reparsed.thumbnail).toBeNull();
      expect(reparsed.ifds.get("1st") ?? []).toHaveLength(0);
    }
    const fields = await readMetadata(removed.bytes, "jpeg");
    expect(fields.fields.some((f) => f.id === "exif:thumbnail")).toBe(false);
  });

  it("per-IFD deletion prunes empty sub-IFD pointers", async () => {
    const bytes = fixture("sample.jpg");
    const loaded = await readMetadata(bytes, "jpeg");
    // Keep only 0th fields: GPS and Exif IFDs must vanish with pointers.
    const keep = new Set(
      loaded.fields
        .filter((f) => f.removal.kind === "exif-tag" && f.removal.ifd === "0th")
        .map((f) => f.id),
    );
    const result = buildExport(bytes, "jpeg", loaded, keep, {});
    const tags = listExifTags(exifPayloadOf(result.bytes)!);
    expect(tags.some((r) => r.ifd === "GPS")).toBe(false);
    expect(tags.some((r) => r.ifd === "Exif")).toBe(false);
    expect(tags.some((r) => r.tag === 34665 || r.tag === 34853)).toBe(false);
  });

  it("Interop pointer is re-emitted when Interop entries remain", () => {
    const parsed = emptyParsedExif();
    setEntry(parsed, "0th", asciiEntry(271, "SampleCam"));
    setEntry(parsed, "Exif", asciiEntry(36867, "2026:01:02 03:04:05"));
    setEntry(parsed, "Interop", asciiEntry(1, "R98"));
    const payload = serializeExif(parsed)!;
    const tags = listExifTags(payload);
    expect(tags.some((r) => r.ifd === "Interop" && r.tag === 1)).toBe(true);
    expect(tags.some((r) => r.tag === 40965)).toBe(true);
    const reparsed = parseExifEntries(payload);
    expect(decodeEntry(findEntry(reparsed, "Interop", 1)!)).toBe("R98");
  });

  it("empty parsed EXIF serializes to null", () => {
    expect(serializeExif(emptyParsedExif())).toBeNull();
    const parsed = emptyParsedExif();
    setEntry(parsed, "GPS", byteEntry(0, [2, 3, 0, 0]));
    deleteEntry(parsed, "GPS", 0);
    expect(serializeExif(parsed)).toBeNull();
  });

  it("segment limit: oversized rebuild is refused with a clear error", () => {
    const parsed = emptyParsedExif();
    setEntry(parsed, "0th", asciiEntry(271, "SampleCam"));
    parsed.thumbnail = new Uint8Array(70000);
    expect(() => serializeExif(parsed)).toThrow(/65,533/);
  });

  it("malformed declared counts are refused before allocation", () => {
    const bytes = fixture("sample.jpg");
    const corrupt = (mutate: (view: DataView, ifd0: number, le: boolean) => void) => {
      const payload = new Uint8Array(exifPayloadOf(bytes)!);
      const tiff = payload.subarray(6);
      const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
      const le = tiff[0] === 0x49;
      mutate(view, view.getUint32(4, le), le);
      return payload;
    };
    // Entry count 0xFFFF.
    expect(() =>
      parseExifEntries(corrupt((v, ifd0, le) => v.setUint16(ifd0, 0xffff, le))),
    ).toThrow();
    // Value count 0xFFFFFFFF (the heap-exhaustion class).
    const start = performance.now();
    expect(() =>
      parseExifEntries(
        corrupt((v, ifd0, le) => v.setUint32(ifd0 + 2 + 4, 0xffffffff, le)),
      ),
    ).toThrow();
    expect(performance.now() - start).toBeLessThan(100);
    // Self-looping next-IFD offset.
    expect(() =>
      parseExifEntries(
        corrupt((v, ifd0, le) => {
          const count = v.getUint16(ifd0, le);
          v.setUint32(ifd0 + 2 + count * 12, ifd0, le);
        }),
      ),
    ).toThrow();
    // Value offset past end of block.
    expect(() =>
      parseExifEntries(
        corrupt((v, ifd0, le) => v.setUint32(ifd0 + 2 + 8, 0xffffff00, le)),
      ),
    ).toThrow();
  });

  it("big-endian input parses, normalizes, and round-trips", () => {
    const be = new Uint8Array([
      0x45, 0x78, 0x69, 0x66, 0, 0,
      0x4d, 0x4d, 0, 42, 0, 0, 0, 8,
      0, 2,
      0x01, 0x0f, 0, 2, 0, 0, 0, 6, 0, 0, 0, 38,
      0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 1, 0, 0,
      0, 0, 0, 0,
      0x54, 0x72, 0x69, 0x61, 0x6c, 0,
    ]);
    const parsed = parseExifEntries(be);
    expect(decodeEntry(findEntry(parsed, "0th", 271)!)).toBe("Trial");
    expect(findEntry(parsed, "0th", 274)?.data).toEqual(new Uint8Array([1, 0]));
    const reparsed = parseExifEntries(serializeExif(parsed)!);
    expect(decodeEntry(findEntry(reparsed, "0th", 274)!)).toBe(1);
  });

  it("entry constructors and decoder cover the typed shapes", () => {
    expect(decodeEntry(asciiEntry(271, "SampleCam"))).toBe("SampleCam");
    expect(decodeEntry(shortEntry(274, 1))).toBe(1);
    expect(decodeEntry(shortEntry(258, [8, 8, 8]))).toEqual([8, 8, 8]);
    expect(decodeEntry(longEntry(40962, 1200))).toBe(1200);
    expect(decodeEntry(byteEntry(0, [2, 3, 0, 0]))).toEqual([2, 3, 0, 0]);
    expect(decodeEntry(rationalEntry(282, [72, 1]))).toEqual([72, 1]);
    expect(decodeEntry(rationalEntry(2, [[38, 1], [18, 1], [1152, 100]]))).toEqual([
      [38, 1],
      [18, 1],
      [1152, 100],
    ]);
  });

  it("entries serialize in tag order with even-aligned values", () => {
    const parsed = emptyParsedExif();
    setEntry(parsed, "0th", asciiEntry(315, "Odd!")); // 5 bytes with NUL
    setEntry(parsed, "0th", asciiEntry(271, "SampleCam"));
    setEntry(parsed, "0th", shortEntry(274, 6));
    const payload = serializeExif(parsed)!;
    const tags = listExifTags(payload).filter((r) => r.ifd === "0th");
    expect(tags.map((r) => r.tag)).toEqual([271, 274, 315]);
    const reparsed = parseExifEntries(payload);
    expect(decodeEntry(findEntry(reparsed, "0th", 315)!)).toBe("Odd!");
  });
});
