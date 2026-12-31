import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bytesEqual } from "../src/lib/bytes";
import { detectFormat } from "../src/lib/format";
import {
  parsePngChunks,
  parseWebpChunks,
  pngChunkTypes,
  pngImageBytes,
  stripPngMetadata,
  stripWebpMetadata,
  webpChunkTypes,
  webpImageBytes,
} from "../src/lib/pngwebp";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

describe("format detection", () => {
  it("detects by magic bytes", () => {
    expect(detectFormat(fixture("sample.jpg"))).toBe("jpeg");
    expect(detectFormat(fixture("sample.png"))).toBe("png");
    expect(detectFormat(fixture("sample.webp"))).toBe("webp");
    expect(detectFormat(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe("gif");
    expect(detectFormat(new Uint8Array([1, 2, 3, 4]))).toBe("unknown");
  });
});

describe("PNG stripping", () => {
  it("drops text chunks, keeps image data identical", () => {
    const original = fixture("sample.png");
    expect(pngChunkTypes(original)).toContain("tEXt");
    const out = stripPngMetadata(original);
    const types = pngChunkTypes(out);
    expect(types).not.toContain("tEXt");
    expect(types).not.toContain("iTXt");
    expect(types).not.toContain("eXIf");
    expect(types[0]).toBe("IHDR");
    expect(types[types.length - 1]).toBe("IEND");
    expect(bytesEqual(pngImageBytes(original), pngImageBytes(out))).toBe(true);
    // Chunks remain well-formed after stripping.
    expect(parsePngChunks(out).length).toBeGreaterThan(2);
  });
});

describe("WebP stripping", () => {
  it("drops EXIF/XMP, clears their flags, keeps ICCP and unknown", () => {
    const original = fixture("sample.webp");
    expect(webpChunkTypes(original)).toContain("EXIF");
    const out = stripWebpMetadata(original);
    const types = webpChunkTypes(out);
    expect(types).not.toContain("EXIF");
    expect(types).not.toContain("XMP ");
    expect(types).toContain("VP8 ");
    // Old strip semantics: profile and unknown chunks survive;
    // the full export presets decide those per field instead.
    expect(types).toContain("ICCP");
    expect(types).toContain("zzzz");
    const vp8x = parseWebpChunks(out).find((chunk) => chunk.type === "VP8X");
    expect(vp8x).toBeDefined();
    expect((out[vp8x!.dataStart] ?? 0) & 0x08).toBe(0);
    expect((out[vp8x!.dataStart] ?? 0) & 0x04).toBe(0);
    expect((out[vp8x!.dataStart] ?? 0) & 0x20).toBe(0x20);
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    expect(view.getUint32(4, true)).toBe(out.length - 8);
    expect(bytesEqual(webpImageBytes(original), webpImageBytes(out))).toBe(true);
  });
});
