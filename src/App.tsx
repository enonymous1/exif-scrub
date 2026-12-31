import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { BatchPanel } from "./components/BatchPanel";
import { HistoryPage } from "./components/HistoryPage";
import { ThemePicker } from "./components/ThemePicker";
import { hashForView, parseRoute, type View } from "./lib/route";
import { formatBytes } from "./lib/bytes";
import {
  EDITABLE_FIELDS,
  GROUP_ORDER,
  PRESET_DESCRIPTIONS,
  PRESET_LABELS,
  combinedCoordinates,
  exportDiffSummary,
  groupReasonPlan,
  groupRemovalSummary,
  editableDefForKey,
  keepSetForPreset,
  textEditDefForKeyword,
  keptPredicate,
  metadataFields,
  riskCounts,
  validateEdit,
  validateTextEdit,
  type MetaField,
  type Preset,
  type Risk,
} from "./lib/fields";
import {
  FORMAT_LABELS,
  MATRIX_ROWS,
  SUPPORT_PILLS,
  detectFormat,
  extensionFor,
  isVideoFormat,
  mimeTypeFor,
  supportFor,
  type ImageFormat,
} from "./lib/format";
import {
  buildExport,
  readMetadata,
  verifyExport,
  type LoadedMetadata,
  type Verification,
} from "./lib/metadata";
import {
  makeSamplePhoto,
  makeSamplePng,
  sampleThumbnailDataUrl,
  type SampleVariant,
} from "./lib/sample";
import { FAQ, FAQ_DEFAULT_OPEN, FAQ_GROUPS } from "./lib/faq";
import {
  batchEntryName,
  batchWarning,
  processBatch,
  summarizeBatchItem,
  zipFileName,
  type BatchFileResult,
  type BatchItem,
  type BatchPreset,
} from "./lib/batch";
import {
  readStoredAutoClear,
  shouldShowExportBar,
  storeAutoClear,
} from "./lib/ui";
import {
  readStoredThemeMode,
  resolveTheme,
  storeThemeMode,
  type ThemeMode,
} from "./lib/theme";

interface LoadedFile {
  name: string;
  bytes: Uint8Array;
  format: ImageFormat;
  metadata: LoadedMetadata;
  previewUrl: string | null;
}

