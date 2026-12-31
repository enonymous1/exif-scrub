import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { processBatch, summarizeBatchItem, type BatchItem } from "../src/lib/batch";
import { metadataFields } from "../src/lib/fields";
import {
  ALL_FORMAT_ORDER,
  FORMAT_ORDER,
  MATRIX_ROWS,
  SUPPORT_PILLS,
  detectFormat,
  extensionFor,
  mimeTypeFor,
  supportFor,
} from "../src/lib/format";
import { FORMATS } from "../src/lib/history";
import { buildExport, readMetadata, verifyExport } from "../src/lib/metadata";
import {
  VIDEO_MAX_BYTES,
  parseVideo,
  stripVideoMetadata,
  videoMdatBytes,
  videoStripProof,
} from "../src/lib/mp4";
import { readText } from "./helpers";

const ROOT = join(__dirname, "..");
const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));
const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

/* Synthetic box builder for shapes the ffmpeg fixtures do not
   cover: fragmented, encrypted, external references, timed
   metadata tracks, co64, faststart. All values fictional. */
function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value);
  return out;
}
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}
function box(type: string, payload: Uint8Array): Uint8Array {
  return concat([u32(8 + payload.length), new TextEncoder().encode(type), payload]);
}
function fullBox(type: string, payload: Uint8Array): Uint8Array {
  return box(type, concat([new Uint8Array(4), payload]));
}
const MAC_DATE = 2082844800 + 1767310000; // a fictional 2026 date

function headerBox(type: string, extra: Uint8Array): Uint8Array {
  return fullBox(type, concat([u32(MAC_DATE), u32(MAC_DATE), extra]));
}

interface SyntheticOptions {
  fragmented?: boolean;
  encrypted?: boolean;
  external?: boolean;
  timedTrack?: boolean;
  co64?: boolean;
  faststart?: boolean;
  unknownStbl?: boolean;
}

function syntheticVideo(options: SyntheticOptions = {}): Uint8Array {
  const sampleBytes = new Uint8Array(64).map((_, i) => (i * 7) % 251);
  const buildMoov = (chunkOffset: number): Uint8Array => {
    const stsdEntry = box(
      "avc1",
      concat([new Uint8Array(78)]),
    );
    const stbl = box(
      "stbl",
      concat([
        fullBox("stsd", concat([u32(1), stsdEntry])),
        fullBox("stts", concat([u32(1), u32(2), u32(100)])),
        fullBox("stsc", concat([u32(1), u32(1), u32(2), u32(1)])),
        fullBox("stsz", concat([u32(0), u32(2), u32(32), u32(32)])),
        options.co64
          ? fullBox("co64", concat([u32(1), u32(0), u32(chunkOffset)]))
          : fullBox("stco", concat([u32(1), u32(chunkOffset)])),
        ...(options.unknownStbl ? [box("zzzz", new Uint8Array(4))] : []),
      ]),
    );
    const drefEntry = fullBox(
      "url ",
      options.external ? new TextEncoder().encode("file:///fictional.mov\0") : new Uint8Array(0),
    );
    if (!options.external) drefEntry[11] = 1; // self-contained flag
    const minf = box(
      "minf",
      concat([
        fullBox("vmhd", new Uint8Array(8)),
        box("dinf", fullBox("dref", concat([u32(1), drefEntry]))),
        stbl,
      ]),
    );
    const hdlr = fullBox(
      "hdlr",
      concat([
        u32(0),
        new TextEncoder().encode(options.timedTrack ? "meta" : "vide"),
        new Uint8Array(12),
        new TextEncoder().encode("FictionalHandler\0"),
      ]),
    );
    const mdhd = headerBox(
      "mdhd",
      concat([u32(1000), u32(2000), new Uint8Array(4)]),
    );
    const tkhdPayload = new Uint8Array(84);
    const tkhdView = new DataView(tkhdPayload.buffer);
    tkhdView.setUint32(4, MAC_DATE);
    tkhdView.setUint32(8, MAC_DATE);
    tkhdView.setUint32(12, 1);
    tkhdView.setUint32(76, 128 * 65536);
    tkhdView.setUint32(80, 96 * 65536);
    const trak = box(
      "trak",
      concat([
        box("tkhd", tkhdPayload),
        box("mdia", concat([mdhd, hdlr, minf])),
      ]),
    );
    const keys = fullBox(
      "keys",
      concat([
        u32(2),
        box("mdta", new TextEncoder().encode("com.apple.quicktime.make")),
        box("mdta", new TextEncoder().encode("com.apple.quicktime.location.ISO6709")),
      ].map((entry, index) => {
        if (index === 0) return entry;
        // keys entries are size + namespace + name, not boxes.
        const out = new Uint8Array(entry.length);
        out.set(entry);
        return out;
      })),
    );
    const ilstItem = (index: number, value: string) => {
      const typeBytes = u32(index);
      const data = box(
        "data",
        concat([u32(1), u32(0), new TextEncoder().encode(value)]),
      );
      return concat([u32(8 + data.length), typeBytes, data]);
    };
    const meta = fullBox(
      "meta",
      concat([
        fullBox("hdlr", concat([u32(0), new TextEncoder().encode("mdir"), new Uint8Array(12)])),
        keys,
        box("ilst", concat([
          ilstItem(1, "FictionalMake"),
          ilstItem(2, "+00.0000+000.0000/"),
        ])),
      ]),
    );
    const mvhd = headerBox(
      "mvhd",
      concat([u32(1000), u32(2000), new Uint8Array(80)]),
    );
    return box(
      "moov",
      concat([
        mvhd,
        trak,
        ...(options.fragmented ? [box("mvex", fullBox("trex", new Uint8Array(20)))] : []),
        ...(options.encrypted ? [box("pssh", new Uint8Array(32))] : []),
        box(
          "udta",
          concat([
            meta,
            concat([
              u32(8 + 18),
              new Uint8Array([0xa9, 0x78, 0x79, 0x7a]),
              new TextEncoder().encode("+00.0000+000.0000/"),
            ]),
          ]),
        ),
      ]),
    );
  };
  const ftyp = box(
    "ftyp",
    new TextEncoder().encode("isom\0\0\0\0isomiso2avc1mp41"),
  );
  const mdat = box("mdat", sampleBytes);
  const placeholder = buildMoov(0);
  const chunkOffset = options.faststart
    ? ftyp.length + placeholder.length + 8
    : ftyp.length + 8;
  const moov = buildMoov(chunkOffset);
  const parts = options.faststart ? [ftyp, moov, mdat] : [ftyp, mdat, moov];
  if (options.fragmented) {
    parts.push(box("moof", fullBox("mfhd", u32(1))));
  }
  return concat(parts);
}

