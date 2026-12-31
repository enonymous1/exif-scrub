import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  batchEntryName,
  buildManifest,
  processBatch,
  sanitizeBaseName,
  summarizeBatchItem,
  zipFileName,
  type BatchItem,
  type BatchPreset,
} from "../src/lib/batch";
import { keepSetForPreset } from "../src/lib/fields";
import { detectFormat } from "../src/lib/format";
import { buildExport, readMetadata } from "../src/lib/metadata";
import { buildZipParts, crc32, dosDateTime } from "../src/lib/zip";
import { readText } from "./helpers";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

let nextId = 1;
async function item(name: string, bytes: Uint8Array): Promise<BatchItem> {
  const format = detectFormat(bytes);
  if (format === "unknown") {
    return { id: nextId++, name, bytes, format, metadata: null, error: "unreadable", previewUrl: null };
  }
  return {
    id: nextId++,
    name,
    bytes,
    format,
    metadata: await readMetadata(bytes, format),
    error: null,
    previewUrl: null,
  };
}

const concat = (parts: Uint8Array[]) => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

/** Independent central-directory parse (not the writer's own code). */
function parseZip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  expect(view.getUint32(eocd, true)).toBe(0x06054b50);
  const count = view.getUint16(eocd + 10, true);
  let cursor = view.getUint32(eocd + 16, true);
  const entries: { name: string; size: number; crc: number; flags: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    expect(view.getUint32(cursor, true)).toBe(0x02014b50);
    const flags = view.getUint16(cursor + 8, true);
    const crc = view.getUint32(cursor + 16, true);
    const size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extra = view.getUint16(cursor + 30, true);
    const comment = view.getUint16(cursor + 32, true);
    const name = new TextDecoder().decode(
      bytes.subarray(cursor + 46, cursor + 46 + nameLength),
    );
    entries.push({ name, size, crc, flags });
    cursor += 46 + nameLength + extra + comment;
  }
  return entries;
}

