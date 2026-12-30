import { readFileSync } from "node:fs";

/* Source-text guard tests must not depend on checkout line endings:
   a Windows clone with core.autocrlf checks text files out as CRLF,
   which broke a literal "\n" assertion on 2026-12-29 while Ubuntu CI
   stayed green. Every test that reads a text file goes through
   readText so assertions always see LF. Binary fixture reads stay
   raw readFileSync without an encoding. */
export const normalizeLineEndings = (text: string): string =>
  text.replace(/\r\n?/g, "\n");

export const readText = (path: string): string =>
  normalizeLineEndings(readFileSync(path, "utf8"));
