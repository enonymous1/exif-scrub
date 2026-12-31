/**
 * Pure UI-state helpers. Kept framework-free so the rules are
 * unit-testable; the wiring lives in App.
 */

export const AUTO_CLEAR_STORAGE_KEY = "exif-scrub-auto-clear";

/** Opt-in only: anything but the stored "1" means off. The stored
 * value is this preference alone, never photo data or filenames. */
export function readStoredAutoClear(
  storage: Pick<Storage, "getItem"> | null | undefined,
): boolean {
  try {
    return storage?.getItem(AUTO_CLEAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function storeAutoClear(
  storage: Pick<Storage, "setItem"> | null | undefined,
  enabled: boolean,
): void {
  try {
    storage?.setItem(AUTO_CLEAR_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Private mode: the choice still applies for the session.
  }
}

export interface ExportBarState {
  /** A photo is loaded. */
  loaded: boolean;
  /** Export is possible for this format (not read-only). */
  exportable: boolean;
  /** The tool view is showing (not Background & history). */
  toolView: boolean;
  /** The real export card intersects the viewport. */
  exportCardVisible: boolean;
}

/**
 * The sticky bar exists for one situation: on a narrow screen the
 * export card has scrolled away while the user reviews fields.
 * Whenever the real card is on screen the bar hides, so there is
 * never a duplicate call to action competing with it. (CSS also
 * hides the bar entirely above the mobile breakpoint, where the
 * export card is sticky in the preview column.)
 */
export function shouldShowExportBar(state: ExportBarState): boolean {
  return (
    state.loaded &&
    state.exportable &&
    state.toolView &&
    !state.exportCardVisible
  );
}