const RISK_LABELS: Record<Risk, string> = {
  high: "High risk",
  medium: "Medium",
  low: "Low",
};

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export default function App() {
  const [themeMode, setThemeMode] = useState<ThemeMode>(() =>
    readStoredThemeMode(window.localStorage),
  );
  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [preset, setPreset] = useState<Preset>("share-safe");
  const [keep, setKeep] = useState<ReadonlySet<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [sampleThumbs] = useState(() => ({
    jpeg: sampleThumbnailDataUrl("jpeg"),
    png: sampleThumbnailDataUrl("png"),
    heic: sampleThumbnailDataUrl("heic"),
  }));
  const [previewFailed, setPreviewFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>(() => parseRoute(window.location.hash));
  const toolHeadingRef = useRef<HTMLHeadingElement>(null);
  const historyHeadingRef = useRef<HTMLHeadingElement>(null);
  const firstViewRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chooseButtonRef = useRef<HTMLButtonElement>(null);
  const previewUrlRef = useRef<string | null>(null);
  const loadedRef = useRef<LoadedFile | null>(null);
  const busyRef = useRef(false);
  const exportCardRef = useRef<HTMLDivElement>(null);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  const exportBarRef = useRef<HTMLDivElement>(null);
  const verificationRef = useRef<HTMLDivElement>(null);
  const previewColumnRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const fieldsColumnRef = useRef<HTMLDivElement>(null);
  /* Per-view scroll positions for the one shared scroller: leaving a
     view remembers where it was, returning restores it. Recorded on
     scroll against the view that is actually showing. */
  const scrollPositionsRef = useRef<Record<View, number>>({
    tool: 0,
    history: 0,
  });
  const currentViewRef = useRef<View>(view);
  const footerRef = useRef<HTMLElement>(null);
  const appRef = useRef<HTMLDivElement>(null);
  const [exportCardVisible, setExportCardVisible] = useState(true);
  /* Field-group open state: groups default open, Add a field defaults
     closed. Controlled so Expand all / Collapse all and individual
     summary clicks stay in sync (chevrons follow the open attribute). */
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(
    new Set(),
  );
  /* FAQ open state seeded from the default-open groups (basics and
     privacy, trust answers click-free); Expand all / Collapse all
     and individual summaries stay in sync like field groups. */
  const [openFaq, setOpenFaq] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        FAQ.filter((e) => FAQ_DEFAULT_OPEN.includes(e.group)).map(
          (e) => e.question,
        ),
      ),
  );
  /* Batch queue (v0.6.0): two or more files open the queue instead
     of the single-photo editor. The queue stays in memory while a
     row is open in the editor; Back to batch returns to it. */
  const [batchItems, setBatchItems] = useState<BatchItem[] | null>(null);
  const batchItemsRef = useRef<BatchItem[] | null>(null);
  const [batchResults, setBatchResults] = useState<
    ReadonlyMap<number, BatchFileResult>
  >(new Map());
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
    name: string;
  } | null>(null);
  const [includeManifest, setIncludeManifest] = useState(true);
  const [autoClear, setAutoClear] = useState(() =>
    readStoredAutoClear(window.localStorage),
  );
  const batchCancelRef = useRef(false);
  const batchIdRef = useRef(1);
  const [addFieldOpen, setAddFieldOpen] = useState(false);

  /* Theme: stored value is the mode; Auto follows the OS live. */
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = resolveTheme(themeMode, media.matches);
      document.documentElement.dataset.theme = resolved;
      document.documentElement.dataset.themeMode = themeMode;
      document.documentElement.style.colorScheme = resolved;
      document.documentElement.style.background =
        resolved === "dark" ? "#020617" : "#f8fafc";
    };
    apply();
    storeThemeMode(window.localStorage, themeMode);
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [themeMode]);

  useEffect(() => {
    storeAutoClear(window.localStorage, autoClear);
  }, [autoClear]);

  /* Hash routing: #/history vs the tool. Tool stays mounted (hidden)
     so a loaded photo and selections survive view switches. */
  useEffect(() => {
    const onHashChange = () => setView(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  /* Layout effect, not effect: the restore (and the current-view
     switch that scroll recording keys off) must land before the
     browser dispatches scroll events for the swapped content, or a
     clamped scrollTop would overwrite the outgoing view's saved
     position. */
  useLayoutEffect(() => {
    currentViewRef.current = view;
    if (firstViewRef.current) {
      firstViewRef.current = false;
      return;
    }
    const heading = view === "history" ? historyHeadingRef.current : toolHeadingRef.current;
    heading?.focus({ preventScroll: true });
    // The page never scrolls; the content region does. Restore where
    // this view was left instead of resetting to the top.
    mainRef.current?.scrollTo({ top: scrollPositionsRef.current[view] });
  }, [view]);

  const loadBytes = useCallback(async (name: string, bytes: Uint8Array) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setVerification(null);
    try {
      const format = detectFormat(bytes);
      if (format === "unknown") {
        throw new Error(
          `${name} does not look like a supported photo or video. Nothing was loaded.`,
        );
      }
      const metadata = await readMetadata(bytes, format);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: mimeTypeFor(format),
      });
      const previewUrl = URL.createObjectURL(blob);
      previewUrlRef.current = previewUrl;
      setPreviewFailed(false);
      const nextLoaded = { name, bytes, format, metadata, previewUrl };
      loadedRef.current = nextLoaded;
      setLoaded(nextLoaded);
      setPreset("share-safe");
      setKeep(keepSetForPreset(metadata.fields, "share-safe"));
      setEdits({});
      setCollapsedGroups(new Set());
      setAddFieldOpen(false);
      const count = metadataFields(metadata.fields).length;
      const support = metadata.support;
      setStatus(
        count === 0
          ? `${name} loaded. No metadata found in this file.`
          : support === "full"
            ? `${name} loaded. ${count} metadata fields found. Share-safe preset applied.`
            : support === "strip-only"
              ? `${name} loaded. ${count} metadata fields found. Export strips them all.`
              : `${name} loaded. ${count} metadata fields found. This format is read-only here.`,
      );
    } catch (loadError) {
      const message =
        loadError instanceof Error
          ? loadError.message
          : "Could not read that file.";
      setError(
        loadedRef.current
          ? `${message} Your previous photo (${loadedRef.current.name}) is still loaded below.`
          : message,
      );
      setStatus("That file could not be read.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await loadBytes(file.name || "pasted-image", bytes);
    },
    [loadBytes],
  );

  const readBatchItem = useCallback(
    async (name: string, bytes: Uint8Array): Promise<BatchItem> => {
      const id = batchIdRef.current++;
      const format = detectFormat(bytes);
      if (format === "unknown") {
        return {
          id, name, bytes, format, metadata: null, previewUrl: null,
          error: "Does not look like a supported photo or video, so it is left out of the ZIP.",
        };
      }
      try {
        const metadata = await readMetadata(bytes, format);
        const previewUrl = URL.createObjectURL(
          new Blob([bytes.buffer as ArrayBuffer], {
            type: mimeTypeFor(format),
          }),
        );
        return { id, name, bytes, format, metadata, error: null, previewUrl };
      } catch (readError) {
        return {
          id, name, bytes, format, metadata: null, previewUrl: null,
          error: readError instanceof Error ? readError.message : "Could not read this file, so it is left out of the ZIP.",
        };
      }
    },
    [],
  );

  const setBatch = useCallback((items: BatchItem[] | null) => {
    batchItemsRef.current = items;
    setBatchItems(items);
  }, []);

  /* Entry by count: one file opens the editor, two or more open
     the batch queue. Dropping onto a batch appends; dropping onto
     a single loaded photo converts it to row one and discards
     Custom choices and edits, with a status line saying so. */
  const loadFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0 || busyRef.current) return;
      const existingBatch = batchItemsRef.current;
      if (!existingBatch && !loadedRef.current && files.length === 1) {
        const only = files[0] as File;
        await loadFile(only);
        return;
      }
      busyRef.current = true;
      setBusy(true);
      setError(null);
      setBatchResults(new Map());
      try {
        const incoming: BatchItem[] = [];
        for (const [index, file] of files.entries()) {
          setStatus(`Reading ${index + 1} of ${files.length}: ${file.name}`);
          const bytes = new Uint8Array(await file.arrayBuffer());
          incoming.push(await readBatchItem(file.name || "pasted-image", bytes));
        }
        let items: BatchItem[];
        let notice = "";
        if (existingBatch) {
          items = [...existingBatch, ...incoming];
          notice = loadedRef.current
            ? " Returned to the batch; editor edits do not change batch rows."
            : "";
        } else if (loadedRef.current) {
          const current = loadedRef.current;
          const first = await readBatchItem(current.name, current.bytes);
          items = [first, ...incoming];
          notice =
            preset === "custom" || Object.values(edits).some((v) => v.trim())
              ? " Your Custom choices and edits were discarded; the batch preset applies to every file."
              : "";
        } else {
          items = incoming;
        }
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
        loadedRef.current = null;
        setLoaded(null);
        setVerification(null);
        setEdits({});
        if (preset === "custom") setPreset("share-safe");
        setBatch(items);
        const skipped = items.filter(
          (item) => summarizeBatchItem(item, "share-safe").excluded,
        ).length;
        setStatus(
          `Batch loaded: ${items.length} files${skipped ? `, ${skipped} will be skipped (see rows)` : ""}. Choose a preset, then Download ZIP.${notice}`,
        );
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [edits, loadFile, preset, readBatchItem, setBatch],
  );

  /* Drag/drop anywhere + clipboard paste. */
  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      event.preventDefault();
      setDragOver(true);
    };
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragOver(false);
    };
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      setDragOver(false);
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length > 0) {
        scrollPositionsRef.current.tool = 0;
        window.location.hash = hashForView("tool");
        void loadFiles(files);
      }
    };
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length > 0) {
        event.preventDefault();
        scrollPositionsRef.current.tool = 0;
        window.location.hash = hashForView("tool");
        void loadFiles(files);
      }
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, [loadFiles]);

  const loadSample = useCallback(async (variant: SampleVariant = "jpeg") => {
    setBusy(true);
    try {
      const bytes =
        variant === "heic"
          ? (await import("./lib/sample-heic")).makeSampleHeic()
          : variant === "png"
            ? await makeSamplePng()
            : await makeSamplePhoto();
      await loadBytes(
        variant === "heic"
          ? "sample-photo.heic"
          : variant === "png"
            ? "sample-photo.png"
            : "sample-photo.jpg",
        bytes,
      );
    } catch (sampleError) {
      setError(
        sampleError instanceof Error
          ? sampleError.message
          : "Could not create the sample photo.",
      );
    } finally {
      setBusy(false);
    }
  }, [loadBytes]);

  /* Clear returns to the exact empty state, whichever way the photo
     arrived (sample, picker, drop, paste). */
  const clearPhoto = useCallback((message = "Photo cleared. Nothing is loaded.") => {
    for (const item of batchItemsRef.current ?? []) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    batchItemsRef.current = null;
    setBatchItems(null);
    setBatchResults(new Map());
    setBatchProgress(null);
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    loadedRef.current = null;
    setLoaded(null);
    setPreset("share-safe");
    setKeep(new Set());
    setEdits({});
    setCollapsedGroups(new Set());
    setAddFieldOpen(false);
    setVerification(null);
    setError(null);
    setPreviewFailed(false);
    setStatus(message);
    // Deferred: after a download the export button that had focus is
    // unmounting and Choose is still disabled until busy clears.
    requestAnimationFrame(() => chooseButtonRef.current?.focus());
  }, []);

  const batchPreset: BatchPreset = preset === "custom" ? "share-safe" : preset;
  const fields = loaded?.metadata.fields ?? [];
  const support = loaded ? loaded.metadata.support : null;

  /* The one kept/removed predicate every count shares: rows, group
     pills, diff line, mobile bar, JSON report, and (inside
     buildExport) the verification panel, so they always add up. */
  const isKept = useMemo(
    () => keptPredicate(fields, keep, support ?? "full"),
    [fields, keep, support],
  );

  const counts = useMemo(
    () => (support ? riskCounts(fields, support) : { high: 0, medium: 0, low: 0 }),
    [fields, support],
  );
  const metadataCount = metadataFields(fields).length;
  const detailRowCount = fields.filter(
    (field) => field.group !== "File" && field.removal.kind === "display",
  ).length;

  const editErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    for (const [key, value] of Object.entries(edits)) {
      if (value.trim() === "") continue;
      const def = editableDefForKey(key);
      if (def) {
        const error = validateEdit(def, value);
        if (error) errors[key] = error;
        continue;
      }
      const field = fields.find((candidate) => candidate.id === key);
      if (field?.removal.kind === "chunk") {
        const textDef = textEditDefForKeyword(field.removal.keyword);
        if (textDef) {
          const error = validateTextEdit(
            textDef,
            field.removal.chunkType,
            value,
          );
          if (error) errors[key] = error;
        }
      }
    }
    return errors;
  }, [edits, fields]);

  const orientationField = fields.find((field) => field.name === "Orientation");
  const orientationWarning =
    support === "full" && orientationField && !keep.has(orientationField.id);

  const applyPreset = (next: Exclude<Preset, "custom">) => {
    setPreset(next);
    setKeep(keepSetForPreset(fields, next));
    setVerification(null);
  };

  /* Mobile export bar preset button cycles the same three presets
     the export card offers (Custom cycles back to Share-safe), so
     changing preset never means scrolling back to the card. Counts
     follow through the shared keptPredicate. */
  const cyclePreset = () => {
    const order: Exclude<Preset, "custom">[] = [
      "share-safe",
      "strip-all",
      "edit-only",
    ];
    const index = order.indexOf(
      (batchItems && !loaded ? batchPreset : preset) as Exclude<Preset, "custom">,
    );
    applyPreset(order[(index + 1) % order.length] ?? "share-safe");
  };

  const toggleKeep = (field: MetaField) => {
    if (field.removal.kind === "display") return;
    const next = new Set(keep);
    const nowKept = !next.has(field.id);
    if (nowKept) next.add(field.id);
    else next.delete(field.id);
    // Display children mirror their segment parent.
    for (const child of fields) {
      if (child.parentId === field.id) {
        if (nowKept) next.add(child.id);
        else next.delete(child.id);
      }
    }
    setKeep(next);
    setPreset("custom");
    setVerification(null);
  };

  const changeEdit = (key: string, value: string) => {
    setEdits((previous) => ({ ...previous, [key]: value }));
    setVerification(null);
    if (value.trim() !== "" && !keep.has(key)) {
      // Editing a field means keeping it.
      const next = new Set(keep);
      next.add(key);
      setKeep(next);
      setPreset("custom");
    }
  };

  const exportImage = async () => {
    if (!loaded || !support || support === "read-only") return;
    setBusy(true);
    setError(null);
    try {
      const result = buildExport(
        loaded.bytes,
        loaded.format,
        loaded.metadata,
        keep,
        edits,
      );
      const report = await verifyExport(
        loaded.bytes,
        result.bytes,
        loaded.format,
        loaded.metadata,
        result,
      );
      setVerification(report);
      const base = loaded.name.replace(/\.[^.]+$/, "") || "photo";
      const suffix =
        result.removedIds.length > 0
          ? "-clean"
          : result.editedKeys.length > 0
            ? "-edited"
            : "-copy";
      const filename = `${base}${suffix}.${extensionFor(loaded.format)}`;
      downloadBlob(
        new Blob([result.bytes.buffer as ArrayBuffer], {
          type: mimeTypeFor(loaded.format),
        }),
        filename,
      );
      const message = `Exported ${filename}. ${report.removedVerified.length} removed fields verified gone; pixel data ${report.pixelIdentical ? "byte-identical" : "changed"}.`;
      if (autoClear) clearPhoto(`${message} Photo cleared.`);
      else setStatus(message);
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : "Export failed.",
      );
      setStatus("Export failed.");
    } finally {
      setBusy(false);
    }
  };

  const exportReport = () => {
    if (!loaded) return;
    const report = {
      tool: "exif-scrub",
      version: "0.6.18",
      generated: new Date().toISOString(),
      file: {
        name: loaded.name,
        format: loaded.format,
        sizeBytes: loaded.bytes.length,
      },
      preset,
      fields: fields.map((field) => ({
        group: field.group,
        name: field.name,
        value: field.value,
        risk: field.risk,
        action: isKept(field) ? "kept" : "removed",
        ...(edits[field.id]?.trim()
          ? { editedValue: edits[field.id]?.trim() }
          : {}),
      })),
      verification,
    };
    downloadBlob(
      new Blob([JSON.stringify(report, null, 2) + "\n"], {
        type: "application/json",
      }),
      `${loaded.name.replace(/\.[^.]+$/, "") || "photo"}-metadata-report.json`,
    );
    setStatus("Metadata report downloaded.");
  };

  const batchSummaries = useMemo(
    () =>
      (batchItems ?? []).map((item) => summarizeBatchItem(item, batchPreset)),
    [batchItems, batchPreset],
  );
  const batchIncluded = batchSummaries.filter((s) => !s.excluded).length;
  const batchSkipped = batchSummaries.length - batchIncluded;
  const batchRemovedTotal = batchSummaries.reduce(
    (sum, s) => sum + (s.excluded ? 0 : s.removed),
    0,
  );
  const batchOrientationLoss = batchSummaries.filter(
    (s) => s.orientationLoss,
  ).length;
  const batchWarn = batchItems ? batchWarning(batchItems) : null;

  const downloadBatch = async () => {
    if (!batchItems || batchIncluded === 0) return;
    batchCancelRef.current = false;
    setBusy(true);
    setError(null);
    setStatus(`Cleaning ${batchItems.length} files for the ZIP.`);
    try {
      const outcome = await processBatch(batchItems, batchPreset, {
        includeManifest,
        isCancelled: () => batchCancelRef.current,
        onProgress: (done, total, name) =>
          setBatchProgress({ done, total, name }),
      });
      setBatchResults(new Map(outcome.results.map((r) => [r.id, r])));
      if (outcome.cancelled) {
        setStatus("Batch cancelled. The queue is unchanged and no ZIP was downloaded.");
      } else if (outcome.parts) {
        const filename = zipFileName();
        downloadBlob(
          new Blob(outcome.parts as BlobPart[], { type: "application/zip" }),
          filename,
        );
        const message = `Downloaded ${filename}: ${outcome.included} files, ${outcome.totalRemoved} fields removed, all verified, pixels byte-identical${outcome.excluded ? `; ${outcome.excluded} skipped` : ""}${outcome.failed ? `; ${outcome.failed} failed verification and were left out` : ""}.`;
        if (autoClear) clearPhoto(`${message} Batch cleared.`);
        else setStatus(message);
      } else {
        setError("No file in this batch could be cleaned, so no ZIP was created. See the row reasons.");
        setStatus("Batch finished with nothing to download.");
      }
    } catch (batchError) {
      setError(batchError instanceof Error ? batchError.message : "Batch export failed.");
      setStatus("Batch export failed.");
    } finally {
      setBatchProgress(null);
      setBusy(false);
    }
  };

  const openBatchItem = (item: BatchItem) => {
    if (!item.metadata) return;
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const previewUrl = URL.createObjectURL(
      new Blob([item.bytes.buffer as ArrayBuffer], {
        type: mimeTypeFor(item.format),
      }),
    );
    previewUrlRef.current = previewUrl;
    setPreviewFailed(false);
    const nextLoaded = {
      name: item.name, bytes: item.bytes, format: item.format,
      metadata: item.metadata, previewUrl,
    };
    loadedRef.current = nextLoaded;
    setLoaded(nextLoaded);
    setPreset(batchPreset);
    setKeep(keepSetForPreset(item.metadata.fields, batchPreset));
    setEdits({});
    setVerification(null);
    setStatus(
      `${item.name} open in the editor. Edits here do not change its batch row.`,
    );
    mainRef.current?.scrollTo({ top: 0 });
  };

  const backToBatch = () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    loadedRef.current = null;
    setLoaded(null);
    setVerification(null);
    setEdits({});
    if (preset === "custom") setPreset("share-safe");
    setStatus(`Back to batch (${batchItems?.length ?? 0} files).`);
  };

  const removeBatchItem = (item: BatchItem) => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    const items = (batchItemsRef.current ?? []).filter((i) => i.id !== item.id);
    setBatch(items.length > 0 ? items : null);
    setStatus(
      items.length > 0
        ? `${item.name} removed. ${items.length} files in the batch.`
        : `${item.name} removed. The batch is empty.`,
    );
  };

  const downloadBatchItem = async (item: BatchItem) => {
    if (!item.metadata) return;
    setBusy(true);
    setError(null);
    try {
      const keepForItem = keepSetForPreset(item.metadata.fields, batchPreset);
      const result = buildExport(item.bytes, item.format, item.metadata, keepForItem, {});
      const report = await verifyExport(item.bytes, result.bytes, item.format, item.metadata, result);
      if (report.removedStillPresent.length > 0 || !report.pixelIdentical) {
        throw new Error(`Verification failed for ${item.name}; nothing was downloaded.`);
      }
      const filename = batchEntryName(item, result.removedIds.length, new Set());
      downloadBlob(
        new Blob([result.bytes.buffer as ArrayBuffer], {
          type: mimeTypeFor(item.format),
        }),
        filename,
      );
      setStatus(`Exported ${filename}. ${report.removedVerified.length} removed fields verified gone; pixel data byte-identical.`);
    } catch (itemError) {
      setError(itemError instanceof Error ? itemError.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  };

  const autoClearToggle = (
    <label className="batch-manifest-toggle">
      <input
        type="checkbox"
        checked={autoClear}
        onChange={(event) => setAutoClear(event.target.checked)}
      />
      Auto-clear after download
    </label>
  );

  const groupedFields = useMemo(() => {
    const groups = new Map<string, MetaField[]>();
    for (const group of GROUP_ORDER) {
      const inGroup = fields.filter((field) => field.group === group);
      if (inGroup.length > 0) groups.set(group, inGroup);
    }
    for (const field of fields) {
      if (!groups.has(field.group)) groups.set(field.group, [field]);
    }
    return [...groups.entries()];
  }, [fields]);

  const absentEditable = EDITABLE_FIELDS.filter(
    (def) => !fields.some((field) => field.id === def.key),
  );

  const removedCount = metadataFields(fields).filter(
    (field) => !isKept(field),
  ).length;
  const addedCount = absentEditable.filter((def) =>
    edits[def.key]?.trim(),
  ).length;
  const exportDiff = exportDiffSummary(fields, isKept, addedCount);

  /* Expand/collapse all covers every field group plus Add a field,
     so "all" means all. Buttons disable when they would be no-ops. */
  const hasAddFieldGroup = support === "full" && absentEditable.length > 0;
  const allGroupsOpen =
    groupedFields.every(([group]) => !collapsedGroups.has(group)) &&
    (!hasAddFieldGroup || addFieldOpen);
  const allGroupsClosed =
    groupedFields.every(([group]) => collapsedGroups.has(group)) &&
    (!hasAddFieldGroup || !addFieldOpen);
  const expandAllGroups = () => {
    setCollapsedGroups(new Set());
    setAddFieldOpen(true);
  };
  const collapseAllGroups = () => {
    setCollapsedGroups(new Set(groupedFields.map(([group]) => group)));
    setAddFieldOpen(false);
  };
  const setGroupOpen = (group: string, open: boolean) => {
    setCollapsedGroups((previous) => {
      if (previous.has(group) === !open) return previous;
      const next = new Set(previous);
      if (open) next.delete(group);
      else next.add(group);
      return next;
    });
  };

  /* Mobile sticky export bar: visible only while the real export
     card is off screen (CSS hides it entirely on desktop, where the
     card is sticky). */
  const exportBarVisible = shouldShowExportBar({
    loaded: loaded !== null || (batchItems !== null && !loaded),
    exportable:
      (support !== null && support !== "read-only") ||
      (batchItems !== null && batchIncluded > 0),
    toolView: view === "tool",
    exportCardVisible,
  });

  useEffect(() => {
    const card = exportCardRef.current;
    if (!card || view !== "tool") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setExportCardVisible(entry.isIntersecting);
      },
      // Root is the scroll region, not the viewport: the card is
      // visible only while it intersects the content area.
      { threshold: 0, root: mainRef.current },
    );
    observer.observe(card);
    return () => observer.disconnect();
  }, [loaded, batchItems, view]);

  /* If the bar hides while focus is inside it (the real card scrolled
     into view), hand focus to the real Download button instead of
     dropping it to <body>. */
  useEffect(() => {
    if (exportBarVisible) return;
    const bar = exportBarRef.current;
    if (bar && document.activeElement && bar.contains(document.activeElement)) {
      exportButtonRef.current?.focus({ preventScroll: true });
    }
  }, [exportBarVisible]);

  /* Desktop sticky column is taller than some viewports: bottom-align
     it (negative sticky top) so the export card + verification are
     never clipped below the fold while reviewing fields. */
  useEffect(() => {
    const column = previewColumnRef.current;
    if (!column) return;
    const apply = () => {
      const scrollerHeight =
        mainRef.current?.clientHeight ?? window.innerHeight;
      const top = Math.min(0, scrollerHeight - column.offsetHeight - 16);
      column.style.top = `${top}px`;
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(column);
    window.addEventListener("resize", apply);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", apply);
    };
  }, [loaded]);

  /* The mobile export bar sits above the pinned footer; publish the
     measured footer height so CSS can offset the bar by it (the
     footer text wraps on narrow screens, so it is not a constant). */
  useEffect(() => {
    const footer = footerRef.current;
    const app = appRef.current;
    if (!footer || !app) return;
    const apply = () => {
      app.style.setProperty("--footer-height", `${footer.offsetHeight}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(footer);
    return () => observer.disconnect();
  }, []);

  /* Bring the verification panel into view after export; focus stays
     on the Download button (the aria-live status announces it). */
  useEffect(() => {
    if (!verification) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const panel = verificationRef.current;
    if (!panel) return;
    // Smooth only for short hops; a smooth ride up 11,000 px of field
    // list (mobile sticky-bar export) is worse than an instant jump.
    const far = Math.abs(panel.getBoundingClientRect().top) > window.innerHeight;
    panel.scrollIntoView({
      block: "nearest",
      behavior: reduced || far ? "auto" : "smooth",
    });
  }, [verification]);

  return (
    <div ref={appRef} className={`${dragOver ? "app drag-over" : "app"}${(loaded && support && support !== "read-only") || (batchItems && !loaded && batchIncluded > 0) ? " has-export-bar" : ""}`}>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          // Hash is the router here; a plain #main jump would switch
          // views. Move focus without touching the hash.
          event.preventDefault();
          mainRef.current?.scrollTo({ top: 0 });
          document.getElementById("main")?.focus();
        }}
      >
        Skip to main content
      </a>
      {(loaded || batchItems) && view === "tool" && (
        <>
          <a
            className="skip-link"
            href="#fields"
            onClick={(event) => {
              event.preventDefault();
              // Land on the first field-group summary: a real control
              // whose outline shows, with toggles next in tab order.
              const target =
                fieldsColumnRef.current?.querySelector<HTMLElement>(
                  "summary, #batch-heading",
                ) ?? fieldsColumnRef.current;
              target?.focus({ preventScroll: true });
              target?.scrollIntoView({ block: "start" });
            }}
          >
            Skip to fields
          </a>
          {support !== "read-only" && (
            <a
              className="skip-link"
              href="#export"
              onClick={(event) => {
                event.preventDefault();
                exportCardRef.current?.focus({ preventScroll: true });
                exportCardRef.current?.scrollIntoView({ block: "start" });
              }}
            >
              Skip to export
            </a>
          )}
        </>
      )}
      <header className="topbar">
        <div className="brand">
          <a className="brand-link" href="./" aria-label="exif-scrub home">
          <svg viewBox="0 0 100 100" width="30" height="30" aria-hidden="true">
            <rect width="100" height="100" rx="20" fill="#0f172a" />
            <rect x="14" y="22" width="72" height="56" rx="8" fill="none" stroke="#f8fafc" strokeWidth="6" />
            <circle cx="36" cy="42" r="7" fill="#fbbf24" />
            <path d="M14 68 L42 48 L58 60 L72 50 L86 62 L86 78 L14 78 Z" fill="#38bdf8" />
          </svg>
          <span className="wordmark">exif-scrub</span>
          </a>
          <span className="wordmark-sub">photo metadata, scrubbed locally</span>
        </div>
        <nav className="topbar-nav" aria-label="Views">
          <a
            className={view === "tool" ? "nav-link active" : "nav-link"}
            href="#/"
            aria-current={view === "tool" ? "page" : undefined}
          >
            Tool
          </a>
          <a
            className={view === "history" ? "nav-link active" : "nav-link"}
            href="#/history"
            aria-current={view === "history" ? "page" : undefined}
          >
            Background &amp; history
          </a>
        </nav>
        <div className="topbar-actions">
          <ThemePicker mode={themeMode} onChange={setThemeMode} />
        </div>
      </header>

      <main
        id="main"
        className="main"
        tabIndex={-1}
        ref={mainRef}
        onScroll={(event) => {
          scrollPositionsRef.current[currentViewRef.current] =
            event.currentTarget.scrollTop;
        }}
      >
        <div className="view-stack" hidden={view !== "tool"}>
        <section className="intro">
          <h1 ref={toolHeadingRef} tabIndex={-1}>See what your photo reveals. Remove what it shouldn&apos;t.</h1>
          <p>
            <span className="intro-lead-full">
              Drop a photo, or several, to inspect EXIF, GPS, XMP, and IPTC
              metadata, choose what to keep, edit a few fields, and export
              a cleaned copy.{" "}
            </span>
            <span className="intro-lead-short">
              Drop photos, see their metadata, export cleaned copies.{" "}
            </span>
            <span className="intro-detail">
              New to this?{" "}
              <a href="#/history">Read the background &amp; history</a>:
              where EXIF came from, what failed, and what to remove.
            </span>
          </p>
        </section>

        <section className="dropzone" aria-label="Load a photo">
          <div className="dropzone-action">
            <div className="dropzone-heading">
            <span className="dropzone-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 16V5" />
                <path d="M7 9.5 12 4.5l5 5" />
                <path d="M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3" />
              </svg>
            </span>
            <p className="dropzone-title">
              {dragOver ? "Drop the photos to inspect them" : "Drag & drop photos anywhere"}
            </p>
            </div>
            <button
              type="button"
              ref={chooseButtonRef}
              className="button primary dropzone-button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              Choose photos
            </button>
            <p className="dropzone-sub">
              …or paste an image (Ctrl+V). Pasted screenshots usually
              carry no EXIF.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/mp4,video/quicktime,.heic,.heif,.mp4,.mov,.m4v"
              className="visually-hidden"
              multiple
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                if (files.length > 0) void loadFiles(files);
                event.target.value = "";
              }}
            />
          </div>
          <div className="dropzone-side">
            <ul className="support-pills" aria-label="What works with each format">
              {SUPPORT_PILLS.map((pill) => (
                <li key={pill.support} className="support-pill">
                  {pill.text}
                </li>
              ))}
            </ul>
            <p className="dropzone-privacy">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4.5 12.5 9.5 17.5 19.5 6.5" />
              </svg>
              <span>
                <strong>Nothing is uploaded</strong>: CSP{" "}
                <code>connect-src &apos;none&apos;</code> blocks network
                access.
              </span>
            </p>
            <div className="dropzone-samples">
              <p className="sample-label">Or try a fictional sample:</p>
              <div className="sample-buttons">
                {(
                  [
                    ["jpeg", "JPEG"],
                    ["png", "PNG"],
                    ["heic", "HEIC"],
                  ] as const
                ).map(([variant, label]) => (
                  <button
                    key={variant}
                    type="button"
                    className="button secondary sample-button"
                    onClick={() => void loadSample(variant)}
                    disabled={busy}
                  >
                    {sampleThumbs[variant] && (
                      <img src={sampleThumbs[variant]!} alt="" aria-hidden="true" width="56" height="42" />
                    )}
                    <span className="sample-button-text">
                      <strong>{label} sample</strong>
                      <span>
                        {supportFor(variant) === "full"
                          ? "view, edit, export"
                          : "view and strip"}
                      </span>
                    </span>
                  </button>
                ))}
                {(loaded || batchItems) && (
                  <button type="button" className="button secondary" onClick={() => clearPhoto()} disabled={busy}>
                    {batchItems && !loaded ? "Clear all" : "Clear photo"}
                  </button>
                )}
              </div>
              <p className="sample-note">
                Fictional metadata planted: GPS 0, 0, serial, PNG
                AI prompt. HEIC preview varies by browser.
              </p>
            </div>
          </div>
        </section>

        <p className="status" role="status" aria-live="polite">
          {status}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        {loaded && batchItems && (
          <p className="batch-banner">
            <button type="button" className="button secondary" onClick={backToBatch}>
              Back to batch ({batchItems.length} files)
            </button>
            <span>Edits in the editor do not change batch rows.</span>
          </p>
        )}

        {batchItems && !loaded && (
          <section className="workspace" aria-label="Batch photo metadata">
            <div className="preview-column" ref={previewColumnRef}>
              <div className="card export-card" ref={exportCardRef} tabIndex={-1}>
                <h2>Batch export</h2>
                <div className="preset-row" role="group" aria-label="Privacy preset" aria-describedby="batch-preset-description">
                  {(Object.keys(PRESET_LABELS) as (keyof typeof PRESET_LABELS)[]).map(
                    (key) => (
                      <button
                        key={key}
                        type="button"
                        className={batchPreset === key ? "button preset active" : "button preset"}
                        aria-pressed={batchPreset === key}
                        onClick={() => applyPreset(key)}
                      >
                        {PRESET_LABELS[key]}
                      </button>
                    ),
                  )}
                </div>
                <p className="preset-description" id="batch-preset-description" aria-live="polite">
                  {PRESET_DESCRIPTIONS[batchPreset]}
                </p>
                <p className="export-note">
                  Each file is cleaned without re-encoding and verified
                  by re-parsing before it enters the ZIP. Edit only
                  produces verified copies.
                </p>
                {batchOrientationLoss > 0 && (
                  <p className="warning">
                    {batchOrientationLoss} photo{batchOrientationLoss === 1 ? "" : "s"} would
                    lose the Orientation tag and may display sideways in
                    some viewers.
                  </p>
                )}
                {batchWarn && <p className="warning">{batchWarn}</p>}
                <label className="batch-manifest-toggle">
                  <input
                    type="checkbox"
                    checked={includeManifest}
                    onChange={(event) => setIncludeManifest(event.target.checked)}
                  />
                  Include report (field labels only, no values)
                </label>
                {autoClearToggle}
                <p className="export-diff">
                  {batchItems.length} files, {batchIncluded} to clean,{" "}
                  {batchSkipped} skipped, {batchRemovedTotal} fields removed
                </p>
                {batchProgress && (
                  <div className="batch-progress">
                    <progress
                      max={batchProgress.total}
                      value={batchProgress.done}
                      aria-label={`Cleaning ${batchProgress.done} of ${batchProgress.total}`}
                    />
                    <span>
                      Cleaning {Math.min(batchProgress.done + 1, batchProgress.total)} of{" "}
                      {batchProgress.total}
                      {batchProgress.name ? `: ${batchProgress.name}` : ""}
                    </span>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => {
                        batchCancelRef.current = true;
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}
                <div className="export-actions">
                  <button
                    type="button"
                    className="button primary"
                    ref={exportButtonRef}
                    onClick={() => void downloadBatch()}
                    disabled={busy || batchIncluded === 0}
                  >
                    Download ZIP ({batchIncluded})
                  </button>
                  <button type="button" className="button secondary" onClick={() => clearPhoto()} disabled={busy}>
                    Clear all
                  </button>
                </div>
              </div>
            </div>
            <div className="fields-column" ref={fieldsColumnRef} tabIndex={-1}>
              <BatchPanel
                items={batchItems}
                preset={batchPreset}
                results={batchResults}
                busy={busy}
                onRemove={removeBatchItem}
                onOpen={openBatchItem}
                onDownloadOne={(item) => void downloadBatchItem(item)}
              />
            </div>
          </section>
        )}

        {loaded && support && (
          <section className="workspace" aria-label="Photo metadata">
            <div className="preview-column" ref={previewColumnRef}>
              <div className="card preview-card">
                {!isVideoFormat(loaded.format) && loaded.previewUrl && !previewFailed ? (
                  <img
                    className="preview"
                    src={loaded.previewUrl}
                    alt={`Preview of ${loaded.name}`}
                    onError={() => setPreviewFailed(true)}
                  />
                ) : (
                  <div className="preview-placeholder">
                    <p>
                      {isVideoFormat(loaded.format)
                        ? "No preview: video is inspected, not played."
                        : `No preview: this browser cannot render ${FORMAT_LABELS[loaded.format]}.`}
                    </p>
                    <p>Metadata below is still readable.</p>
                  </div>
                )}
                <dl className="file-facts">
                  <div>
                    <dt>File</dt>
                    <dd>{loaded.name}</dd>
                  </div>
                  <div>
                    <dt>Format</dt>
                    <dd>
                      {FORMAT_LABELS[loaded.format]} ·{" "}
                      {support === "full"
                        ? "view, edit & export"
                        : support === "strip-only"
                          ? "view & strip-all export"
                          : "read-only"}
                    </dd>
                  </div>
                  <div>
                    <dt>Size</dt>
                    <dd>{formatBytes(loaded.bytes.length)}</dd>
                  </div>
                  <div>
                    <dt>Fields</dt>
                    <dd>
                      {metadataCount} metadata fields · {counts.high} high ·{" "}
                      {counts.medium} medium · {counts.low} low risk
                      {support === "full" && detailRowCount > 0
                        ? ` · ${detailRowCount} detail rows under parent blocks`
                        : ""}
                    </dd>
                  </div>
                </dl>
                {loaded.metadata.warnings.map((warning) => (
                  <p key={warning} className="warning">
                    {warning}
                  </p>
                ))}
              </div>

              <div className="card export-card" ref={exportCardRef} tabIndex={-1}>
                <h2>Export</h2>
                {support === "full" && (
                  <>
                    <div className="preset-row" role="group" aria-label="Privacy preset" aria-describedby="preset-description">
                      {(Object.keys(PRESET_LABELS) as (keyof typeof PRESET_LABELS)[]).map(
                        (key) => (
                          <button
                            key={key}
                            type="button"
                            className={preset === key ? "button preset active" : "button preset"}
                            aria-pressed={preset === key}
                            onClick={() => applyPreset(key)}
                          >
                            {PRESET_LABELS[key]}
                          </button>
                        ),
                      )}
                      {preset === "custom" && (
                        <span className="preset-custom" aria-live="polite">
                          Custom selection
                        </span>
                      )}
                    </div>
                    <p
                      className="preset-description"
                      id="preset-description"
                      aria-live="polite"
                    >
                      {PRESET_DESCRIPTIONS[preset]}
                    </p>
                    <p className="export-note">
                      Typing in an Edit box keeps that field. Image
                      data copies byte for byte, never re-encoded.
                    </p>
                    {orientationWarning && (
                      <p className="warning">
                        Orientation is marked for removal. Without it, some
                        viewers will display this photo rotated. Keep it
                        unless the pixels are already upright.
                      </p>
                    )}
                  </>
                )}
                {support === "strip-only" && (
                  <p className="export-note">
                    {isVideoFormat(loaded.format)
                      ? `${FORMAT_LABELS[loaded.format]} export zeroes dates and metadata boxes in place, so size, media bytes, and chunk offsets do not move. Timed sample data is kept and disclosed above; fragmented, encrypted, and over-512 MB files are inspect-only.`
                      : loaded.format === "avif" || loaded.format === "heic"
                      ? `${FORMAT_LABELS[loaded.format]} export zeroes Exif, XMP, and thumbnail items in place, so file size, offsets, and image data do not move. Auxiliary images and the color profile are kept and disclosed above.${loaded.format === "heic" ? " Real-device Apple and Windows tolerance is unverified; keep your original until you have opened the cleaned copy on your device." : ""}`
                      : `${FORMAT_LABELS[loaded.format]} export removes all metadata extension blocks and copies the image data byte for byte, animation timing and looping included.`}{" "}
                    Per-field editing: JPEG, PNG, WebP, and TIFF.
                  </p>
                )}
                {support === "read-only" && (
                  <p className="export-note">
                    {FORMAT_LABELS[loaded.format]} is read-only here
                    {loaded.metadata.supportReason
                      ? `: ${loaded.metadata.supportReason}`
                      : ": the browser cannot rewrite it losslessly."}{" "}
                    {isVideoFormat(loaded.format)
                      ? "No cleaned copy is exported. "
                      : "Convert to JPEG first if you need a cleaned copy. "}
                    <a href="#/history">
                      Why view only? See The file formats in Background
                      &amp; history
                    </a>
                    .
                  </p>
                )}
                {verification && (
                  <div className="verification" aria-label="Export verification" ref={verificationRef}>
                    <h3>Export verified by re-parsing the new file</h3>
                    <ul>
                      <li>
                        {verification.removedVerified.length} removed field
                        {verification.removedVerified.length === 1 ? "" : "s"}{" "}
                        confirmed gone
                        {verification.removedStillPresent.length > 0 &&
                          `; WARNING, still present: ${verification.removedStillPresent.join(", ")}`}
                      </li>
                      <li>
                        {verification.keptPresent.length} kept fields confirmed present
                        {verification.keptMissing.length > 0 &&
                          `; missing after export: ${verification.keptMissing.join(", ")}`}
                      </li>
                      <li>
                        Pixel data{" "}
                        {verification.pixelIdentical
                          ? "byte-identical to the original"
                          : "DIFFERS from the original"}
                      </li>
                      <li>
                        Size {formatBytes(verification.originalSize)} →{" "}
                        {formatBytes(verification.exportedSize)}
                      </li>
                    </ul>
                    {verification.keptPresent.length > 0 && (
                      <details className="kept-fields-details">
                        <summary>
                          Kept fields confirmed present (
                          {verification.keptPresent.length})
                        </summary>
                        <ul className="kept-fields">
                          {verification.keptPresent.map((label, index) => (
                            <li key={`${label}-${index}`}>{label}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                )}
                {support !== "read-only" && metadataCount > 0 && (
                  <p className="export-diff">{exportDiff.label}</p>
                )}
                {support !== "read-only" && autoClearToggle}
                <div className="export-actions">
                  <button
                    type="button"
                    className="button primary"
                    ref={exportButtonRef}
                    onClick={() => void exportImage()}
                    disabled={busy || support === "read-only" || Object.keys(editErrors).length > 0}
                  >
                    {support === "read-only"
                      ? "Export unavailable (read-only)"
                      : support === "strip-only"
                        ? "Download stripped copy"
                        : "Download cleaned copy"}
                  </button>
                  <button type="button" className="button secondary" onClick={exportReport}>
                    JSON report
                  </button>
                </div>
                {Object.keys(editErrors).length > 0 && (
                  <p className="warning">
                    Fix the highlighted edit below to enable export.
                  </p>
                )}
              </div>
            </div>

            <div className="fields-column" ref={fieldsColumnRef} tabIndex={-1}>
              {metadataCount === 0 && (
                <div className="card empty-fields">
                  <h2>No metadata found</h2>
                  <p>
                    This file carries no EXIF, GPS, XMP, or IPTC metadata
                    that exif-scrub can read. That is common for
                    screenshots, pasted images, and photos that already
                    passed through a messaging app (most strip metadata
                    on upload). Nothing to scrub. Sharing it as-is does
                    not leak metadata.
                    {fields.length > 0 &&
                      " Basic file facts (dimensions and the like) are listed below; no export removes those."}
                  </p>
                </div>
              )}
              {groupedFields.length + (hasAddFieldGroup ? 1 : 0) > 1 && (
                <div className="group-controls">
                  <button
                    type="button"
                    className="button secondary group-control"
                    onClick={expandAllGroups}
                    disabled={allGroupsOpen}
                  >
                    Expand all
                  </button>
                  <button
                    type="button"
                    className="button secondary group-control"
                    onClick={collapseAllGroups}
                    disabled={allGroupsClosed}
                  >
                    Collapse all
                  </button>
                </div>
              )}
              {groupedFields.map(([group, groupFields]) => {
                const reasonPlan = groupReasonPlan(groupFields);
                return (
                  <details
                    key={group}
                    className="card field-group"
                    open={!collapsedGroups.has(group)}
                    onToggle={(event) =>
                      setGroupOpen(group, event.currentTarget.open)
                    }
                  >
                    <summary>
                      <h2>{group}</h2>
                      <span className="group-chevron" aria-hidden="true" />
                      <span className="group-count">
                        {groupRemovalSummary(groupFields, isKept).label}
                      </span>
                    </summary>
                    <div className="group-reasons">
                      {reasonPlan.intro.map((entry) => (
                        <p key={`${entry.risk}-${entry.reason}`} className="group-reason">
                          <span className={`risk-badge risk-${entry.risk}`}>
                            {RISK_LABELS[entry.risk]}
                          </span>
                          <span className="group-reason-text">{entry.reason}</span>
                        </p>
                      ))}
                    </div>
                    {group === "Location (GPS)" &&
                      (() => {
                        const coordinates = combinedCoordinates(fields);
                        return coordinates ? (
                          <GpsCoordinateLine
                            key={`${loaded.name}-${coordinates.text}`}
                            text={coordinates.text}
                          />
                        ) : null;
                      })()}
                    <ul className="field-list">
                      {groupFields.map((field) => (
                        <FieldRow
                          key={field.id}
                          field={field}
                          kept={isKept(field)}
                          editable={support === "full"}
                          showReason={reasonPlan.fieldReasonIds.has(field.id)}
                          editValue={edits[field.id] ?? ""}
                          editError={editErrors[field.id]}
                          onToggle={() => toggleKeep(field)}
                          onEdit={(value) => changeEdit(field.id, value)}
                        />
                      ))}
                    </ul>
                  </details>
                );
              })}

              {hasAddFieldGroup && (
                <details
                  className="card field-group"
                  open={addFieldOpen}
                  onToggle={(event) =>
                    setAddFieldOpen(event.currentTarget.open)
                  }
                >
                  <summary>
                    <h2>Add a field</h2>
                    <span className="group-chevron" aria-hidden="true" />
                    <span className="group-count">
                      {addedCount} of {absentEditable.length} added
                    </span>
                  </summary>
                  <p className="export-note">
                    These editable fields are not in the photo. Fill one in
                    to add it on export; leave blank to add nothing.
                  </p>
                  <ul className="field-list">
                    {absentEditable.map((def) => (
                      <li key={def.key} className="field-row">
                        <div className="field-main">
                          <span className="field-label">{def.label}</span>
                          <span className="field-value muted">Not present</span>
                          <label className="edit-label">
                            <span className="edit-prefix" aria-hidden="true">Add</span>
                            <span className="visually-hidden">
                              Add {def.label} ({def.hint})
                            </span>
                            <input
                              type="text"
                              value={edits[def.key] ?? ""}
                              placeholder={def.hint}
                              onChange={(event) => changeEdit(def.key, event.target.value)}
                              aria-invalid={Boolean(editErrors[def.key])}
                              aria-describedby={
                                editErrors[def.key] ? `edit-error-${def.key}` : undefined
                              }
                            />
                          </label>
                          {editErrors[def.key] && (
                            <span className="edit-error" id={`edit-error-${def.key}`}>
                              {editErrors[def.key]}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </section>
        )}

        <section className="card matrix" aria-label="Format support" tabIndex={0}>
          <h2>What works with each format</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Format</th>
                <th scope="col">View metadata</th>
                <th scope="col">Edit / choose fields</th>
                <th scope="col">Cleaned export</th>
              </tr>
            </thead>
            <tbody>
              {MATRIX_ROWS.map((row) => (
                <tr key={row.format}>
                  <td>{row.label}</td>
                  <td>{row.view}</td>
                  <td>{row.edit}</td>
                  <td>{row.exportText}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="export-note">
            Exports never overwrite your original or re-encode:
            metadata is removed or rebuilt, pixel data copied byte for
            byte, then verified by re-parsing. Why levels differ:{" "}
            <a href="#/history">
              The file formats section in Background &amp; history
            </a>
            .
          </p>
        </section>

        <section className="card faq" aria-label="Frequently asked questions">
          <h2>Frequently asked questions</h2>
          <div className="group-controls">
            <button
              type="button"
              className="button secondary group-control"
              disabled={openFaq.size === FAQ.length}
              onClick={() =>
                setOpenFaq(new Set(FAQ.map((e) => e.question)))
              }
            >
              Expand all
            </button>
            <button
              type="button"
              className="button secondary group-control"
              disabled={openFaq.size === 0}
              onClick={() => setOpenFaq(new Set())}
            >
              Collapse all
            </button>
          </div>
          {FAQ_GROUPS.map((group) => {
            const entries = FAQ.filter((e) => e.group === group);
            return (
              <div className="faq-group" key={group}>
                <h3 className="faq-group-label">
                  {group}
                  <span className="group-count">{entries.length}</span>
                </h3>
                <div className="faq-list">
                  {entries.map((entry) => (
                    <details
                      className="faq-entry"
                      key={entry.question}
                      open={openFaq.has(entry.question)}
                      onToggle={(event) => {
                        const open = event.currentTarget.open;
                        setOpenFaq((prev) => {
                          const next = new Set(prev);
                          if (open) next.add(entry.question);
                          else next.delete(entry.question);
                          return next;
                        });
                      }}
                    >
                      <summary>
                        <h4>{entry.question}</h4>
                        <span className="group-chevron" aria-hidden="true" />
                      </summary>
                      <p>{entry.answer}</p>
                    </details>
                  ))}
                </div>
              </div>
            );
          })}
          <p className="faq-stuck">
            Still stuck? The{" "}
            <a href="#/history">Background &amp; history</a> page goes
            deeper, and bugs belong in{" "}
            <a
              href="https://github.com/enonymous1/exif-scrub/issues"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub issues
            </a>
            . Describe the format and what happened, and never attach
            the photo itself.
          </p>
          <p className="faq-credit">
            Built with{" "}
            <a href="https://github.com/mattiasw/ExifReader" target="_blank" rel="noopener noreferrer">
              ExifReader
            </a>{" "}
            for reading; EXIF writing is done by the project&apos;s
            own raw-entry writer. Source on{" "}
            <a href="https://github.com/enonymous1/exif-scrub" target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
            .
          </p>
        </section>
        </div>
        <div className="view-stack" hidden={view !== "history"}>
          <HistoryPage
            headingRef={historyHeadingRef}
            toolPreset={preset}
            active={view === "history"}
          />
        </div>
      </main>

      {((loaded && support && support !== "read-only") || (batchItems && !loaded && batchIncluded > 0)) && (
        <div
          ref={exportBarRef}
          className={exportBarVisible ? "export-bar visible" : "export-bar"}
          role="region"
          aria-label="Export"
          aria-hidden={!exportBarVisible}
          inert={!exportBarVisible}
        >
          <div className="export-bar-text">
            {batchItems && !loaded ? (
              <button
                type="button"
                className="export-bar-preset-button"
                onClick={cyclePreset}
                aria-label={`Privacy preset: ${PRESET_LABELS[batchPreset]}. Activate to change preset.`}
              >
                <span className="export-bar-preset">{PRESET_LABELS[batchPreset]}</span>
                <span className="export-bar-cycle" aria-hidden="true">↻</span>
              </button>
            ) : support === "strip-only" ? (
              <span className="export-bar-preset">Strip all metadata</span>
            ) : (
              <button
                type="button"
                className="export-bar-preset-button"
                onClick={cyclePreset}
                aria-label={`Privacy preset: ${
                  preset === "custom"
                    ? "Custom selection"
                    : PRESET_LABELS[preset]
                }. Activate to change preset.`}
              >
                <span className="export-bar-preset">
                  {preset === "custom"
                    ? "Custom selection"
                    : PRESET_LABELS[preset]}
                </span>
                <span className="export-bar-cycle" aria-hidden="true">
                  ↻
                </span>
              </button>
            )}
            <span className="export-bar-sub">
              {batchItems && !loaded
                ? `${batchIncluded} files, ${batchRemovedTotal} fields removed`
                : Object.keys(editErrors).length > 0
                  ? "Fix the highlighted edit to export"
                  : `${removedCount} of ${metadataCount} fields removed`}
            </span>
          </div>
          <button
            type="button"
            className="button primary export-bar-button"
            onClick={() =>
              batchItems && !loaded ? void downloadBatch() : void exportImage()
            }
            disabled={busy || (!(batchItems && !loaded) && Object.keys(editErrors).length > 0)}
          >
            {batchItems && !loaded ? `Download ZIP (${batchIncluded})` : "Download"}
          </button>
        </div>
      )}

      <footer className="footer" ref={footerRef}>
        <p>
          exif-scrub v0.6.18
          <span className="footer-tagline">
            {" "}
            · Your photos never leave this tab
          </span>{" "}
          ·{" "}
          <a href="https://github.com/enonymous1/exif-scrub" target="_blank" rel="noopener noreferrer">
            Source
          </a>
        </p>
      </footer>
    </div>
  );
}

/* Combined GPS coordinate line with copy. No map link, no network:
   the clipboard is local, and if it is unavailable or denied the
   coordinates appear in a selectable text field instead. */
function GpsCoordinateLine({ text }: { text: string }) {
  const [copyStatus, setCopyStatus] = useState("");
  const [showFallback, setShowFallback] = useState(false);
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(text);
      setShowFallback(false);
      setCopyStatus("Coordinates copied.");
    } catch {
      setShowFallback(true);
      setCopyStatus(
        "Copy failed. Select the coordinates and copy them manually.",
      );
    }
  };
  return (
    <div className="gps-coordinate">
      <span className="gps-coordinate-label">Coordinates</span>
      <code className="gps-coordinate-text">{text}</code>
      <button
        type="button"
        className="button secondary gps-copy-button"
        onClick={() => void copy()}
      >
        Copy coordinates
      </button>
      {showFallback && (
        <input
          className="gps-coordinate-fallback"
          type="text"
          readOnly
          value={text}
          aria-label="Coordinates, select and copy manually"
          onFocus={(event) => event.currentTarget.select()}
          onClick={(event) => event.currentTarget.select()}
        />
      )}
      <span className="gps-copy-status" role="status" aria-live="polite">
        {copyStatus}
      </span>
    </div>
  );
}

function FieldRow({
  field,
  kept,
  editable,
  showReason,
  editValue,
  editError,
  onToggle,
  onEdit,
}: {
  field: MetaField;
  kept: boolean;
  editable: boolean;
  /** True only when this field's risk reason differs from the group
      intro reason for its tier (see groupReasonPlan). */
  showReason: boolean;
  editValue: string;
  editError: string | undefined;
  onToggle: () => void;
  onEdit: (value: string) => void;
}) {
  const def = field.editableKey
    ? (editableDefForKey(field.editableKey) ??
      (field.removal.kind === "chunk"
        ? textEditDefForKeyword(field.removal.keyword)
        : undefined))
    : undefined;
  const isDisplay = field.removal.kind === "display";
  return (
    <li className={kept ? "field-row" : "field-row removed"}>
      <div className="field-main">
        <span className="field-label">
          {field.label}
          <span className={`risk-badge risk-${field.risk}`} title={field.riskReason}>
            {RISK_LABELS[field.risk]}
          </span>
        </span>
        <span className="field-value">{field.value || "(empty)"}</span>
        {showReason && <span className="field-reason">{field.riskReason}</span>}
        {editable && def && (
          <label className="edit-label">
            <span className="edit-prefix" aria-hidden="true">Edit</span>
            <span className="visually-hidden">
              Edit {def.label} ({def.hint})
            </span>
            <input
              type="text"
              value={editValue}
              placeholder={def.hint}
              onChange={(event) => onEdit(event.target.value)}
              aria-invalid={Boolean(editError)}
              aria-describedby={editError ? `edit-error-${field.id}` : undefined}
            />
          </label>
        )}
        {editError && (
          <span className="edit-error" id={`edit-error-${field.id}`}>
            {editError}
          </span>
        )}
      </div>
      <div className="field-action">
        {editable && !isDisplay ? (
          <label className="keep-toggle">
            <input
              type="checkbox"
              checked={kept}
              onChange={onToggle}
              aria-label={`Keep ${field.label}`}
            />
            {/* Label always reads Keep, matching the accessible name;
                the checked state (plus row strikethrough) carries
                kept vs removed. */}
            <span>Keep</span>
          </label>
        ) : (
          <span className={kept ? "action-tag kept" : "action-tag removed"}>
            {kept ? "Kept" : "Removed"}
          </span>
        )}
      </div>
    </li>
  );
}
