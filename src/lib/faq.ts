/**
 * Frequently asked questions shown under the tool. Plain text only,
 * so the visible answers and the FAQPage structured data in
 * index.html can be guard-tested for exact agreement. Every
 * claim-like answer is tied to shipped behavior in tests/faq.test.ts.
 * Group labels are presentation only (AdminLTE FAQ audit item 2,
 * adapted): the open list stays open, trust answers first, no
 * accordion and no search at fourteen questions.
 */
export type FaqGroup =
  | "The basics"
  | "Privacy and proof"
  | "Formats and editing"
  | "Presets and quality";

export const FAQ_GROUPS: FaqGroup[] = [
  "The basics",
  "Privacy and proof",
  "Formats and editing",
  "Presets and quality",
];

export interface FaqEntry {
  group: FaqGroup;
  question: string;
  answer: string;
}

export const FAQ: FaqEntry[] = [
  {
    group: "The basics",
    question: "What is EXIF data?",
    answer:
      "EXIF (Exchangeable Image File Format) is information a camera or phone writes inside the photo file itself, next to the picture. It can include where and when the photo was taken, which camera and lens made it, exposure settings, serial numbers, captions and copyright, and a small embedded preview image. Related layers such as XMP and IPTC can repeat some of the same facts, including a second copy of the GPS location. The Background and history page starts with a plain-language tour of each category.",
  },
  {
    group: "The basics",
    question: "How do I see the metadata in my photo?",
    answer:
      "Your device has a summary view: on Windows, right-click the photo in File Explorer and open Properties, then the Details tab; on a Mac, open it in Preview and choose Tools, then Show Inspector, then More info; on iPhone, open it in Photos and swipe up or tap the info button; on Android, open it in Google Photos and tap More, then About (Samsung Gallery: More options, then Details). Built-in viewers show a selection, so a field missing there can still be in the file. Dropping the photo into exif-scrub lists every field it finds, grouped by privacy risk, with nothing uploaded.",
  },
  {
    group: "Privacy and proof",
    question: "Is my photo uploaded anywhere?",
    answer:
      "No. Reading, editing, and exporting all happen in your browser, and the page is served with a Content Security Policy that includes connect-src 'none', so the browser itself blocks the page from opening any network connection. There are no analytics, external fonts, or third-party scripts. You can confirm it in your browser's network inspector: loading a photo makes no requests.",
  },
  {
    group: "Privacy and proof",
    question: "I removed GPS, so why could my location still be in the file?",
    answer:
      "Because GPS is often written twice: once in the EXIF GPS block and again inside the XMP packet, and IPTC blocks can carry location names too. Cleaning only the EXIF copy leaves the others behind. exif-scrub lists the XMP and IPTC blocks as fields of their own, and Share-safe removes them along with the GPS block. The tool also never shows your coordinates on a map, since map tiles would send the location to a tile server; it shows the coordinates as text with a copy button instead.",
  },
  {
    group: "Privacy and proof",
    question: "What are the embedded thumbnail and MakerNote, and why do they matter?",
    answer:
      "Many JPEGs carry a small preview image inside the EXIF block, made before any crop, so cropping a photo for safety can leave the cropped-out part viewable at thumbnail size. MakerNote is a manufacturer data block that can hold a second copy of things like the camera serial number. Share-safe removes both. If you keep a MakerNote while other EXIF changes, its internal offsets may no longer line up; Edit only with no changes preserves the whole EXIF block byte for byte.",
  },
  {
    group: "Privacy and proof",
    question: "How do I know the cleaned copy is actually clean?",
    answer:
      "Every export is verified before you rely on it. The tool re-parses the exported bytes and reports that the fields you removed are gone, the fields you kept are present, and the pixel data is byte-identical to the original. You can also download a JSON report of what was kept and removed. Your original file is never overwritten.",
  },
  {
    group: "Privacy and proof",
    question: "Does exif-scrub work offline?",
    answer:
      "Mostly, with one honest caveat. Once the page has loaded and you have read at least one photo, everything runs locally and needs no connection. The metadata reader is loaded from the same site the first time you open a photo, so going offline before that first read can make the read fail. Reloading the page also needs a connection, since there is no offline cache.",
  },
  {
    group: "Formats and editing",
    question: "Which photo formats can exif-scrub clean?",
    answer:
      "JPEG, PNG, WebP, and classic single-page TIFF get the full treatment: view, choose, edit selected fields, and export. TIFF exports rebuild tag directories around byte-identical strip or tile data; BigTIFF, multi-page, SubIFD, DNG, and unwhitelisted tags stay read-only with the reason. GIF exports strip all metadata extensions, preserving animation. HEIC and AVIF can be viewed and exported with their Exif, XMP, and thumbnail items zeroed in place, so the file size and image data do not move; auxiliary images and the color profile are kept and disclosed, and unproven structures stay read-only for that file. HEIC strip is proven against libheif and a public iPhone-shaped sample, but opening the result on a real iPhone, in Safari, or in Windows Photos is unverified, and real iOS and Android originals are still needed for that check, so keep your original until the cleaned copy opens on your device. MP4/MOV video is strip-only: dates and metadata boxes (QuickTime GPS/make/model, iTunes, XMP) are zeroed in place; size, media bytes, and offsets do not move. Timed sample data is kept and disclosed; fragmented, encrypted, and over-512 MB files are inspect-only.",
  },
  {
    group: "Formats and editing",
    question: "Can I edit metadata instead of only removing it?",
    answer:
      "Yes, for JPEG, PNG, WebP, and classic TIFF. Any field can be deleted, and a checked set of EXIF fields can be edited or added when missing: artist, copyright, image description, camera make and model, software, the three date/time fields, and GPS latitude and longitude. PNG text chunks with the Author, Copyright, Description, Software, and Creation Time keywords can also be edited. Values are validated before export. GIF, HEIC, AVIF, MP4/MOV are strip-only, and BigTIFF and multi-page TIFF are read-only.",
  },
  {
    group: "Formats and editing",
    question: "What happens to metadata tags the tool cannot name?",
    answer:
      "They are listed as medium-risk fields rather than hidden. Share-safe removes them. If you choose to keep one, the project's own EXIF writer preserves it byte for byte, so keeping an unknown tag never silently corrupts or drops it. Unknown PNG ancillary and WebP chunks are listed the same way and copied byte-for-byte when kept. A TIFF image-directory tag outside the structural whitelist makes that file read-only; unknown Exif tags inside TIFF are preserved like JPEG. Unknown MP4/MOV boxes are zeroed in place.",
  },
  {
    group: "Formats and editing",
    question: "Can I clean several photos at once?",
    answer:
      "Yes. Drop or choose two or more photos and exif-scrub opens a batch queue: one preset applies to every file, each row predicts what will be removed, and Download ZIP cleans and verifies every file before it enters the ZIP. The optional report inside the ZIP lists field labels only, with no values, so it cannot re-leak what was removed. One photo still opens the full editor, and any batch row can be opened there for per-field choices.",
  },
  {
    group: "Formats and editing",
    question: "Why was a file left out of my batch ZIP?",
    answer:
      "Because including it would have been dishonest. A BigTIFF or multi-page TIFF, a HEIC or AVIF sequence, a fragmented, encrypted, or over-512 MB MP4/MOV, or a malformed file whose structure cannot be parsed safely is read-only for that file, unreadable files cannot be cleaned, and a file whose verification fails is not proven clean, so those rows are excluded with the reason shown instead of being slipped into a ZIP named cleaned as uncleaned originals. Metadata-free files are included as verified copies.",
  },
  {
    group: "Presets and quality",
    question: "What does the Share-safe preset keep and remove?",
    answer:
      "Share-safe is the default. It removes high-risk fields (GPS location, serial numbers, owner and artist names, the embedded thumbnail, MakerNote, and unique image IDs) and medium-risk fields (timestamps, camera make and model, software, descriptions, and tags the tool cannot name). It keeps low-risk camera settings such as exposure, focal length, ISO, dimensions, color space, and orientation. Strip everything removes all of it, Edit only keeps all of it, and Custom lets you decide field by field.",
  },
  {
    group: "Presets and quality",
    question: "Does removing metadata reduce photo quality?",
    answer:
      "No, because nothing is re-encoded. For JPEG, metadata segments are removed or rebuilt and the compressed pixel data is copied byte for byte. For PNG, metadata chunks are removed or rebuilt per field and the image data is untouched. For WebP, metadata chunks are removed or rebuilt per field and the image data, animation frames included, is untouched. For GIF, metadata extension blocks are removed and the image data, frame delays, and loop count are untouched. For TIFF, tag directories are rebuilt around strip or tile data copied byte for byte; layout and size can change, pixels do not. For HEIC and AVIF, Exif, XMP, and thumbnail item bytes are zeroed in place, so the file size, offset tables, and image data are untouched. For MP4/MOV, dates and metadata boxes are zeroed in place; media bytes and offsets are untouched. After every export the tool re-parses the result and checks that removed fields are gone, kept fields are present, and the pixel data is identical to the original.",
  },
];
