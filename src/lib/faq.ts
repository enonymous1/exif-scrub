/**
 * Frequently asked questions shown under the tool. Plain text only,
 * so the visible answers and the FAQPage structured data in
 * index.html can be guard-tested for exact agreement. Every
 * claim-like answer is tied to shipped behavior in tests/faq.test.ts.
 */
export interface FaqEntry {
  question: string;
  answer: string;
}

export const FAQ: FaqEntry[] = [
  {
    question: "Is my photo uploaded anywhere?",
    answer:
      "No. Reading, editing, and exporting all happen in your browser, and the page is served with a Content Security Policy that includes connect-src 'none', so the browser itself blocks the page from opening any network connection. There are no analytics, external fonts, or third-party scripts. You can confirm it in your browser's network inspector: loading a photo makes no requests.",
  },
  {
    question: "Does removing metadata reduce photo quality?",
    answer:
      "No, because nothing is re-encoded. For JPEG, metadata segments are removed or rebuilt and the compressed pixel data is copied byte for byte. For PNG and WebP, metadata chunks are removed and the image data is untouched. After every export the tool re-parses the result and checks that removed fields are gone, kept fields are present, and the pixel data is identical to the original.",
  },
  {
    question: "Which photo formats can exif-scrub clean?",
    answer:
      "JPEG gets the full treatment: view every field, choose what to keep, edit selected fields, and export. PNG and WebP can be viewed and exported with all metadata chunks stripped. HEIC, AVIF, TIFF, and GIF can be viewed but not exported: the tool has no lossless way to rewrite those containers in the browser, so it labels them read-only instead of quietly re-encoding your photo.",
  },
  {
    question: "What does the Share-safe preset keep and remove?",
    answer:
      "Share-safe is the default. It removes high-risk fields (GPS location, serial numbers, owner and artist names, the embedded thumbnail, MakerNote, and unique image IDs) and medium-risk fields (timestamps, camera make and model, software, descriptions, and tags the tool cannot name). It keeps low-risk camera settings such as exposure, focal length, ISO, dimensions, color space, and orientation. Strip everything removes all of it, Edit only keeps all of it, and Custom lets you decide field by field.",
  },
  {
    question: "Can I edit metadata instead of only removing it?",
    answer:
      "Yes, for JPEG. Any field can be deleted, and a checked set of fields can be edited or added when missing: artist, copyright, image description, camera make and model, software, the three date/time fields, and GPS latitude and longitude. Values are validated before export. PNG and WebP are strip-only, and HEIC, AVIF, TIFF, and GIF are read-only.",
  },
  {
    question: "I removed GPS, so why could my location still be in the file?",
    answer:
      "Because GPS is often written twice: once in the EXIF GPS block and again inside the XMP packet, and IPTC blocks can carry location names too. Cleaning only the EXIF copy leaves the others behind. exif-scrub lists the XMP and IPTC blocks as fields of their own, and Share-safe removes them along with the GPS block. The tool also never shows your coordinates on a map, since map tiles would send the location to a tile server; it shows the coordinates as text with a copy button instead.",
  },
  {
    question: "What are the embedded thumbnail and MakerNote, and why do they matter?",
    answer:
      "Many JPEGs carry a small preview image inside the EXIF block, made before any crop, so cropping a photo for safety can leave the cropped-out part viewable at thumbnail size. MakerNote is a manufacturer data block that can hold a second copy of things like the camera serial number. Share-safe removes both. If you keep a MakerNote while other EXIF changes, its internal offsets may no longer line up; Edit only with no changes preserves the whole EXIF block byte for byte.",
  },
  {
    question: "What happens to metadata tags the tool cannot name?",
    answer:
      "They are listed as medium-risk fields rather than hidden. Share-safe removes them. If you choose to keep one, the project's own EXIF writer preserves it byte for byte, so keeping an unknown tag never silently corrupts or drops it.",
  },
  {
    question: "How do I know the cleaned copy is actually clean?",
    answer:
      "Every export is verified before you rely on it. The tool re-parses the exported bytes and reports that the fields you removed are gone, the fields you kept are present, and the pixel data is byte-identical to the original. You can also download a JSON report of what was kept and removed. Your original file is never overwritten.",
  },
  {
    question: "Does exif-scrub work offline?",
    answer:
      "Mostly, with one honest caveat. Once the page has loaded and you have read at least one photo, everything runs locally and needs no connection. The metadata reader is loaded from the same site the first time you open a photo, so going offline before that first read can make the read fail. Reloading the page also needs a connection, since there is no offline cache.",
  },
];
