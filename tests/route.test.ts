import { describe, expect, it } from "vitest";
import { hashForView, parseRoute } from "../src/lib/route";

describe("hash routing", () => {
  it("routes #/history to history and everything else to the tool", () => {
    expect(parseRoute("#/history")).toBe("history");
    expect(parseRoute("#/")).toBe("tool");
    expect(parseRoute("")).toBe("tool");
    expect(parseRoute("#")).toBe("tool");
  });

  it("keeps in-page source anchors in the history view", () => {
    // Regression: clicking a [1] source reference used to bounce the
    // reader from history into the tool view.
    expect(parseRoute("#source-cipa-exif")).toBe("history");
    expect(parseRoute("#source-1")).toBe("history");
  });

  it("hashForView round-trips", () => {
    expect(parseRoute(hashForView("history"))).toBe("history");
    expect(parseRoute(hashForView("tool"))).toBe("tool");
  });
});