describe("ZIP writer", () => {
  it("CRC-32 known vector", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("round-trips Unicode names and empty entries, UTF-8 flag set", () => {
    const parts = buildZipParts([
      { name: "café-写真-clean.jpg", data: fixture("sample.jpg") },
      { name: "empty.txt", data: new Uint8Array(0) },
    ]);
    const entries = parseZip(concat(parts));
    expect(entries.map((entry) => entry.name)).toEqual([
      "café-写真-clean.jpg",
      "empty.txt",
    ]);
    expect((entries[0]?.flags ?? 0) & 0x0800).toBe(0x0800);
    expect(entries[1]?.size).toBe(0);
    expect(entries[0]?.crc).toBe(crc32(fixture("sample.jpg")));
  });

  it("clamps DOS dates to 1980-2107", () => {
    expect(dosDateTime(new Date(1970, 0, 1)).day >> 9).toBe(0);
    expect(dosDateTime(new Date(2200, 0, 1)).day >> 9).toBe(2107 - 1980);
  });

  it("stops honestly past entry bound instead of truncating", () => {
    const many = Array.from({ length: 65536 }, (_, i) => ({
      name: `${i}.jpg`,
      data: new Uint8Array(0),
    }));
    expect(() => buildZipParts(many)).toThrow(/65535/);
  });
});

describe("batch naming", () => {
  it("dedupes in queue order, case-insensitively", async () => {
    const taken = new Set<string>();
    const a = await item("IMG.jpg", fixture("sample.jpg"));
    const b = await item("img.JPG", fixture("sample.jpg"));
    const c = await item("IMG.jpg", fixture("sample.jpg"));
    expect(batchEntryName(a, 3, taken)).toBe("IMG-clean.jpg");
    expect(batchEntryName(b, 3, taken)).toBe("img-clean-2.jpg");
    expect(batchEntryName(c, 0, taken)).toBe("IMG-copy.jpg");
  });

  it("strips separators and control characters, keeps Unicode", () => {
    expect(sanitizeBaseName("a/b\\c:d.jpg")).toBe("a-b-c-d");
    expect(sanitizeBaseName("café.jpg")).toBe("café");
    expect(sanitizeBaseName(".jpg")).toBe("photo");
  });

  it("ZIP name uses local date", () => {
    expect(zipFileName(new Date(2026, 11, 30))).toBe(
      "exif-scrub-cleaned-2026-12-30.zip",
    );
  });
});

describe("prediction parity", () => {
  const fixtures = ["sample.jpg", "plain.jpg", "sample.png", "sample.webp", "sample.gif", "sample.avif"];
  const presets: BatchPreset[] = ["share-safe", "strip-all", "edit-only"];
  for (const name of fixtures) {
    for (const preset of presets) {
      it(`${name} under ${preset}: row counts equal export counts`, async () => {
        const entry = await item(name, fixture(name));
        const summary = summarizeBatchItem(entry, preset);
        const keep = keepSetForPreset(entry.metadata?.fields ?? [], preset);
        const result = buildExport(
          entry.bytes,
          entry.format,
          entry.metadata as NonNullable<typeof entry.metadata>,
          keep,
          {},
        );
        expect(summary.removed).toBe(result.removedIds.length);
        expect(summary.kept).toBe(result.keptIds.length);
      });
    }
  }
});

describe("exclusion honesty and processing", () => {
  it("GIF enters cleaned; malformed and corrupt rows never enter the ZIP", async () => {
    const gif = new Uint8Array([
      ...new TextEncoder().encode("GIF89a"),
      1, 0, 1, 0, 0, 0, 0, 0x3b,
    ]);
    const items = [
      await item("sample.jpg", fixture("sample.jpg")),
      await item("plain.jpg", fixture("plain.jpg")),
      await item("anim.gif", fixture("sample.gif")),
      await item("broken.gif", gif),
      await item("junk.bin", new Uint8Array([1, 2, 3, 4])),
    ];
    const outcome = await processBatch(items, "share-safe", {
      includeManifest: true,
      yieldControl: async () => {},
    });
    expect(outcome.cancelled).toBe(false);
    expect(outcome.included).toBe(3);
    expect(outcome.excluded).toBe(2);
    expect(outcome.parts).not.toBeNull();
    const names = parseZip(concat(outcome.parts as Uint8Array[])).map((e) => e.name);
    expect(names).toContain("sample-clean.jpg");
    expect(names).toContain("plain-copy.jpg");
    expect(names).toContain("exif-scrub-report.json");
    expect(names).toContain("anim-clean.gif");
    expect(names.some((name) => name.includes("broken"))).toBe(false);
    expect(names.some((name) => name.includes("junk"))).toBe(false);
    const excluded = outcome.results.filter((r) => r.status === "excluded");
    expect(excluded.every((r) => r.reason)).toBe(true);
  });

  it("cancel leaves no partial ZIP", async () => {
    const items = [
      await item("a.jpg", fixture("sample.jpg")),
      await item("b.jpg", fixture("sample.jpg")),
    ];
    let checks = 0;
    const outcome = await processBatch(items, "share-safe", {
      includeManifest: true,
      isCancelled: () => (checks += 1) > 1,
      yieldControl: async () => {},
    });
    expect(outcome.cancelled).toBe(true);
    expect(outcome.parts).toBeNull();
  });

  it("manifest carries labels, never values", async () => {
    const items = [await item("sample.jpg", fixture("sample.jpg"))];
    const outcome = await processBatch(items, "share-safe", {
      includeManifest: true,
      yieldControl: async () => {},
    });
    const manifest = buildManifest(items, "share-safe", outcome.results);
    expect(manifest).not.toContain("FICTIONAL-0001");
    expect(manifest).not.toContain("Sample Photographer");
    expect(manifest).toContain("GPS");
    const parsed = JSON.parse(manifest) as { files: { verified: boolean }[] };
    expect(parsed.files[0]?.verified).toBe(true);
  });
});

describe("count routing (source guard)", () => {
  it("picker is multiple and handlers take all files", () => {
    const app = readText(join(__dirname, "..", "src", "App.tsx"));
    expect(app).toContain("multiple");
    expect(app).toContain("loadFiles");
    expect(app).toContain("Back to batch");
    expect(app).toContain("Download ZIP");
  });
});
