import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeLineEndings, readText } from "./helpers";

describe("line ending normalization (Windows CRLF checkout guard)", () => {
  it("normalizes CRLF and CR so literal newline assertions hold", () => {
    const crlf =
      '"share-safe",\r\n      "strip-all",\r\n      "edit-only",\r\n';
    expect(normalizeLineEndings(crlf)).toContain(
      '"share-safe",\n      "strip-all",\n      "edit-only",',
    );
    expect(normalizeLineEndings("a\rb\r\nc\n")).toBe("a\nb\nc\n");
    expect(normalizeLineEndings("already\nlf\n")).toBe("already\nlf\n");
  });

  it("no test reads source text raw; readText is the only path", () => {
    const testFiles = readdirSync(__dirname).filter(
      (name) => name.endsWith(".test.ts") && name !== "helpers.test.ts",
    );
    expect(testFiles.length).toBeGreaterThan(0);
    for (const name of testFiles) {
      const text = readText(join(__dirname, name));
      expect(
        text,
        `${name} must read text via readText from ./helpers, ` +
          "not a raw utf8 readFileSync (CRLF checkout breaks it)",
      ).not.toMatch(/readFileSync\([\s\S]{0,200}?"utf8"/);
    }
  });

  it(".gitattributes pins LF for text sources as belt and braces", () => {
    const attributes = readText(join(__dirname, "..", ".gitattributes"));
    expect(attributes).toContain("eol=lf");
  });
});
