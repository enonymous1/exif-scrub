/**
 * Batch queue engine: per-file summary prediction, naming, the
 * sequential clean-and-verify loop, and the values-free manifest.
 * The per-file metadata work reuses the single-photo engine
 * (keepSetForPreset, keptPredicate, buildExport, verifyExport), so
 * batch counts and single-photo counts cannot drift apart.
 */
import {
  keepSetForPreset,
  keptPredicate,
  metadataFields,
  riskCounts,
  type Preset,
  type Risk,
} from "./fields";
import {
  FORMAT_LABELS,
  extensionFor,
  type FormatSupport,
  type ImageFormat,
} from "./format";
import {
  buildExport,
  verifyExport,
  type LoadedMetadata,
  type Verification,
} from "./metadata";
import { buildZipParts, type ZipEntry } from "./zip";

export type BatchPreset = Exclude<Preset, "custom">;

export interface BatchItem {
  id: number;
  name: string;
  bytes: Uint8Array;
  format: ImageFormat;
  /** Null when the file could not be read at all. */
  metadata: LoadedMetadata | null;
  error: string | null;
  previewUrl: string | null;
}

export type BatchStatus =
  | "ready"
  | "no-metadata"
  | "strip-only"
  | "read-only"
  | "unreadable"
  | "verified"
  | "failed";

export interface BatchSummary {
  status: BatchStatus;
  statusLabel: string;
  support: FormatSupport | null;
  removed: number;
  kept: number;
  risks: Record<Risk, number>;
  excluded: boolean;
  excludeReason: string | null;
  orientationLoss: boolean;
}

export const BATCH_WARN_FILES = 100;
export const BATCH_WARN_BYTES = 200 * 1024 * 1024;

export function batchWarning(items: BatchItem[]): string | null {
  const total = items.reduce((sum, item) => sum + item.bytes.length, 0);
  if (items.length <= BATCH_WARN_FILES && total <= BATCH_WARN_BYTES) return null;
  return `Large batch (${items.length} files). Everything is held in this tab's memory, so very large batches can fail on phones. If the ZIP download does not start, split the batch.`;
}

export function summarizeBatchItem(
  item: BatchItem,
  preset: BatchPreset,
): BatchSummary {
  const empty = { high: 0, medium: 0, low: 0 };
  if (!item.metadata) {
    return {
      status: "unreadable",
      statusLabel: "Could not read, skipped",
      support: null,
      removed: 0,
      kept: 0,
      risks: empty,
      excluded: true,
      excludeReason: item.error ?? "Could not read this file.",
      orientationLoss: false,
    };
  }
  const support = item.metadata.support;
  const fields = item.metadata.fields;
  const meta = metadataFields(fields);
  const keep = keepSetForPreset(fields, preset);
  const isKept = keptPredicate(fields, keep, support);
  const removed = meta.filter((field) => !isKept(field)).length;
  const kept = meta.length - removed;
  const risks = riskCounts(fields, support);
  const orientation = fields.find((field) => field.name === "Orientation");
  const orientationLoss = Boolean(
    support === "full" && orientation && !isKept(orientation),
  );
  if (support === "read-only") {
    return {
      status: "read-only",
      statusLabel: "Read-only format, skipped",
      support,
      removed: 0,
      kept: meta.length,
      risks,
      excluded: true,
      excludeReason: item.metadata.supportReason
        ? `${item.metadata.supportReason} This file is read-only here, so it is left out of the ZIP rather than included uncleaned.`
        : `${FORMAT_LABELS[item.format]} is read-only here, so it is left out of the ZIP rather than included uncleaned.`,
      orientationLoss: false,
    };
  }
  if (meta.length === 0) {
    return {
      status: "no-metadata",
      statusLabel: "No metadata (copied unchanged)",
      support,
      removed: 0,
      kept: 0,
      risks,
      excluded: false,
      excludeReason: null,
      orientationLoss: false,
    };
  }
  if (support === "strip-only") {
    return {
      status: "strip-only",
      statusLabel: "Strip-only format (all metadata removed)",
      support,
      removed,
      kept,
      risks,
      excluded: false,
      excludeReason: null,
      orientationLoss: false,
    };
  }
  return {
    status: "ready",
    statusLabel: "Ready",
    support,
    removed,
    kept,
    risks,
    excluded: false,
    excludeReason: null,
    orientationLoss,
  };
}

/** Strip path separators and control characters; keep Unicode. */
export function sanitizeBaseName(name: string): string {
  const base = name.replace(/\.[^.]+$/, "");
  const cleaned = base
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .replace(/^\.+/, "");
  return cleaned || "photo";
}

