/* Hash routing for the two views. No router library: the whole
   route space is "#/history" vs everything else (the tool). */

export type View = "tool" | "history";

export function parseRoute(hash: string): View {
  const normalized = hash.replace(/^#/, "").replace(/\/$/, "");
  return normalized === "/history" ? "history" : "tool";
}

export function hashForView(view: View): string {
  return view === "history" ? "#/history" : "#/";
}
