import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
  keptPredicate,
  metadataFields,
  riskCounts,
  validateEdit,
  type MetaField,
  type Preset,
  type Risk,
} from "./lib/fields";
import {
  FORMAT_LABELS,
  detectFormat,
  extensionFor,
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
import { makeSamplePhoto } from "./lib/sample";
import { shouldShowExportBar } from "./lib/ui";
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
          `${name} does not look like a supported image (JPEG, PNG, WebP, HEIC, AVIF, TIFF, or GIF). Nothing was loaded.`,
        );
      }
      const metadata = await readMetadata(bytes, format);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: `image/${format === "jpeg" ? "jpeg" : format}`,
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
      const support = supportFor(format);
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
      const file = event.dataTransfer?.files?.[0];
      if (file) {
        scrollPositionsRef.current.tool = 0;
        window.location.hash = hashForView("tool");
        void loadFile(file);
      }
    };
    const onPaste = (event: ClipboardEvent) => {
      const file = event.clipboardData?.files?.[0];
      if (file) {
        event.preventDefault();
        scrollPositionsRef.current.tool = 0;
        window.location.hash = hashForView("tool");
        void loadFile(file);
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
  }, [loadFile]);

  const loadSample = useCallback(async () => {
    setBusy(true);
    try {
      const bytes = await makeSamplePhoto();
      await loadBytes("sample-photo.jpg", bytes);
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
  const clearPhoto = useCallback(() => {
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
    setStatus("Photo cleared. Nothing is loaded.");
    chooseButtonRef.current?.focus();
  }, []);

  const fields = loaded?.metadata.fields ?? [];
  const support = loaded ? supportFor(loaded.format) : null;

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
      const def = editableDefForKey(key);
      if (!def || value.trim() === "") continue;
      const error = validateEdit(def, value);
      if (error) errors[key] = error;
    }
    return errors;
  }, [edits]);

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
    const index = order.indexOf(preset as Exclude<Preset, "custom">);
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
          type: `image/${loaded.format === "jpeg" ? "jpeg" : loaded.format}`,
        }),
        filename,
      );
      setStatus(
        `Exported ${filename}. ${report.removedVerified.length} removed fields verified gone; pixel data ${report.pixelIdentical ? "byte-identical" : "changed"}.`,
      );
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
      version: "0.5.12",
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
    loaded: loaded !== null,
    exportable: support !== null && support !== "read-only",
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
  }, [loaded, view]);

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
    <div ref={appRef} className={`${dragOver ? "app drag-over" : "app"}${loaded && support && support !== "read-only" ? " has-export-bar" : ""}`}>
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
      {loaded && view === "tool" && (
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
                  "summary",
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
              Drop a photo to inspect its EXIF, GPS, XMP, and IPTC
              metadata, choose what to keep, edit a few fields, and export
              a cleaned copy.{" "}
            </span>
            <span className="intro-lead-short">
              Drop a photo, see its metadata, export a cleaned copy.{" "}
            </span>
            <span className="intro-detail">
              <strong>Nothing is uploaded</strong>: this page runs under a
              Content Security Policy of{" "}
              <code>connect-src &apos;none&apos;</code>, so the browser
              itself blocks any network connection. New to this?{" "}
              <a href="#/history">Read the background &amp; history</a>:
              where EXIF came from, what failed, and what to remove.
            </span>
          </p>
        </section>

        <section className="dropzone" aria-label="Load a photo">
          <p className="dropzone-title">
            {dragOver ? "Drop the photo to inspect it" : "Drag & drop a photo anywhere"}
          </p>
          <p className="dropzone-sub">
            …or paste an image (Ctrl+V on desktop). Pasted screenshots usually
            carry no EXIF. That result is shown honestly too.
          </p>
          <button
            type="button"
            ref={chooseButtonRef}
            className="button primary dropzone-button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            Choose a photo
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.heic,.heif,.avif,.tif,.tiff"
            className="visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void loadFile(file);
              event.target.value = "";
            }}
          />
        </section>
        <p className="trust-row">
          <strong>Nothing is uploaded</strong>: CSP{" "}
          <code>connect-src &apos;none&apos;</code> blocks this page from
          any network connection.{" "}
          <a href="#/history">Background &amp; history</a>
        </p>
        <div className="sample-row">
          <button type="button" className="button secondary" onClick={() => void loadSample()} disabled={busy}>
            Try the fictional sample photo
          </button>
          {loaded && (
            <button type="button" className="button secondary" onClick={clearPhoto} disabled={busy}>
              Clear photo
            </button>
          )}
          <span className="sample-note">
            Drawn in your browser, planted with GPS at Null Island (0, 0),
            serial FICTIONAL-0001, and a sample artist name.
          </span>
        </div>

        <p className="status" role="status" aria-live="polite">
          {status}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        {loaded && support && (
          <section className="workspace" aria-label="Photo metadata">
            <div className="preview-column" ref={previewColumnRef}>
              <div className="card preview-card">
                {loaded.previewUrl && !previewFailed ? (
                  <img
                    className="preview"
                    src={loaded.previewUrl}
                    alt={`Preview of ${loaded.name}`}
                    onError={() => setPreviewFailed(true)}
                  />
                ) : (
                  <div className="preview-placeholder">
                    <p>No preview: this browser cannot render {FORMAT_LABELS[loaded.format]}.</p>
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
                        ? ` · ${detailRowCount} detail rows under segment parents`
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
                      Typing in a field&apos;s Edit box keeps that field.
                      The compressed image data is copied byte for byte and
                      never re-encoded, so quality does not change.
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
                    {FORMAT_LABELS[loaded.format]} export removes all
                    metadata chunks and copies the image data byte for
                    byte. Per-field editing is JPEG-only.
                  </p>
                )}
                {support === "read-only" && (
                  <p className="export-note">
                    {FORMAT_LABELS[loaded.format]} is read-only here: the
                    browser cannot rewrite it losslessly. Convert to JPEG
                    first if you need a cleaned copy.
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
              <tr>
                <td>JPEG</td>
                <td>Yes</td>
                <td>Yes</td>
                <td>Lossless, per-field</td>
              </tr>
              <tr>
                <td>PNG</td>
                <td>Yes</td>
                <td>No</td>
                <td>Strip all metadata chunks</td>
              </tr>
              <tr>
                <td>WebP</td>
                <td>Yes (EXIF chunk)</td>
                <td>No</td>
                <td>Strip EXIF/XMP chunks</td>
              </tr>
              <tr>
                <td>HEIC / AVIF / TIFF</td>
                <td>Yes</td>
                <td>No</td>
                <td>Read-only</td>
              </tr>
            </tbody>
          </table>
          <p className="export-note">
            Exports never overwrite your original and never re-encode the
            image: metadata segments/chunks are removed or rebuilt and the
            compressed pixel data is copied byte for byte, then verified
            by re-parsing the result.
          </p>
        </section>

        <section className="card faq" aria-label="How it works and limitations">
          <h2>How it works, and its limits</h2>
          <ul>
            <li>
              <strong>Private by construction.</strong> No uploads, no
              analytics, no external fonts or scripts. The built page
              carries <code>connect-src &apos;none&apos;</code>, so even
              a compromised script could not phone home with your photo.
            </li>
            <li>
              <strong>Risk tiers are advice, not law.</strong> GPS,
              serials, owner names, and the embedded thumbnail are high
              risk; timestamps and device details medium; exposure
              settings low. Unrecognized fields default to medium and
              are removed by Share-safe.
            </li>
            <li>
              <strong>MakerNote offsets.</strong> If you keep a
              manufacturer MakerNote while other EXIF changes, its
              internal offsets may no longer line up. Share-safe removes
              it; Edit only with no changes preserves the whole EXIF
              block byte-for-byte.
            </li>
            <li>
              <strong>Unknown tags.</strong> Tags the tool cannot name
              are listed as medium-risk fields. Share-safe removes
              them; keep one and the writer preserves it
              byte-for-byte.
            </li>
            <li>
              Built with{" "}
              <a href="https://github.com/mattiasw/ExifReader" target="_blank" rel="noopener noreferrer">
                ExifReader
              </a>{" "}
              for reading; JPEG EXIF writing is done by the
              project&apos;s own raw-entry writer. Source on{" "}
              <a href="https://github.com/enonymous1/exif-scrub" target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
              .
            </li>
          </ul>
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

      {loaded && support && support !== "read-only" && (
        <div
          ref={exportBarRef}
          className={exportBarVisible ? "export-bar visible" : "export-bar"}
          role="region"
          aria-label="Export"
          aria-hidden={!exportBarVisible}
          inert={!exportBarVisible}
        >
          <div className="export-bar-text">
            {support === "strip-only" ? (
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
              {Object.keys(editErrors).length > 0
                ? "Fix the highlighted edit to export"
                : `${removedCount} of ${metadataCount} fields removed`}
            </span>
          </div>
          <button
            type="button"
            className="button primary export-bar-button"
            onClick={() => void exportImage()}
            disabled={busy || Object.keys(editErrors).length > 0}
          >
            Download
          </button>
        </div>
      )}

      <footer className="footer" ref={footerRef}>
        <p>
          exif-scrub v0.5.12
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
  const def = field.editableKey ? editableDefForKey(field.editableKey) : undefined;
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
