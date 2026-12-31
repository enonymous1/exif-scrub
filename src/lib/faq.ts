/**
 * Frequently asked questions shown under the tool. Plain text only,
 * so the visible answers and the FAQPage structured data in
 * index.html can be guard-tested for exact agreement. Every
 * claim-like answer is tied to shipped behavior in tests/faq.test.ts.
 * Hybrid disclosure at sixteen questions: The basics and Privacy
 * and proof render open so trust answers stay click-free, Formats
 * and editing and Presets and quality start collapsed as native
 * details. No search.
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

export const FAQ_DEFAULT_OPEN: FaqGroup[] = [
  "The basics",
  "Privacy and proof",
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
      "EXIF (Exchangeable Image File Format) is data a camera or phone writes in the photo file: where and when it was taken, camera and lens, exposure settings, serial numbers, captions, copyright, and an embedded preview. XMP and IPTC can repeat some facts, including a second copy of the GPS location.",
  },
  {
    group: "The basics",
    question: "How do I see the metadata in my photo?",
    answer:
      "Windows: right-click, Properties, Details tab. Mac: Preview, Tools, Show Inspector, More info. iPhone: Photos, swipe up or tap the info button. Android: Google Photos, More, then About (Samsung Gallery: More options, then Details). Built-in viewers show a selection, so a missing field can still be in the file. exif-scrub lists every field by risk, nothing uploaded.",
  },
  {
    group: "Privacy and proof",
    question: "Is my photo uploaded anywhere?",
    answer:
      "No. Reading, editing, and exporting happen in your browser under a Content Security Policy with connect-src 'none', so the browser blocks any network connection. No analytics, external fonts, or third-party scripts; the network inspector confirms loading a photo makes no requests.",
  },
  {
    group: "Privacy and proof",
    question: "Does exif-scrub store anything on my device?",
    answer:
      "Only two local-storage preferences: theme mode and the auto-clear choice, stored as 1 or 0. Never photo data or filenames; if storage is blocked it stays off for the session. It is off by default; on, a successful single download or batch ZIP clears the loaded photo or queue. The JSON report, a batch row, and failed or cancelled exports clear nothing.",
  },
  {
    group: "Privacy and proof",
    question: "I removed GPS, so why could my location still be in the file?",
    answer:
      "GPS is often written twice, in EXIF and XMP, and IPTC can carry location names. Cleaning only EXIF leaves the others. exif-scrub lists XMP and IPTC as their own fields, and Share-safe removes them with the GPS block. It never shows your coordinates on a map, since map tiles would leak it to a tile server; coordinates appear as text with a copy button.",
  },
  {
    group: "Privacy and proof",
    question: "What are the embedded thumbnail and MakerNote, and why do they matter?",
    answer:
      "Many JPEGs carry a small pre-crop EXIF preview, so cropped-out parts stay viewable at thumbnail size. MakerNote is a manufacturer block that can hold a second serial copy. Share-safe removes both. Keeping a MakerNote while other EXIF changes can break its internal offsets; Edit only with no changes preserves the whole block byte for byte.",
  },
  {
    group: "Privacy and proof",
    question: "How do I know the cleaned copy is actually clean?",
    answer:
      "Every export is verified first: the tool re-parses it and reports removed fields gone, kept fields present, pixel data byte-identical. A JSON kept/removed report can download too. Your original is never overwritten.",
  },
  {
    group: "Privacy and proof",
    question: "Does exif-scrub work offline?",
    answer:
      "Mostly. Once loaded and one photo read, all runs locally. The metadata reader loads from the same site the first time you open a photo, so going offline before that first read can make it fail. Reloading needs a connection too, since there is no offline cache.",
  },
  {
    group: "Formats and editing",
    question: "Which file formats can exif-scrub clean?",
    answer:
      "JPEG, PNG, WebP, and classic single-page TIFF get full treatment: view, choose, edit, export. GIF, HEIC/HEIF, AVIF, and MP4/MOV video are strip-only: all metadata is removed, with no per-field choice. Structures it cannot prove safe (BigTIFF, multi-page TIFF, HEIC sequences, fragmented/encrypted video) stay read-only, reason shown. MP4/MOV over 512 MB is inspect-only, and PDF is not supported. The matrix above is the per-format truth table.",
  },
  {
    group: "Formats and editing",
    question: "What can remain in the file after cleaning?",
    answer:
      "Some data is kept and disclosed, never counted removed. HEIC and AVIF auxiliary images (depth, gain map, alpha) and the color profile stay, since removing them can break rendering. MP4/MOV timed sample data (timed GPS, subtitles, chapters, timecode) stays, so a GPS track survives stripping. TIFF files outside the whitelist are refused, not partly cleaned. HEIC strip is proven against libheif and a public sample; real iPhone/Safari/Windows opening is unverified, so keep the original until the copy opens there.",
  },
  {
    group: "Formats and editing",
    question: "Can I edit metadata instead of only removing it?",
    answer:
      "Yes, for JPEG, PNG, WebP, and classic TIFF. Any field can be deleted; a checked set can be edited/added: artist, copyright, description, camera make and model, software, the three date/time fields, and GPS latitude and longitude. PNG text chunks (Author, Copyright, Description, Software, Creation Time) can also be edited. Values are validated first. GIF, HEIC, AVIF, and MP4/MOV are strip-only; BigTIFF and multi-page TIFF are read-only.",
  },
  {
    group: "Formats and editing",
    question: "What happens to metadata tags the tool cannot name?",
    answer:
      "They list medium-risk; Share-safe removes them. Kept unknown EXIF tags preserve byte for byte via the project's own writer, so keeping one never corrupts or drops it. Unknown PNG and WebP chunks copy byte-for-byte when kept. A TIFF tag outside the whitelist makes that file read-only. Unknown MP4/MOV boxes zero in place.",
  },
  {
    group: "Formats and editing",
    question: "Can I clean several photos at once?",
    answer:
      "Yes. Two or more files open a batch queue: one preset for all, each row predicts removals, and Download ZIP cleans and verifies every file before zipping. The optional report inside lists field labels only, no values, so it cannot re-leak removals. One photo opens the full editor, and any row can open there. In a mixed batch the preset governs full formats while strip-only rows strip everything. Past 100 files or 200 MB total the tool warns, since all is held in this tab's memory.",
  },
  {
    group: "Formats and editing",
    question: "Why was a file left out of my batch ZIP?",
    answer:
      "Including it would be dishonest. BigTIFF/multi-page TIFF, HEIC/AVIF sequences, fragmented/encrypted/over-512 MB MP4/MOV, and malformed files are read-only; unreadable files cannot be cleaned; failed verification is not proven clean. Those rows are excluded with the reason shown, not slipped into a cleaned ZIP as uncleaned originals. Metadata-free files enter as verified copies.",
  },
  {
    group: "Presets and quality",
    question: "What does the Share-safe preset keep and remove?",
    answer:
      "Share-safe defaults for full formats (JPEG, PNG, WebP, classic TIFF). It removes high-risk fields (GPS, serial numbers, owner and artist names, thumbnail, MakerNote, unique IDs) and medium-risk fields (timestamps, make and model, software, descriptions, unnamed tags). It keeps low-risk settings: exposure, focal length, ISO, dimensions, color space, orientation. Strip everything removes all, Edit only keeps all, and Custom is field by field. Strip-only formats (GIF, HEIC/HEIF, AVIF, MP4/MOV) have no preset and strip everything, apart from disclosed residuals.",
  },
  {
    group: "Presets and quality",
    question: "Does removing metadata reduce photo quality?",
    answer:
      "No re-encoding. Metadata is removed, rebuilt, or zeroed in place; image/media data copies byte for byte. TIFF layout and size can change; pixels do not. After every export the tool re-parses the result and checks removed fields gone, kept fields present, and data identical to the original.",
  },
];
