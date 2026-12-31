import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readText } from "./helpers";
import { crc32 } from "../src/lib/bytes";
import { classifyField, groupFor } from "../src/lib/fields";
import {
  FORMAT_LABELS,
  SUPPORT_PILLS,
  supportFor,
  type ImageFormat,
} from "../src/lib/format";
import { buildExport, readMetadata, verifyExport } from "../src/lib/metadata";
import {
  buildPngChunk,
  parsePngChunks,
  pngChunkTypes,
  pngImageBytes,
} from "../src/lib/pngwebp";
import { PNG_SAMPLE_TEXT, injectPngSampleMetadata } from "../src/lib/sample";
import { makeSampleHeic } from "../src/lib/sample-heic";
import {
  heicImageBytes,
  heicMetadataZeroed,
  parseHeic,
  stripHeicMetadata,
} from "../src/lib/isobmff";
import { bytesEqual } from "../src/lib/bytes";

const ROOT = join(__dirname, "..");
const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

describe("dropzone support pills (v0.6.2)", () => {
  it("group every format by its real support level", () => {
    const seen: ImageFormat[] = [];
    for (const pill of SUPPORT_PILLS) {
      for (const format of pill.formats) {
        expect(supportFor(format), format).toBe(pill.support);
        expect(pill.text).toContain(FORMAT_LABELS[format]);
        seen.push(format);
      }
    }
    expect(seen.sort()).toEqual(
      ["avif", "gif", "heic", "jpeg", "mov", "mp4", "png", "tiff", "webp"].sort(),
    );
    expect(SUPPORT_PILLS.map((pill) => pill.text)).toEqual([
      "JPEG, PNG, WebP, TIFF: view, edit, export",
      "HEIC/HEIF, AVIF, GIF, MP4, MOV: view and strip",
    ]);
  });

  it("restaged card keeps settled behavior and honest copy", () => {
    const app = readText(join(ROOT, "src/App.tsx"));
    const css = readText(join(ROOT, "src/styles.css"));
    // One self-contained card: pills, privacy line, samples inside.
    expect(app).toContain('className="support-pills"');
    expect(app).toContain('className="dropzone-privacy"');
    expect(app).toContain("connect-src &apos;none&apos;");
    // Accessible name is the visible label (axe
    // label-content-name-mismatch caught an aria-label version).
    expect(app).toContain('["jpeg", "JPEG"]');
    expect(app).toContain('["png", "PNG"]');
    expect(app).toContain('["heic", "HEIC"]');
    expect(app).toContain("<strong>{label} sample</strong>");
    // Tile subtext derives from supportFor: HEIC strip-only can
    // never borrow the full-format wording.
    expect(app).toContain('supportFor(variant) === "full"');
    expect(app).toContain('"view, edit, export"');
    expect(app).toContain('"view and strip"');
    expect(supportFor("heic")).toBe("strip-only");
    // HEIC bytes ride a lazy chunk, never a fetched asset.
    expect(app).toContain('await import("./lib/sample-heic")');
    expect(app).toContain("HEIC preview varies by browser");
    expect(app).not.toContain("Drawn in your browser");
    expect(app).not.toContain('aria-label="Try the fictional');
    expect(app).toContain("sampleThumbnailDataUrl");
    // Outside rows retired; Clear stays reachable when loaded.
    expect(app).not.toContain("trust-row");
    expect(app).not.toContain("sample-row");
    expect(css).not.toContain(".trust-row");
    expect(css).not.toContain(".sample-row");
    expect(app).toContain('"Clear all" : "Clear photo"');
    // Button-only picker: the dropzone section itself has no click
    // handler, and pills are a plain list, not buttons.
    const dropzone = app.slice(
      app.indexOf('<section className="dropzone"'),
      app.indexOf('<p className="status"'),
    );
    expect(dropzone.split("\n")[0]).not.toContain("onClick");
    expect(dropzone.match(/fileInputRef\.current\?\.click\(\)/g)).toHaveLength(1);
    expect(dropzone).toContain('<ul className="support-pills"');
    expect(dropzone).not.toContain("100%");
    // Privacy check uses the accent, never an anatomy or risk green.
    const privacyCss = css.slice(css.indexOf(".dropzone-privacy svg"));
    expect(privacyCss.slice(0, 200)).toContain("color: var(--accent)");
  });
});