describe("MP4/MOV detection and support labels (v0.6.12)", () => {
  it("detects MP4 and MOV brands, not HEIC or unknown brands", () => {
    expect(detectFormat(fixture("sample.mp4"))).toBe("mp4");
    expect(detectFormat(fixture("sample.mov"))).toBe("mov");
    expect(detectFormat(fixture("sample.heic"))).toBe("heic");
    expect(supportFor("mp4")).toBe("strip-only");
    expect(supportFor("mov")).toBe("strip-only");
    expect(extensionFor("mp4")).toBe("mp4");
    expect(extensionFor("mov")).toBe("mov");
    expect(mimeTypeFor("mp4")).toBe("video/mp4");
    expect(mimeTypeFor("mov")).toBe("video/quicktime");
  });

  it("keeps the seven photo formats separate from video", () => {
    expect(FORMAT_ORDER).toHaveLength(7);
    expect(FORMAT_ORDER).not.toContain("mp4");
    expect(ALL_FORMAT_ORDER).toHaveLength(9);
    expect(FORMATS.map((entry) => entry.format).sort()).toEqual(
      [...FORMAT_ORDER].sort(),
    );
    expect(SUPPORT_PILLS.map((pill) => pill.text)).toEqual([
      "JPEG, PNG, WebP, TIFF: view, edit, export",
      "HEIC/HEIF, AVIF, GIF, MP4, MOV: view and strip",
    ]);
    const row = MATRIX_ROWS.find((entry) => entry.format === "mp4");
    expect(row?.view).toBe("Yes (video)");
    expect(row?.edit).toBe("No");
    expect(row?.exportText).toContain("in place");
    expect(MATRIX_ROWS.map((entry) => entry.format)).toEqual(ALL_FORMAT_ORDER);
  });
});

