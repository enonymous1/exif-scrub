import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bytesEqual } from "../src/lib/bytes";
import {
  exportDiffSummary,
  keptPredicate,
  metadataFields,
} from "../src/lib/fields";
import { supportFor } from "../src/lib/format";
import { gifImageBytes, parseGif, stripGifMetadata } from "../src/lib/gif";
import {
  buildExport,
  readMetadata,
  verifyExport,
} from "../src/lib/metadata";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

function extension(label: number, payloads: Uint8Array[]): Uint8Array {
  // Each payload is one sub-block here; the chain terminator comes
  // once, after the last payload.
  return new Uint8Array([
    0x21,
    label,
    ...payloads.flatMap((payload) => [payload.length, ...payload]),
    0,
  ]);
}

describe("GIF block parser (v0.6.3)", () => {
  it("parses the animated fixture: frames, delays, loop, extensions", () => {
    const info = parseGif(fixture("sample.gif"));
    expect(info.version).toBe("GIF89a");
    expect(info.width).toBe(120);
    expect(info.height).toBe(90);
    expect(info.frameCount).toBe(3);
    expect(info.delaysCs).toEqual([20, 30, 40]);
    expect(info.loopCount).toBe(0);
    const kinds = info.blocks.map((block) => block.kind);
    expect(kinds).toContain("loop");
    expect(kinds.filter((kind) => kind === "graphic-control")).toHaveLength(3);
    expect(kinds.filter((kind) => kind === "image")).toHaveLength(3);
    const metadata = info.blocks.filter((block) => block.kind === "metadata");
    expect(metadata.map((block) => block.extension)).toEqual([
      "comment",
      "xmp",
      "unknown-application",
    ]);
    expect(metadata[2]?.identifier).toBe("FICTIONAL01");
  });

  it("strip drops metadata blocks and keeps animation bytes identical", () => {
    const original = fixture("sample.gif");
    const stripped = stripGifMetadata(original);
    const info = parseGif(stripped);
    expect(info.blocks.some((block) => block.kind === "metadata")).toBe(false);
    expect(info.frameCount).toBe(3);
    expect(info.delaysCs).toEqual([20, 30, 40]);
    expect(info.loopCount).toBe(0);
    expect(bytesEqual(gifImageBytes(original), gifImageBytes(stripped))).toBe(
      true,
    );
    const text = Buffer.from(stripped).toString("latin1");
    expect(text).not.toContain("Fictional GIF comment");
    expect(text).not.toContain("Sample Photographer");
    expect(text).not.toContain("FICTIONAL01");
    expect(text).toContain("NETSCAPE2.0");
    // Stripping a stripped GIF is a byte-for-byte no-op.
    expect(bytesEqual(stripGifMetadata(stripped), stripped)).toBe(true);
  });

  it("drops plain text, ICC, and unknown extension labels", () => {
    const original = fixture("sample.gif");
    const grid = new Uint8Array(12);
    const planted = new Uint8Array([
      ...extension(0x01, [grid, new TextEncoder().encode("Plain fictional")]),
      ...extension(0xff, [
        new TextEncoder().encode("ICCRGBG1012"),
        new Uint8Array([1, 2, 3, 4]),
      ]),
      ...extension(0x99, [new TextEncoder().encode("mystery")]),
    ]);
    const withPlanted = new Uint8Array(original.length + planted.length);
    withPlanted.set(original.subarray(0, original.length - 1), 0);
    withPlanted.set(planted, original.length - 1);
    withPlanted[withPlanted.length - 1] = 0x3b;
    const info = parseGif(withPlanted);
    expect(
      info.blocks
        .filter((block) => block.kind === "metadata")
        .map((block) => block.extension),
    ).toEqual([
      "comment",
      "xmp",
      "unknown-application",
      "plain-text",
      "icc",
      "unknown-extension",
    ]);
    const stripped = stripGifMetadata(withPlanted);
    expect(parseGif(stripped).blocks.some((b) => b.kind === "metadata")).toBe(
      false,
    );
    expect(bytesEqual(gifImageBytes(withPlanted), gifImageBytes(stripped))).toBe(
      true,
    );
  });

  it("refuses malformed GIFs instead of guessing", () => {
    const original = fixture("sample.gif");
    const truncated = original.subarray(0, original.length - 40);
    expect(() => parseGif(truncated)).toThrow(/Corrupt GIF/);
    const trailing = new Uint8Array([...original, 0x00]);
    expect(() => parseGif(trailing)).toThrow(/trailer/);
    const noImage = new Uint8Array([
      ...new TextEncoder().encode("GIF89a"),
      1, 0, 1, 0, 0, 0, 0, 0x3b,
    ]);
    expect(() => parseGif(noImage)).toThrow(/no image/);
    const badIntroducer = new Uint8Array([
      ...new TextEncoder().encode("GIF89a"),
      1, 0, 1, 0, 0, 0, 0, 0x42, 0x3b,
    ]);
    expect(() => parseGif(badIntroducer)).toThrow(/introducer/);
    expect(() => stripGifMetadata(truncated)).toThrow(/Corrupt GIF/);
  });
});

