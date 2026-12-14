/* Hash routing for the two views. No router library: "#/history"
   (and in-page source anchors, "#source-...") is the history view;
   everything else is the tool. In-page anchors must not bounce the
   reader into the other view. */

export type View = "tool" | "history";

export function parseRoute(hash: string): View {
  const normalized = hash.replace(/^#/, "").replace(/\/$/, "");
  return normalized === "/history" || normalized.startsWith("source-")
    ? "history"
    : "tool";
}

export function hashForView(view: View): string {
  return view === "history" ? "#/history" : "#/";
}
