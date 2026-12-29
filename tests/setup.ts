import { DOMParser } from "@xmldom/xmldom";

// ExifReader's XMP group needs a DOM parser; browsers provide one
// natively, Node tests inject the xmldom implementation (dev-only).
if (typeof globalThis.DOMParser === "undefined") {
  globalThis.DOMParser = DOMParser as unknown as typeof globalThis.DOMParser;
}