describe("GIF strip export (v0.6.3)", () => {
  it("GIF is strip-only and fields list what will be removed", async () => {
    expect(supportFor("gif")).toBe("strip-only");
    const loaded = await readMetadata(fixture("sample.gif"), "gif");
    expect(loaded.support).toBe("strip-only");
    expect(loaded.supportReason).toBeNull();
    const names = loaded.fields.map((field) => field.name);
    expect(names).toContain("GifComment");
    expect(names).toContain("GifXmpPacket");
    expect(names).toContain("GifUnknownApplication");
    expect(names).toContain("GifFrameCount");
    expect(names).toContain("GifLoopCount");
    const comment = loaded.fields.find((field) => field.name === "GifComment");
    expect(comment?.value).toContain("Fictional GIF comment");
    expect(comment?.removal).toEqual({ kind: "extension", extension: "comment" });
    const unknown = loaded.fields.find(
      (field) => field.name === "GifUnknownApplication",
    );
    expect(unknown?.value).toContain("FICTIONAL01");
    expect(unknown?.risk).toBe("medium");
  });

  it("export verifies: removed gone, image bytes identical, counts parity", async () => {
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
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.keptMissing).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    expect(diff.removed).toBe(result.removedIds.length);
    expect(diff.removed).toBe(verification.removedVerified.length);
    expect(diff.kept).toBe(0);
    expect(diff.removed + diff.kept).toBe(
      metadataFields(loaded.fields).length,
    );
    const reparsed = await readMetadata(result.bytes, "gif");
    expect(metadataFields(reparsed.fields)).toHaveLength(0);
    expect(parseGif(result.bytes).frameCount).toBe(3);
  });

  it("malformed GIF downgrades to read-only with the reason", async () => {
    const original = fixture("sample.gif");
    const truncated = original.subarray(0, original.length - 40);
    const loaded = await readMetadata(truncated, "gif");
    expect(loaded.support).toBe("read-only");
    expect(loaded.supportReason).toMatch(/Corrupt GIF/);
    expect(loaded.warnings.join(" ")).toContain("read-only");
    expect(() => buildExport(truncated, "gif", loaded, new Set(), {})).toThrow(
      /Corrupt GIF/,
    );
  });

  it("metadata-free GIF is a verified copy, not an error", async () => {
    const stripped = stripGifMetadata(fixture("sample.gif"));
    const loaded = await readMetadata(stripped, "gif");
    expect(loaded.support).toBe("strip-only");
    expect(metadataFields(loaded.fields)).toHaveLength(0);
    const result = buildExport(stripped, "gif", loaded, new Set(), {});
    expect(bytesEqual(result.bytes, stripped)).toBe(true);
    expect(result.removedIds).toHaveLength(0);
  });
});
