/**
 * Pure UI-state helpers for the mobile sticky export bar. Kept
 * framework-free so the visibility rules are unit-testable; the
 * IntersectionObserver wiring lives in App.
 */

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
