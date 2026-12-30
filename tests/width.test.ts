import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/* Standing preference (caught three times by hand): body, intro, and
   section text runs the full container width. No ch-based max-width
   caps on text containers, ever. Px caps are component constraints
   only and must be allowlisted here with a reason. */
const css = readFileSync(join(__dirname, "..", "src/styles.css"), "utf8")
  .split("\n")
  .filter((line) => !line.includes("@media"))
  .join("\n");

const ALLOWED_PX_CAPS: Record<string, string> = {
  "1180px": "page container (.view-stack)",
  "420px": "edit input (.edit-label input)",
  "480px": "edit/add field row (.edit-label)",
};

describe("text width parity guard", () => {
  it("no ch-based max-width caps in styles.css", () => {
    const caps = [...css.matchAll(/max-width:\s*([0-9]+ch)/g)].map((m) => m[1] as string);
    expect(caps).toEqual([]);
  });

  it("px max-width caps are only the allowlisted components", () => {
    const caps = [...css.matchAll(/max-width:\s*([0-9]+px)/g)].map((m) => m[1] as string);
    for (const cap of caps) {
      expect(
        ALLOWED_PX_CAPS[cap],
        `max-width ${cap} is not allowlisted; text runs full width, ` +
          `components need a justification entry here`,
      ).toBeTruthy();
    }
    expect(new Set(caps)).toEqual(new Set(Object.keys(ALLOWED_PX_CAPS)));
  });
});