describe("PNG sample (v0.6.2, full since v0.6.6)", () => {
  it("buildPngChunk writes length, type, data, and a valid CRC", () => {
    const chunk = buildPngChunk("tEXt", new TextEncoder().encode("Author\0Sample"));
    const parsed = parsePngChunks(
      new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
        ...chunk,
      ]),
    );
    expect(parsed[0]?.type).toBe("tEXt");
    const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    expect(view.getUint32(chunk.length - 4, false)).toBe(
      crc32(chunk.subarray(4, chunk.length - 4)),
    );
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("plants text chunks and bare-TIFF eXIf that read, export, and verify", async () => {
    const base = fixture("sample.png");
    const sample = injectPngSampleMetadata(base);
    const types = pngChunkTypes(sample);
    expect(types[0]).toBe("IHDR");
    expect(types.filter((type) => type === "tEXt").length).toBeGreaterThanOrEqual(
      PNG_SAMPLE_TEXT.length,
    );
    expect(types).toContain("eXIf");
    expect(types[types.length - 1]).toBe("IEND");

    const loaded = await readMetadata(sample, "png");
    const names = loaded.fields.map((field) => field.name);
    expect(names).toContain("Author");
    expect(names).toContain("parameters");
    const prompt = loaded.fields.find((field) => field.name === "parameters");
    expect(prompt?.value).toContain("fictional mountains at Null Island");
    expect(prompt?.risk).toBe("medium");
    expect(prompt?.group).toBe("Description & rights");

    const result = buildExport(sample, "png", loaded, new Set(), {});
    const verification = await verifyExport(
      sample,
      result.bytes,
      "png",
      loaded,
      result,
    );
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
    const outTypes = pngChunkTypes(result.bytes);
    expect(outTypes).not.toContain("tEXt");
    expect(outTypes).not.toContain("eXIf");
    expect(Buffer.from(result.bytes).toString("latin1")).not.toContain(
      "fictional mountains",
    );
    expect(pngImageBytes(result.bytes)).toEqual(pngImageBytes(sample));
  });

  it("classifies the AI prompt keyword as a description field", () => {
    expect(classifyField("parameters", "Other metadata").risk).toBe("medium");
    expect(groupFor("parameters", "ihdr")).toBe("Description & rights");
    expect(groupFor("Author", "ihdr")).toBe("Camera & identity");
  });
});

describe("HEIC sample (v0.6.15)", () => {
  it("lazy bytes parse, list planted fields, strip and verify", async () => {
    const sample = makeSampleHeic();
    expect(sample).toEqual(fixture("sample.heic"));
    const info = parseHeic(sample);
    expect(info.width).toBe(160);
    expect(info.thumbnailItemIds).toEqual([5]);
    const loaded = await readMetadata(sample, "heic");
    const labels = loaded.fields.map((field) => field.label).join(" ");
    expect(labels).toContain("Artist");
    const text = Buffer.from(sample).toString("latin1");
    expect(text).toContain("Sample Photographer");
    expect(text).toContain("FICTIONAL-0001");
    const stripped = stripHeicMetadata(sample);
    expect(stripped.length).toBe(sample.length);
    expect(bytesEqual(heicImageBytes(sample), heicImageBytes(stripped))).toBe(true);
    expect(heicMetadataZeroed(stripped)).toBe(true);
    const result = buildExport(sample, "heic", loaded, new Set(), {});
    const verification = await verifyExport(sample, result.bytes, "heic", loaded, result);
    expect(verification.removedStillPresent).toEqual([]);
    expect(verification.pixelIdentical).toBe(true);
  });
});
