/**
 * Frequently asked questions shown under the tool. Plain text only,
 * so the visible answers and the FAQPage structured data in
 * index.html can be guard-tested for exact agreement. Every
 * claim-like answer is tied to shipped behavior in tests/faq.test.ts.
 * Group labels are presentation only (AdminLTE FAQ audit item 2,
 * adapted): the open list stays open, trust answers first, no
 * accordion and no search at sixteen questions.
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
      "EXIF (Exchangeable Image File Format) is information a camera or phone writes inside the photo file, next to the picture: where and when it was taken, camera and lens, exposure settings, serial numbers, captions, copyright, and a small embedded preview. XMP and IPTC can repeat some facts, including a second copy of the GPS location.",
  },
  {
    group: "The basics",
    question: "How do I see the metadata in my photo?",
    answer:
      "Windows: right-click in File Explorer, Properties, then the Details tab. Mac: Preview, Tools, Show Inspector, then More info. iPhone: Photos, swipe up or tap the info button. Android: Google Photos, More, then About (Samsung Gallery: More options, then Details). Built-in viewers show a selection, so a field missing there can still be in the file. exif-scrub lists every field it finds, grouped by risk, with nothing uploaded.",
  },
  {
    group: "Privacy and proof",
    question: "Is my photo uploaded anywhere?",
    answer:
      "No. Reading, editing, and exporting all happen in your browser, and the page is served with a Content Security Policy that includes connect-src 'none', so the browser itself blocks the page from opening any network connection. No analytics, external fonts, or third-party scripts. Your browser's network inspector confirms it: loading a photo makes no requests.",
  },
  {
    group: "Privacy and proof",
    question: "Does exif-scrub store anything on my device?",
    answer:
      "Only two preferences, in local storage: your theme mode and the auto-clear choice, stored as 1 or 0. Never photo data or filenames; if storage is blocked, auto-clear stays off for the session. Auto-clear after download is off by default. Turn it on and a successful single download or batch ZIP clears the loaded photo or queue. The JSON report, a single batch row, and failed or cancelled exports clear nothing.",
  },
  {
    group: "Privacy and proof",
    question: "I removed GPS, so why could my location still be in the file?",
    answer:
      "GPS is often written twice: in the EXIF GPS block and again in the XMP packet, and IPTC can carry location names too. Cleaning only the EXIF copy leaves the others. exif-scrub lists XMP and IPTC as their own fields, and Share-safe removes them with the GPS block. Coordinates are never shown on a map, since map tiles would send the location to a tile server; they appear as text with a copy button.",
  },
  {
    group: "Privacy and proof",
    question: "What are the embedded thumbnail and MakerNote, and why do they matter?",
    answer:
      "Many JPEGs carry a small preview inside EXIF, made before any crop, so the cropped-out part can stay viewable at thumbnail size. MakerNote is a manufacturer block that can hold a second copy of the serial number. Share-safe removes both. Keeping a MakerNote while other EXIF changes can break its internal offsets; Edit only with no changes preserves the whole EXIF block byte for byte.",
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
    question: "Which file formats can exif-scrub clean?",
    answer:
      "JPEG, PNG, WebP, and classic single-page TIFF get the full treatment: view, choose, edit selected fields, and export. GIF, HEIC/HEIF, AVIF, and MP4/MOV video are strip-only: all metadata is removed, with no per-field choice. Structures it cannot prove safe (BigTIFF, multi-page TIFF, HEIC sequences, fragmented or encrypted video) stay read-only for that file, reason shown. MP4/MOV over 512 MB is inspect-only, and PDF is not supported. The matrix above is the per-format truth table.",
  },
  {
    group: "Formats and editing",
    question: "What can remain in the file after cleaning?",
    answer:
      "Some data is kept on purpose, disclosed, and never counted as removed. HEIC and AVIF auxiliary images (depth, gain map, alpha) and the color profile stay, since removing them can break rendering. MP4/MOV timed sample data (timed GPS, subtitles, chapters, timecode) stays, so a GPS track survives stripping. TIFF files outside the structural whitelist are refused, not partly cleaned. HEIC strip is proven against libheif and a public sample, but opening the result on a real iPhone, in Safari, or in Windows Photos is unverified, so keep your original until the cleaned copy opens on your device.",
  },
  {
    group: "Formats and editing",
    question: "Can I edit metadata instead of only removing it?",
    answer:
      "Yes, for JPEG, PNG, WebP, and classic TIFF. Any field can be deleted, and a checked set can be edited or added when missing: artist, copyright, image description, camera make and model, software, the three date/time fields, and GPS latitude and longitude. PNG text chunks (Author, Copyright, Description, Software, Creation Time) can also be edited. Values are validated before export. GIF, HEIC, AVIF, and MP4/MOV are strip-only; BigTIFF and multi-page TIFF are read-only.",
  },
  {
    group: "Formats and editing",
    question: "What happens to metadata tags the tool cannot name?",
    answer:
      "They are listed as medium-risk fields rather than hidden, and Share-safe removes them. Kept unknown EXIF tags are preserved byte for byte by the project's own writer, so keeping one never silently corrupts or drops it. Unknown PNG and WebP chunks copy byte-for-byte when kept. A TIFF image-directory tag outside the structural whitelist makes that file read-only. Unknown MP4/MOV boxes are zeroed in place.",
  },
  {
    group: "Formats and editing",
    question: "Can I clean several photos at once?",
    answer:
      "Yes. Drop or choose two or more files for a batch queue: one preset applies to every file, each row predicts what will be removed, and Download ZIP cleans and verifies every file before it enters the ZIP. The optional report inside lists field labels only, no values, so it cannot re-leak what was removed. One photo still opens the full editor, and any row can be opened there. In a mixed batch the preset governs full formats while strip-only rows strip everything. Past 100 files or 200 MB total the tool warns, since everything is held in this tab's memory.",
  },
  {
    group: "Formats and editing",
    question: "Why was a file left out of my batch ZIP?",
    answer:
      "Because including it would have been dishonest. A BigTIFF or multi-page TIFF, a HEIC or AVIF sequence, a fragmented, encrypted, or over-512 MB MP4/MOV, or a malformed file is read-only for that file; unreadable files cannot be cleaned; and a file whose verification fails is not proven clean. Those rows are excluded with the reason shown instead of being slipped into a ZIP named cleaned as uncleaned originals. Metadata-free files are included as verified copies.",
  },
  {
    group: "Presets and quality",
    question: "What does the Share-safe preset keep and remove?",
    answer:
      "Share-safe is the default for full formats (JPEG, PNG, WebP, classic TIFF). It removes high-risk fields (GPS, serial numbers, owner and artist names, thumbnail, MakerNote, unique IDs) and medium-risk fields (timestamps, make and model, software, descriptions, unnamed tags). It keeps low-risk settings: exposure, focal length, ISO, dimensions, color space, orientation. Strip everything removes all of it, Edit only keeps all of it, and Custom is field by field. Strip-only formats (GIF, HEIC/HEIF, AVIF, MP4/MOV) have no preset and strip everything, apart from disclosed residuals.",
  },
  {
    group: "Presets and quality",
    question: "Does removing metadata reduce photo quality?",
    answer:
      "No, because nothing is re-encoded. Depending on the format, metadata is removed, rebuilt, or zeroed in place, and the image or media data is copied byte for byte. TIFF layout and size can change; pixels do not. After every export the tool re-parses the result and checks that removed fields are gone, kept fields are present, and the image or media data is identical to the original.",
  },
];
