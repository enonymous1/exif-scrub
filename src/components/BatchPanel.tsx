import { useRef } from "react";
import {
  summarizeBatchItem,
  type BatchFileResult,
  type BatchItem,
  type BatchPreset,
} from "../lib/batch";
import { formatBytes } from "../lib/bytes";
import { FORMAT_LABELS, isVideoFormat } from "../lib/format";

/**
 * Batch queue rows: one list item per file with predicted counts
 * under the current preset, status as text, and per-row actions.
 * Rows stack on mobile; no wide table, no horizontal scroll.
 */
export function BatchPanel({
  items,
  preset,
  results,
  busy,
  onRemove,
  onOpen,
  onDownloadOne,
}: {
  items: BatchItem[];
  preset: BatchPreset;
  results: ReadonlyMap<number, BatchFileResult>;
  busy: boolean;
  onRemove: (item: BatchItem) => void;
  onOpen: (item: BatchItem) => void;
  onDownloadOne: (item: BatchItem) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const showThumbs = items.length <= 50;

  const removeWithFocus = (item: BatchItem, index: number) => {
    onRemove(item);
    // Focus the next row's Remove (or the previous, or the heading)
    // so keyboard users are not dropped to the page top.
    requestAnimationFrame(() => {
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>(
        "[data-batch-remove]",
      );
      const target =
        buttons?.[Math.min(index, (buttons?.length ?? 1) - 1)] ??
        document.getElementById("batch-heading");
      target?.focus();
    });
  };

  return (
    <div className="card batch-panel">
      <h2 id="batch-heading" tabIndex={-1}>
        Batch: {items.length} files
      </h2>
      <p className="export-note">
        The preset applies to every file. Read-only and unreadable files
        are left out of the ZIP with the reason shown, never included
        uncleaned. Open a file in the editor for per-field choices;
        edits there do not change its batch row.
      </p>
      {!showThumbs && (
        <p className="export-note">
          Thumbnails are hidden past 50 files to save memory.
        </p>
      )}
      <ul className="batch-list" ref={listRef}>
        {items.map((item, index) => {
          const summary = summarizeBatchItem(item, preset);
          const result = results.get(item.id);
          const statusLabel =
            result?.status === "verified"
              ? "Verified after export"
              : result?.status === "failed"
                ? "Failed, left out of the ZIP"
                : summary.statusLabel;
          const reason = result?.reason ?? summary.excludeReason;
          const risks = (["high", "medium", "low"] as const)
            .filter((risk) => summary.risks[risk] > 0)
            .map((risk) => `${summary.risks[risk]} ${risk}`)
            .join(" · ");
          return (
            <li key={item.id} className="batch-row">
              {showThumbs && item.previewUrl && !isVideoFormat(item.format) ? (
                <img
                  className="batch-thumb"
                  src={item.previewUrl}
                  alt=""
                  loading="lazy"
                  onError={(event) => {
                    event.currentTarget.style.display = "none";
                  }}
                />
              ) : (
                <span className="batch-thumb batch-thumb-placeholder" aria-hidden="true">
                  {FORMAT_LABELS[item.format]}
                </span>
              )}
              <div className="batch-row-main">
                <h3 className="batch-row-name">{item.name}</h3>
                <p className="batch-row-meta">
                  {FORMAT_LABELS[item.format]} · {formatBytes(item.bytes.length)}
                  {!summary.excluded &&
                    ` · ${summary.removed} removed, ${summary.kept} kept`}
                  {risks && ` · ${risks} risk`}
                </p>
                <p className="batch-row-status">{statusLabel}</p>
                {reason && <p className="batch-row-reason">{reason}</p>}
                <div className="batch-row-actions">
                  <button
                    type="button"
                    className="button secondary batch-action"
                    data-batch-remove
                    aria-label={`Remove ${item.name} from the batch`}
                    disabled={busy}
                    onClick={() => removeWithFocus(item, index)}
                  >
                    Remove
                  </button>
                  {item.metadata && (
                    <button
                      type="button"
                      className="button secondary batch-action"
                      aria-label={`Open in editor: ${item.name}`}
                      disabled={busy}
                      onClick={() => onOpen(item)}
                    >
                      Open in editor
                    </button>
                  )}
                  {!summary.excluded && (
                    <button
                      type="button"
                      className="button secondary batch-action"
                      aria-label={`Download cleaned copy of ${item.name}`}
                      disabled={busy}
                      onClick={() => onDownloadOne(item)}
                    >
                      Download
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