describe("MP4/MOV inspect and strip (v0.6.12)", () => {
  it("lists MP4 dates, atoms, location, XMP uuid, and unknown boxes", () => {
    const { info, fields } = parseVideo(fixture("sample.mp4"));
    expect(info.kind).toBe("mp4");
    expect(info.refusal).toBeNull();
    expect(info.tracks).toHaveLength(2);
    const labels = fields.map((field) => field.label);
    expect(labels).toContain("Movie dates (mvhd)");
    expect(labels).toContain("Title");
    expect(labels).toContain("Artist");
    expect(labels).toContain("Location (3GPP)");
    expect(labels).toContain("XMP packet (uuid)");
    expect(labels.some((label) => label.includes("sefd"))).toBe(true);
    expect(labels.some((label) => label.includes("prft"))).toBe(true);
    const gps = fields.find((field) => field.label === "Location (3GPP)");
    expect(gps?.risk).toBe("high");
    expect(gps?.group).toBe("Location (GPS)");
    expect(gps?.value).toContain("0.000000, 0.000000");
    const title = fields.find((field) => field.label === "Title");
    expect(title?.value).toContain("Fictional Sample Video");
  });

  it("lists MOV QuickTime keys for make, model, location, creation date", () => {
    const { info, fields } = parseVideo(fixture("sample.mov"));
    expect(info.kind).toBe("mov");
    expect(info.refusal).toBeNull();
    const byName = new Map(fields.map((field) => [field.name, field]));
    expect(byName.get("com.apple.quicktime.make")?.value).toBe("FictionalMake");
    expect(byName.get("com.apple.quicktime.model")?.value).toBe("FictionalModel");
    expect(
      byName.get("com.apple.quicktime.location.ISO6709")?.risk,
    ).toBe("high");
    expect(byName.get("com.apple.quicktime.creationdate")?.value).toContain(
      "2026-01-02",
    );
  });

  it("strips in place: size, mdat hash, and offsets unchanged, strings gone", () => {
    for (const name of ["sample.mp4", "sample.mov"]) {
      const original = fixture(name);
      const stripped = stripVideoMetadata(original);
      expect(stripped.length).toBe(original.length);
      expect(sha256(videoMdatBytes(stripped))).toBe(
        sha256(videoMdatBytes(original)),
      );
      expect(videoStripProof(original, stripped)).toBe(true);
      const text = latin1(stripped);
      expect(text).not.toContain("Fictional");
      expect(text).not.toContain("Sample Photographer");
      expect(text).not.toContain("+00.0000");
      expect(text).not.toContain("sefd");
      expect(text).not.toContain("uuid");
      const reparsed = parseVideo(stripped);
      expect(metadataFields(reparsed.fields)).toHaveLength(0);
      // Stripping a stripped file is a byte-identical copy.
      expect(stripVideoMetadata(stripped)).toEqual(stripped);
    }
  });

  it("read, export, and verify agree on counts for both fixtures", async () => {
    for (const [name, format] of [
      ["sample.mp4", "mp4"],
      ["sample.mov", "mov"],
    ] as const) {
      const bytes = fixture(name);
      const loaded = await readMetadata(bytes, format);
      expect(loaded.support).toBe("strip-only");
      const result = buildExport(bytes, format, loaded, new Set(), {});
      expect(result.removedIds).toHaveLength(
        metadataFields(loaded.fields).length,
      );
      expect(result.keptIds).toHaveLength(0);
      const verification = await verifyExport(
        bytes,
        result.bytes,
        format,
        loaded,
        result,
      );
      expect(verification.removedStillPresent).toEqual([]);
      expect(verification.keptMissing).toEqual([]);
      expect(verification.pixelIdentical).toBe(true);
      expect(verification.exportedSize).toBe(verification.originalSize);
    }
  });

  it("synthetic faststart and co64 files strip with proof", () => {
    for (const options of [{ faststart: true }, { co64: true }, {}]) {
      const bytes = syntheticVideo(options);
      const { fields, info } = parseVideo(bytes);
      expect(info.refusal).toBeNull();
      expect(fields.some((field) => field.value === "FictionalMake")).toBe(true);
      expect(
        fields.some(
          (field) =>
            field.label === "GPS location" && field.risk === "high",
        ),
      ).toBe(true);
      const stripped = stripVideoMetadata(bytes);
      expect(videoStripProof(bytes, stripped)).toBe(true);
      expect(latin1(stripped)).not.toContain("FictionalMake");
      expect(latin1(stripped)).not.toContain("FictionalHandler");
    }
  });
});