export function batchEntryName(
  item: BatchItem,
  removed: number,
  taken: Set<string>,
): string {
  const suffix = removed > 0 ? "-clean" : "-copy";
  const ext = extensionFor(item.format);
  const base = `${sanitizeBaseName(item.name)}${suffix}`;
  let candidate = `${base}.${ext}`;
  let counter = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${base}-${counter}.${ext}`;
    counter += 1;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

export function zipFileName(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `exif-scrub-cleaned-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.zip`;
}

export interface BatchFileResult {
  id: number;
  name: string;
  entryName: string | null;
  status: "verified" | "excluded" | "failed";
  reason: string | null;
  removed: number;
  kept: number;
  verification: Verification | null;
}

export interface BatchOutcome {
  cancelled: boolean;
  parts: Uint8Array[] | null;
  results: BatchFileResult[];
  included: number;
  excluded: number;
  failed: number;
  totalRemoved: number;
}

/**
 * Manifest with field labels only. Values are omitted on purpose:
 * a manifest carrying GPS values into the cleaned ZIP would
 * re-leak exactly what the batch removed.
 */
export function buildManifest(
  items: BatchItem[],
  preset: BatchPreset,
  results: BatchFileResult[],
): string {
  const byId = new Map(results.map((result) => [result.id, result]));
  const manifest = {
    tool: "exif-scrub",
    generated: new Date().toISOString(),
    preset,
    note: "Field labels only; values are omitted so this report cannot re-leak what was removed.",
    files: items.map((item) => {
      const result = byId.get(item.id);
      const fields = item.metadata ? metadataFields(item.metadata.fields) : [];
      const support = item.metadata ? item.metadata.support : null;
      const keep = keepSetForPreset(item.metadata?.fields ?? [], preset);
      const isKept = keptPredicate(item.metadata?.fields ?? [], keep, support ?? "full");
      return {
        name: item.name,
        entryName: result?.entryName ?? null,
        format: item.format,
        sizeBytes: item.bytes.length,
        exportedSizeBytes: result?.verification?.exportedSize ?? null,
        status: result?.status ?? "excluded",
        reason: result?.reason ?? null,
        removedFields: fields.filter((field) => !isKept(field)).map((f) => f.label),
        keptFields: fields.filter((field) => isKept(field)).map((f) => f.label),
        verified: result?.status === "verified",
        pixelIdentical: result?.verification?.pixelIdentical ?? null,
      };
    }),
  };
  return JSON.stringify(manifest, null, 2) + "\n";
}

export interface ProcessOptions {
  includeManifest: boolean;
  onProgress?: (done: number, total: number, currentName: string) => void;
  isCancelled?: () => boolean;
  /** Yield so the UI can paint between files. */
  yieldControl?: () => Promise<void>;
}

const defaultYield = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Sequential clean, verify, then admit to the ZIP. A file whose
 * verification fails is excluded and marked; the ZIP never
 * contains a file the tool could not prove clean, and never an
 * uncleaned original. Cancel stops between files, queue intact,
 * no partial ZIP.
 */
export async function processBatch(
  items: BatchItem[],
  preset: BatchPreset,
  options: ProcessOptions,
): Promise<BatchOutcome> {
  const yieldControl = options.yieldControl ?? defaultYield;
  const entries: ZipEntry[] = [];
  const results: BatchFileResult[] = [];
  const taken = new Set<string>(["exif-scrub-report.json"]);
  let totalRemoved = 0;

  for (const [index, item] of items.entries()) {
    if (options.isCancelled?.()) {
      return {
        cancelled: true,
        parts: null,
        results,
        included: entries.length,
        excluded: results.filter((r) => r.status === "excluded").length,
        failed: results.filter((r) => r.status === "failed").length,
        totalRemoved,
      };
    }
    options.onProgress?.(index, items.length, item.name);
    await yieldControl();
    const summary = summarizeBatchItem(item, preset);
    if (summary.excluded || !item.metadata) {
      results.push({
        id: item.id,
        name: item.name,
        entryName: null,
        status: "excluded",
        reason: summary.excludeReason,
        removed: 0,
        kept: summary.kept,
        verification: null,
      });
      continue;
    }
    try {
      const keep = keepSetForPreset(item.metadata.fields, preset);
      const result = buildExport(item.bytes, item.format, item.metadata, keep, {});
      const verification = await verifyExport(
        item.bytes,
        result.bytes,
        item.format,
        item.metadata,
        result,
      );
      const problems: string[] = [];
      if (verification.removedStillPresent.length > 0) {
        problems.push(
          `removed fields still present: ${verification.removedStillPresent.join(", ")}`,
        );
      }
      if (!verification.pixelIdentical) problems.push("pixel data changed");
      if (verification.keptMissing.length > 0) {
        problems.push(`kept fields missing: ${verification.keptMissing.join(", ")}`);
      }
      if (problems.length > 0) {
        results.push({
          id: item.id,
          name: item.name,
          entryName: null,
          status: "failed",
          reason: `Verification failed (${problems.join("; ")}), so this file was left out of the ZIP.`,
          removed: result.removedIds.length,
          kept: result.keptIds.length,
          verification,
        });
        continue;
      }
      const entryName = batchEntryName(item, result.removedIds.length, taken);
      entries.push({ name: entryName, data: result.bytes });
      totalRemoved += result.removedIds.length;
      results.push({
        id: item.id,
        name: item.name,
        entryName,
        status: "verified",
        reason: null,
        removed: result.removedIds.length,
        kept: result.keptIds.length,
        verification,
      });
    } catch (processError) {
      results.push({
        id: item.id,
        name: item.name,
        entryName: null,
        status: "failed",
        reason:
          processError instanceof Error
            ? processError.message
            : "Cleaning this file failed, so it was left out of the ZIP.",
        removed: 0,
        kept: summary.kept,
        verification: null,
      });
    }
  }
  options.onProgress?.(items.length, items.length, "");

  if (options.includeManifest && entries.length > 0) {
    entries.push({
      name: "exif-scrub-report.json",
      data: new TextEncoder().encode(buildManifest(items, preset, results)),
    });
  }
  return {
    cancelled: false,
    parts: entries.length > 0 ? buildZipParts(entries) : null,
    results,
    included: results.filter((r) => r.status === "verified").length,
    excluded: results.filter((r) => r.status === "excluded").length,
    failed: results.filter((r) => r.status === "failed").length,
    totalRemoved,
  };
}