describe("MP4/MOV downgrades and residuals (v0.6.12)", () => {
  it("fragmented, encrypted, external, and unknown-structure files are inspect-only", async () => {
    const cases: Array<[SyntheticOptions, string]> = [
      [{ fragmented: true }, "fragmented"],
      [{ encrypted: true }, "DRM"],
      [{ external: true }, "outside this file"],
      [{ unknownStbl: true }, "sample-table box zzzz"],
    ];
    for (const [options, needle] of cases) {
      const bytes = syntheticVideo(options);
      const { info, fields } = parseVideo(bytes);
      expect(info.refusal).toContain(needle);
      expect(fields.length).toBeGreaterThan(0);
      expect(() => stripVideoMetadata(bytes)).toThrow(needle);
      const loaded = await readMetadata(bytes, "mp4");
      expect(loaded.support).toBe("read-only");
      expect(loaded.supportReason).toContain(needle);
    }
  });

  it("sample extents outside mdat refuse", () => {
    const bytes = syntheticVideo();
    const text = latin1(bytes);
    const stcoAt = text.indexOf("stco");
    const mutated = new Uint8Array(bytes);
    // Chunk offset entry sits after size, type, version/flags, count.
    new DataView(mutated.buffer).setUint32(stcoAt + 12, 0);
    expect(parseVideo(mutated).info.refusal).toContain("outside mdat");
  });

  it("timed metadata tracks are kept and disclosed, never counted removed", async () => {
    const bytes = syntheticVideo({ timedTrack: true });
    const { fields, warnings } = parseVideo(bytes);
    expect(warnings.join(" ")).toContain("timed metadata sample data");
    const track = fields.find((field) => field.label.includes("(kept)"));
    expect(track?.group).toBe("File");
    const loaded = await readMetadata(bytes, "mp4");
    const result = buildExport(bytes, "mp4", loaded, new Set(), {});
    const verification = await verifyExport(bytes, result.bytes, "mp4", loaded, result);
    expect(verification.pixelIdentical).toBe(true);
    expect(verification.removedStillPresent).toEqual([]);
  });

  it("size ceiling is stated and refuses with the memory reason", () => {
    expect(VIDEO_MAX_BYTES).toBe(512 * 1024 * 1024);
    const bytes = syntheticVideo();
    const { info } = parseVideo(bytes, 64);
    expect(info.refusal).toContain("ceiling");
    expect(info.refusal).toContain("memory");
    expect(info.refusal).toContain("inspect-only");
  });

  it("malformed video reads read-only with the reason", async () => {
    const truncated = fixture("sample.mp4").subarray(0, 200);
    const loaded = await readMetadata(truncated, "mp4");
    expect(loaded.support).toBe("read-only");
    expect(loaded.supportReason).toBeTruthy();
  });

  it("batch includes MP4/MOV cleaned and excludes fragmented", async () => {
    const makeItem = async (
      id: number,
      name: string,
      bytes: Uint8Array,
      format: "mp4" | "mov",
    ): Promise<BatchItem> => ({
      id,
      name,
      bytes,
      format,
      metadata: await readMetadata(bytes, format),
      error: null,
      previewUrl: null,
    });
    const mp4 = await makeItem(1, "clip.mp4", fixture("sample.mp4"), "mp4");
    const mov = await makeItem(2, "clip.mov", fixture("sample.mov"), "mov");
    const fragmented = await makeItem(
      3,
      "frag.mp4",
      syntheticVideo({ fragmented: true }),
      "mp4",
    );
    expect(summarizeBatchItem(mp4, "share-safe").excluded).toBe(false);
    expect(summarizeBatchItem(fragmented, "share-safe").excluded).toBe(true);
    expect(
      summarizeBatchItem(fragmented, "share-safe").excludeReason,
    ).toContain("fragmented");
    const outcome = await processBatch([mp4, mov, fragmented], "share-safe", {
      includeManifest: true,
      yieldControl: async () => {},
    });
    expect(outcome.included).toBe(2);
    expect(outcome.excluded).toBe(1);
    expect(outcome.results.map((result) => result.entryName)).toEqual([
      "clip-clean.mp4",
      "clip-clean.mov",
      null,
    ]);
  });
});

describe("MP4/MOV copy and lazy loading guards (v0.6.12)", () => {
  it("video module is lazy and the bundle budget is unchanged", () => {
    const metadata = readText(join(ROOT, "src/lib/metadata.ts"));
    expect(metadata).toContain('await import("./mp4")');
    for (const file of ["src/App.tsx", "src/lib/format.ts", "src/lib/fields.ts"]) {
      expect(readText(join(ROOT, file))).not.toContain('from "./mp4"');
      expect(readText(join(ROOT, file))).not.toContain('from "../lib/mp4"');
    }
    expect(readText(join(ROOT, "scripts/check-bundle.mjs"))).toContain(
      "140 * 1024",
    );
  });

  it("copy states strip-only video, residuals, and the ceiling", () => {
    const faq = readText(join(ROOT, "src/lib/faq.ts"));
    const readme = readText(join(ROOT, "README.md"));
    const app = readText(join(ROOT, "src/App.tsx"));
    const history = readText(join(ROOT, "src/components/HistoryPage.tsx"));
    for (const text of [faq, readme]) {
      expect(text).toContain("MP4");
      expect(text.toLowerCase()).toContain("timed");
      expect(text).toContain("512");
    }
    expect(app).toContain(".mp4,.mov,.m4v");
    expect(history).toContain("seven photo");
    expect(history).toContain("MP4 and MOV are video");
  });
});
