# Changelog

## v0.6.18 - 2026-12-31

- FAQ polish: summary hover and open-state background, answer
  indent and entry dividers, Expand all / Collapse all seeded from
  the basics/privacy defaults, group count pills derived from the
  FAQ data. FAQ copy trimmed to hold the bundle budget.
  Screenshots recaptured for the version footer.

## v0.6.17 - 2026-12-31

- FAQ hybrid disclosure: per-question native details, The basics
  and Privacy and proof open by default so trust answers stay
  click-free, Formats and editing and Presets and quality start
  collapsed. Chevrons reuse the field-group pattern, JSON-LD still
  guard-matched exactly, FAQ copy trimmed to hold the bundle
  budget. Screenshots recaptured for the version footer.

## v0.6.16 - 2026-12-31

- README sample count fixed after the HEIC tile: three fictional
  samples (JPEG, PNG, HEIC), screenshot provenance scoped to the
  JPEG and PNG samples, guard test ties the count word to the
  sample variants in code. No app behavior change; screenshots
  recaptured for the version footer.

## v0.6.15 - 2026-12-31

- HEIC fictional sample tile beside JPEG/PNG: own drawn scene
  generated offline (scripts/make-heic-sample.py, ffmpeg/libx265,
  fictional Exif/XMP/IPTC/thumbnail injected), bytes base64 in a
  lazy-loaded chunk decoded in memory, since CSP connect-src
  'none' forbids fetching an asset. Tile subtext derives from
  supportFor (view and strip), sample note names browser-dependent
  HEIC preview. The public arrow.heic trial file is not shipped.
  Also fixes a FAQ guard phrase broken by the v0.6.14 bundle trim.
  Screenshots recaptured.

## v0.6.14 - 2026-12-31

- FAQ update, fourteen to sixteen questions, open list kept: new
  stored-preferences and auto-clear question, new residuals question
  (HEIC/AVIF auxiliaries and ICC, MP4/MOV timed data, TIFF refusals,
  HEIC real-device tolerance), format question renamed to file
  formats and shortened with the PDF exclusion, Share-safe scoped to
  full formats, batch warning thresholds named, quality answer
  shortened. JSON-LD guard-matched exactly; net FAQ copy shorter, so
  the bundle shrinks. Screenshots recaptured for the version footer.

## v0.6.13 - 2026-12-31

- README gallery collapse: the Tool desktop and mobile dark/light
  pairs stay visible, and the remaining 36 screenshots sit in one
  expandable details section. All 40 shots, their order, pairing,
  proportional sizes, alt text, and full-size opening are preserved,
  with a guard test for the single details block and blank-line
  Markdown rule. No app behavior change; screenshots recaptured for the version footer.

## v0.6.12 - 2026-12-31

- MP4/MOV video inspect plus strip-only, the first non-photo
  format: it has no Formats card or timeline marker (the seven
  photo formats stay the catalog), while pills, matrix, FAQ,
  structured data, and batch cover it. The lazy-loaded video
  module lists header dates (mvhd/tkhd/mdhd), handler names,
  udta/meta QuickTime keys (GPS, make, model, creation date),
  iTunes atoms, loci, XMP uuid boxes, and unknown top-level
  and movie-level boxes, then neutralizes in place: dates and
  handler names zeroed, metadata boxes converted to free boxes
  of identical size. File size, mdat media bytes, and
  stco/co64 chunk offsets never move; verification re-parses
  and proves mdat and chunk tables byte-identical with every
  differing byte confined to a neutralized range. Timed GPS,
  subtitle, chapter, and timecode sample data is kept and
  disclosed, never counted as removed. Fragmented
  (moof/mvex/mfra/styp/sidx), encrypted (pssh/sinf, enc*
  sample entries), externally referenced, compressed or
  reference movies, hint tracks, unknown track-structure
  boxes, sample extents outside mdat, and files over 512 MB
  (whole file held in tab memory plus a cleaned copy) are
  inspect-only per file with the reason, in the tool and in
  batch. Synthetic fictional fixtures only: ffmpeg/libx264
  MP4 (title, artist, loci location) and MOV (QuickTime
  make/model/location keys) bases plus box-surgery XMP uuid,
  sefd, and prft; ffprobe showed every tag gone after strip
  with decoded frame hashes identical, and real ffmpeg
  fragmented, faststart, and subtitle-track shapes downgraded
  or stripped as designed. Screenshot set stays 40 with an
  MP4 download check (video is inspected, not played; no
  playback claim). PDF remains excluded entirely.

## v0.6.11 - 2026-12-31

- Classic single-page TIFF moves from read-only to full, and
  BigTIFF is detected and labeled read-only with the reason (its
  fields are listed; it is never rebuilt here). The lazy-loaded
  TIFF module rebuilds the tag directories under a strict
  structural-tag whitelist: structural tags are always kept and
  never listed, descriptive/GPS/Exif tags are per-field rows with
  the same ids and editable whitelist as JPEG (including adding
  missing fields and creating Exif/GPS directories), XMP, IPTC,
  Photoshop, Print Image Matching, and ICC tags are whole-tag
  parents with reader children, and the JPEG thumbnail pair is
  the Thumbnail field. Strip and tile image extents and kept tag
  values copy byte for byte in the file's own byte order, offsets
  are remapped, unreferenced bytes are dropped, and Edit only
  with no edits returns the original bytes. Multi-page, SubIFD,
  DNG, old-style JPEG, free-space pointers, JPEG table offset
  arrays, unknown image-directory tags, geometry that does not
  add up, and overlapping extents downgrade to read-only per
  file with the reason, in the tool and in batch. Verification
  re-parses and proves removed gone, kept present, and image
  extents byte-identical, with diff, batch, and verification
  counts from the one shared predicate. Synthetic fictional
  fixtures only: classic strips with the full metadata spread,
  big-endian tiles, JPEG-compressed strips, BigTIFF, and
  multi-page; Pillow/libtiff reopened Share-safe, Strip
  everything, and edited exports of raw, LZW, deflate, PackBits,
  JPEG, gray, and palette variants pixel-identical. Pills regroup
  to JPEG, PNG, WebP, TIFF view, edit, export, and matrix, FAQ,
  structured data, batch, and the Formats footer follow
  `supportFor`. Screenshot set stays 40 with a TIFF download
  check (no Chrome decode claim; Chrome cannot decode TIFF).

## v0.6.10 - 2026-12-31

- HEIC/HEIF moves from read-only to strip-only. The gate was a
  public-sample trial, not Justin originals: a pillow-heif test
  file with an iPhone-shaped structure (grid plus 48 hvc1 tiles,
  thumbnail, Exif TIFF offset 6, dinf, irot, ICC profile), an
  Exif/XMP/IPTC file, a libheif example with thumbnails, an
  Android (Xiaomi) file, and synthetic grid/uncompressed shapes
  all neutralized in place with size, iloc offsets, and image
  extent hashes unchanged, libheif decoding pixel-identical
  output, and ExifReader re-parse showing the metadata gone.
  The lazy ISOBMFF module now serves both AVIF and HEIC: export
  zeroes Exif, mime, uri, iptc, and thumbnail item extents,
  honoring the Exif TIFF offset. Auxiliary depth/gain-map/alpha
  images and an ICC profile are kept and disclosed, never
  counted as removed. Sequences, fragmented files, unknown
  items/boxes/properties (Samsung sefd, spatial-photo grpl and
  uuid camera properties), protected or externally referenced
  items, and overlapping or out-of-mdat extents downgrade to
  read-only per file with the reason. Copy in the tool, FAQ,
  Formats cards, and README discloses that real-device Apple
  and Windows tolerance of zeroed items is unverified and
  Justin iOS/Android originals are still needed; keep the
  original until the cleaned copy opens on the device. Pills
  regroup to HEIC/HEIF, AVIF, GIF view and strip, and matrix,
  FAQ, structured data, batch, and the Formats footer follow
  `supportFor`. Synthetic fictional HEIC fixture (ffmpeg/libx265
  base plus box-surgery dinf, Exif offset 6, XMP, iptc, and
  thumbnail items); downloaded trial samples stay in scratch,
  never committed. Screenshot set stays 40 with a HEIC download
  check (no Chrome decode claim; Chrome cannot decode HEIC).

## v0.6.9 - 2026-12-31

- Optional auto-clear after download: an off-by-default toggle in
  the single and batch export cards, remembered in local storage
  as that preference only (no photo data or filenames). A
  successful cleaned download clears the photo, edits, and
  verification; a successful batch ZIP clears the queue. JSON
  report and individual batch-row downloads do not clear, and
  cancelled or failed exports leave everything loaded. The
  aria-live status keeps the export summary plus the cleared
  note, and focus hands off to Choose photos.

## v0.6.8 - 2026-12-31

- AVIF moves from read-only to strip-only (format coverage plan
  phase 3, AVIF half; HEIC stays read-only until real iPhone
  files pass, guard-tested so the shared parser cannot enable
  it). A lazy-loaded ISOBMFF module inventories items, references,
  and properties with bounds checks; export zeroes Exif, mime,
  uri, and thumbnail item extents in place, honoring the Exif
  TIFF offset, so file size, iloc offsets, and image item bytes
  are unchanged and verification proves all three plus re-parse.
  Auxiliary depth/gain-map/alpha images and an ICC profile are
  kept and disclosed as residuals, never counted as removed.
  Sequences, fragmented files, unknown items/boxes/properties,
  protected or externally referenced items, and overlapping or
  out-of-mdat extents downgrade to read-only per file with the
  reason. Field listing shows item parents with reader EXIF/XMP
  children; pills regroup to AVIF, GIF view and strip, and
  matrix, FAQ, structured data, batch, and the Formats footer
  follow `supportFor`. Synthetic fictional AVIF fixture (ffmpeg
  base plus box-surgery Exif with nonzero TIFF offset, XMP, and
  thumbnail items); screenshot set stays 40 with an AVIF
  download and Chrome decode check.

## v0.6.7 - 2026-12-31

- WebP moves from strip-only to full (format coverage plan
  phase 2, WebP half; GIF stays strip-only). Field listing comes
  from the chunk parse: EXIF tags from the bare-TIFF EXIF chunk
  exactly like JPEG and PNG (same ids, editable whitelist, GPS
  folding, unknown tags byte-for-byte), XMP and ICCP parents with
  display children, and unknown chunks as medium-risk fields.
  Share-safe now keeps low-risk WebP fields and the ICCP profile
  instead of stripping them; Edit only keeps unknown chunks
  byte-for-byte and with no edits reproduces the file exactly.
  VP8X flags track the chunks emitted in both directions (ICC,
  alpha, EXIF, XMP, animation), RIFF size and odd-size padding
  are exact, and adding a field to a simple VP8/VP8L file
  synthesizes a VP8X header from the bitstream dimensions, with
  a stated refusal when those dimensions cannot be read.
  Animated WebP keeps ANIM/ANMF verbatim with frame count and
  loop count as File facts; ALPH copies untouched. Export
  verification re-parses and compares VP8/VP8L/ALPH/ANIM/ANMF
  bytes, with duplicate-aware counts so the diff line and
  verification panel agree. Duplicate EXIF/XMP/ICCP chunks warn
  and export keeps the first; lying VP8X flags warn and are
  fixed; a malformed WebP downgrades to read-only for that file
  with the reason. Dropzone pills regroup to JPEG, PNG, WebP
  view, edit, export; matrix, FAQ, structured data, batch, and
  the Formats footer follow `supportFor`. Fixtures extended
  synthetic only: extended sample with XMP, ICCP, and an
  odd-length unknown chunk, a simple VP8L sample, and an
  animated sample with EXIF and XMP. Screenshot set stays 40,
  refreshed, with WebP and animated-WebP download and decode
  checks in the capture script.

## v0.6.6 - 2026-12-31

- PNG moves from strip-only to full (format coverage plan phase 2,
  PNG half; WebP and GIF stay strip-only). The EXIF writer gains a
  bare-TIFF serialize option with a caller-set size limit; the
  JPEG path is byte-identical. PNG field listing comes from the
  chunk parse: eXIf tags exactly like JPEG (same ids, editable
  whitelist, GPS folding, unknown tags byte-for-byte), one parent
  field per text chunk keyed by keyword with duplicates listed
  separately, XMP iTXt and iCCP parents with display children,
  tIME, and unknown ancillary chunks as medium-risk fields.
  Share-safe now keeps low-risk PNG fields and the iCCP profile
  instead of stripping them; Edit only keeps unknown chunks
  byte-for-byte and with no edits reproduces the file exactly.
  zTXt and compressed iTXt values inflate for display via
  DecompressionStream with a chunk-present fallback; kept chunks
  are never recompressed, and only tEXt/iTXt Author, Copyright,
  Description, Software, and Creation Time keywords are editable,
  validated like the EXIF whitelist (Latin-1 limit stated for
  tEXt). APNG acTL/fcTL/fdAT stay structural with the frame count
  as a File fact. Export keeps a single eXIf before IDAT, CRCs
  valid, IDAT/fdAT byte-identical, verified by re-parsing with
  duplicate-aware counts so the diff line and verification panel
  agree. Duplicate eXIf/tIME/iCCP chunks warn and export keeps
  the first; a malformed PNG downgrades to read-only for that
  file with the reason. The PNG sample now plants bare-TIFF eXIf
  (it previously carried a JPEG-style prefix) and demonstrates
  the full path. Dropzone pills regroup to JPEG, PNG view, edit,
  export; matrix, FAQ, structured data, batch, and the Formats
  footer follow `supportFor`. Fixtures extended synthetic only:
  duplicate Author, zTXt, iTXt Description and XMP, tIME, iCCP,
  unknown ancillary, eXIf with GPS and exposure, plus an APNG
  variant. Screenshot set stays 40, refreshed.

## v0.6.5 - 2026-12-31

- File format markers join the history timeline (timeline
  formats audit A). Seven one-line hollow markers, derived from
  the Formats card data so they cannot drift, sit in
  chronological position beside the 13 metadata entries:
  TIFF 1986 and GIF 1987 before Exif, JPEG 1992, PNG 1996,
  WebP 2010, HEIC/HEIF 2015, AVIF 2019. Each names its format
  and jumps to The file formats section; no carrier or privacy
  claim is repeated. First era relabeled "1980s and 1990s:
  containers and cameras" (fromYear 1980); intro states the
  markers are the seven formats this tool reads. Same-year
  markers sort after that year's entries. Guards: derived set
  equals the cards, interleaving and era coverage, entry and
  category counts unchanged at 13 and 8/3/2, distinct button
  names, no category color tokens in marker CSS. Screenshot
  set stays 40, timeline shots refreshed.

## v0.6.4 - 2026-12-31

- The file formats section joins Background and history after
  Layers, before What failed, as the tenth contents chip
  (formats-section audit A plus riders). Seven typed catalog
  cards, JPEG wide pointing at Anatomy, six in the shared grid,
  each with compression-class tag, year chip, origin, pixel
  storage, metadata carrier, privacy shape, one dated
  browser-support line (MDN, checked 2026-12-31), and a support
  footer derived from `supportFor`, never hand-written, so a
  future coverage phase flips the copy by changing one
  function. Primary sources added (ITU-T T.81, RFC 9649, GIF89a,
  Library of Congress TIFF, ISO HEIF landing page, AOMedia AVIF,
  MDN image formats); dated-snapshot caveat on the section.
  Riders: format matrix rows now derive from `supportFor` (one
  row per format, no lumped HEIC/AVIF/TIFF row), and pointer
  lines in the matrix note and the read-only loaded state send
  readers to the section. Guards: one entry per supported
  format, footer equals the `supportFor` derivation, carrier
  layers checked against the Layers comparison, closed
  compression tag set, glyph keys unique across catalogs,
  exactly one wide card and it is JPEG, every source cited.
  Screenshot set 36 to 40 with formats pairs.

## v0.6.3 - 2026-12-31

- GIF moves from read-only to strip-only (format coverage plan
  phases 0 and 1). Own GIF block parser with bounds checks drops
  comment, plain-text, XMP, ICC, and unknown application or
  extension blocks; image descriptors, LZW sub-blocks, graphic
  control blocks (frame delays, disposal, transparency), and
  NETSCAPE/ANIMEXTS loop-count blocks are copied byte for byte,
  so animation timing and looping are preserved and verified by
  re-parsing plus an image-bytes comparison that includes the
  timing blocks. Field listing comes from the block parse (comment
  text, XMP presence, unknown application identifiers) with frame
  count, delays, and loop count as File facts. Batch rows for GIF
  are now included cleaned instead of excluded. Per-file
  capability lands with it: a malformed GIF (truncated sub-block
  chain, missing trailer, trailing bytes, no image descriptor)
  downgrades to read-only for that file with the parser reason
  shown in the tool and the batch exclusion, never a corrupt
  export. Dropzone pills regroup to PNG, WebP, GIF view and strip;
  matrix, FAQ, and structured data updated in the same commit,
  guard-tied to `supportFor`. Synthetic animated fixture (three
  frames, distinct delays, infinite loop, planted comment, XMP,
  and unknown application extension) generated by the fixture
  script. GIF edit stays skipped as near-zero value.

## v0.6.2 - 2026-12-30

- Dropzone restaged as one self-contained card (dropzone audit
  items 1 to 4): hand-drawn slate upload icon tile, Choose photos
  above the paste hint, grouped support pills derived from
  `supportFor` and guard-tied to it (JPEG view, edit, export; PNG
  and WebP view and strip; HEIC/HEIF, AVIF, TIFF, and GIF view
  only, never seven identical pills implying equal support), an
  in-box privacy line keeping the CSP `connect-src 'none'` proof
  in short form with an accent check, and a divider into sample
  thumbnail buttons. The outside sample row and the mobile trust
  row retire; empty-state height measured shorter before and
  after on Desktop Chrome (415.0 to 377.3px) and Pixel 7 (654.7
  to 626.3px). Settled behavior kept: drag anywhere, selectable
  text, picker via the button only, Clear photo or Clear all
  beside the samples when loaded.
- Second fictional sample for the PNG strip path: the same drawn
  scene at dusk, planted with tEXt author, software, and creation
  time, an AI prompt in the `parameters` keyword (now classified
  as a medium-risk description field), and an eXIf chunk with
  artist and Null Island GPS. Chunk injection is own code with a
  shared CRC-32; guard tests read, strip, and verify it. Sample
  thumbnails render from the same canvas scene each sample draws,
  so the preview is the actual sample, with no shipped asset and
  no network request.

## v0.6.1 - 2026-12-30

- The basics section at the top of Background and history
  (what-is-exif audit item 1), with a ninth contents chip in the
  sticky bar: plain definition with the EXIF expansion, a
  category table in everyday words whose rows are the tool's
  real display groups with typical risk guard-tied to the
  classifier (owner and artist, descriptions, XMP and IPTC
  duplication, MakerNote, and thumbnail included, not flattened
  to a thinner list), why it matters in both directions linking
  down to Privacy concerns and Good uses, and how to view
  metadata on Windows (Properties, Details tab), macOS
  (Preview Inspector, More info, the fuller route over Finder
  Get Info), iPhone (Photos swipe up or info button), and
  Android (Google Photos More, About; Samsung Gallery More
  options, Details), checked against vendor documentation
  2026-12-30 with a dated snapshot and varies-by-version caveat.
  Built-in viewers are labeled summaries: a field missing there
  can still be in the file.
- FAQ gains two beginner questions under a new The basics
  group (What is EXIF data? How do I see the metadata in my
  photo?), fourteen total, trust answer still leading Privacy
  and proof. FAQPage structured data updated to match exactly,
  guard-tested. No Article or HowTo schema added for the
  hash-routed section. Screenshot set 32 to 36 with basics
  pairs, README gallery paired.

## v0.6.0 - 2026-12-30

- Batch queue with ZIP download (competitor audit item 1,
  design B). Entry is by count: one photo opens the editor as
  before, two or more open a batch panel in the tool view with
  the same preset row and export card. Dropping more appends;
  dropping onto a single loaded photo converts it to row one
  and discards Custom choices and edits with a notice. Each
  row predicts removed/kept counts under the current preset
  (guard-tested against real exports per fixture and preset),
  shows risk counts and status as text, and offers Remove,
  Open in editor (queue retained, Back to batch banner, edits
  do not write back), and individual Download.
- Honest batch semantics: read-only (HEIC/AVIF/TIFF/GIF) and
  unreadable files are excluded from the ZIP with a stated
  reason, never included as uncleaned originals; no-metadata
  files are included as verified copies; every file is
  cleaned without re-encoding and verified by re-parsing
  before it enters the ZIP, and a verification failure
  excludes and marks the row. Orientation-loss warning
  aggregates across the queue. The optional report inside
  the ZIP lists field labels only, no values, so it cannot
  re-leak GPS. Naming dedupes case-insensitively in queue
  order; warn past 100 files or 200 MB; sequential progress
  with Cancel (queue intact, no partial ZIP) and aria-live
  start/completion.
- Own store-only ZIP writer with CRC-32, UTF-8 filename flag,
  DOS dates clamped 1980-2107, no dependency, no ZIP64 with
  honest stop messages at the format bounds. Verified by
  independent readers (Python zipfile and unzip) on Unicode
  names, empty entries, and collision-deduped names before
  the UI landed. Windows Explorer extraction unverified.
- FAQ gains two batch questions (multiple files/ZIP, why a
  file was excluded; twelve total) and, per the AdminLTE FAQ
  audit item 2 bundled as designed, three group labels
  (Privacy and proof, Formats and editing, Presets and
  quality) with trust answers first and a Still stuck closing
  line to history and GitHub issues with a never-attach-the-
  photo note. No accordion, no search. Structured data
  updated to match exactly, guard-tested. Screenshot set 28
  to 32 with batch pairs, README gallery paired.

## v0.5.13 - 2026-12-30

- FAQ plus structured data plus keyword title/meta (competitor
  audit item 2). The tool view's "How it works, and its limits"
  card becomes a ten-question FAQ under the format matrix:
  upload (no, CSP connect-src 'none' proof), quality (no
  re-encode, pixel data byte-identical and verified), format
  matrix (JPEG full, PNG/WebP strip, HEIC/AVIF/TIFF/GIF
  read-only, GIF now named in the matrix too), Share-safe
  keep/remove, edit versus strip, GPS duplication in XMP/IPTC
  and the no-map stance, thumbnail and MakerNote hidden
  copies, unknown tags preserved byte-for-byte when kept,
  export verification, and the offline first-read caveat.
  Answers are plain-text data in src/lib/faq.ts, guard-tied
  to format support, presets, editable fields, and the CSP.
- index.html gains JSON-LD structured data (WebApplication,
  FAQPage, HowTo) with the FAQPage answers guard-tested to
  match the visible Q&A exactly, and a keyword-forward title
  and meta description ("EXIF Metadata Remover and Editor,
  No Upload", 56 and 150 characters) with matching OG and
  Twitter cards. Canonical unchanged. The schema.org
  @context string is allowlisted in check:site as inert,
  never fetched; the JSON-LD block is the only inline script
  and is a data block, not executable code.

## v0.5.12 - 2026-12-30

- History contents chips become a sticky bar at the top of the
  scroll region, so section jumping stays available on a page
  that has roughly tripled since the chips landed. One copy
  only: the hamburger duplicate was rejected (wrong affordance
  for in-page jumps, duplicated tab stops, theme picker shift
  between views). The nav moves out of the intro header to the
  article level, since a sticky element cannot travel outside
  its parent. Desktop bar is 61px; mobile is a single
  horizontally scrolling chip row (66.6px with its themed
  scrollbar) instead of three wrapped rows, active chip kept
  in view. Active section highlights via IntersectionObserver
  against the scroller with aria-current. Section headings
  and focusable items get 76px scroll margin so jumps and
  keyboard focus land below the bar. Measured: all eight
  jumps land headings 25 to 31px below the bar on Desktop
  Chrome and Pixel 7, dark and light, zero page overflow,
  hash stays #/history, scroll restore exact.

## v0.5.11 - 2026-12-30

- Privacy concerns gets the same card treatment as What
  failed and Good uses: nine cards in the shared catalog
  shell, risk tier as the neutral outline tag (High risk x5,
  Medium risk x2, Medium to high risk for XMP, whose mirrored
  GPS and document IDs classify high while edit history and
  paths classify medium), mitigation line anchored at the
  card bottom with the tier prefix dropped. No risk color:
  the tier word is in the tag, and five red tags would make
  an alarm wall. The children and school locations entry
  spans both columns as a closing capstone with a sober
  shield glyph and an "Every risk above" tag, not an
  invented fourth tier. Tags are guard-tested against the
  real classifier.
- Screenshot set grows to 28 with privacy desktop/mobile
  pairs, dark and light, README rows paired like with like.

## v0.5.10 - 2026-12-30

- Good uses gets the same card treatment as What failed: six
  cards in the shared catalog shell (two columns desktop, one
  on mobile, hand-drawn glyph, outline tag, footer line
  anchored at the card bottom), so the two sections cannot
  drift apart. Tags name the benefit instead of a consequence
  (Craft, Archive, Verification, Recovery, Provenance,
  Records), carried by text in neutral slate like the failure
  tags. Footer lines are extracted from the bodies where the
  practice already existed (keep originals, scrub copies;
  corroboration, never proof; keep originals untouched) or
  name the honest tool tie (Share-safe keeps low-risk exposure
  settings, removes high-risk serials from shared copies),
  guard-tested against the classifier and preset keep set.
  Entries with no tool tie invent no feature claim.
- Screenshot set grows to 24 with good-uses desktop/mobile
  pairs, dark and light, README rows paired like with like.
- Strata GPS rail now runs continuously from the EXIF tick
  past the XMP tick to an elbow at the "GPS written here and
  here" note; the note's disconnected stub dashes are gone.

## v0.5.9 - 2026-12-30

- What failed becomes a card catalog: eight failure cards, two
  columns on desktop and one on mobile, each with a hand-drawn
  glyph, a consequence tag (Leak, Wrong display, Forgeable,
  Lost credit, Stale copy), the sourced body, and a response
  line naming what this tool does about it. Response sentences
  were extracted from the bodies where they already existed,
  not repeated, and are guard-tested against shipped preset
  behavior (Share-safe removing MakerNote and the thumbnail,
  the Orientation removal warning, Edit-only and Custom
  keeping attribution while location is removed). Date chips
  appear only on the two entries with a real fix date
  (timezone, Exif 2.31 in 2016; UTF-8 text, Exif 3.0 in
  2023); the other six are ongoing failure modes, so the
  section gets no timeline treatment. Neutral slate outline
  tags, so anatomy, risk, and timeline colors keep their
  meanings. Good uses is unchanged.
- Screenshot set grows to 20 with failures desktop/mobile
  pairs, dark and light, README rows paired like with like.

## v0.5.8 - 2026-12-30

- The layers section gets its figure: a strata stack above the
  comparison table showing one photo file carrying several
  metadata layers at once. EXIF, IPTC, XMP, and ICC profile are
  full-width bands with role, signed/unsigned mark, and privacy
  risk word; C2PA is an attached signed seal (its manifest rides
  in a JUMBF box, it does not wrap the file); PNG text chunks
  sit in a detached band labeled "In PNG files instead" because
  they cannot exist in a JPEG. A duplication note ties EXIF and
  XMP ("GPS written here and here: scrubbing one leaves the
  other"), and the caption discloses that no single file carries
  all six layers and the fictional sample carries EXIF and XMP
  only. Neutral slate bands, so anatomy green/amber/red and
  timeline blue/violet/pink keep their meanings; band set and
  order are guard-tested against the comparison data.
- Screenshot set grows to 16 with layers desktop/mobile pairs,
  dark and light, README rows paired like with like.
- Strata polish from screenshot review: the C2PA band copy is
  shortened so Signed stays on the band's single desktop line
  like every other band; a dashed rail down the left of the
  EXIF to XMP rows ticks into both "GPS lives here" bands with
  the duplication note directly under XMP, instead of a stub
  under the whole stack; the PNG band names its chunk types
  (tEXt, zTXt, iTXt, eXIf) instead of repeating the detached
  container's "In PNG files instead" label.

## v0.5.7 - 2026-12-30

- The second anatomy row joins the detail panel: 0th IFD, Exif
  IFD, GPS IFD, MakerNote, and 1st IFD cards are buttons with the
  same plus/minus affordance, one panel open at a time across
  both rows. IFDs have no marker bytes, so the panel shows how
  each directory is reached (TIFF header offset, pointer tags
  0x8769 ExifTag, 0x8825 GPSTag, 0x927C MakerNote, next-IFD
  offset), the 12-byte tag entry structure, always/commonly
  contained tags, sample presence with tag counts, and the
  per-preset outcome live with the switcher. MakerNote carries
  its internal-offset caveat. Pointer tags are guard-tested
  against the tag-name table and sample counts against the
  fixture TIFF, so the panel cannot drift from the parser.

## v0.5.6 - 2026-12-30

- Anatomy segment cards open a detail panel under the diagram:
  full name, marker hex (SOI FF D8, APP1 FF E1, SOS FF DA, and
  the rest), identifier bytes (JFIF, Exif, the XMP namespace,
  Photoshop 3.0, ICC_PROFILE, NUL bytes shown), what each segment
  always and commonly contains, whether the fictional sample
  carries it (IPTC and ICC absent, said plainly), and what the
  selected preset does to it. The outcome follows the preset
  switcher live, so toggling presets while reading a card updates
  panel, card color, bar, and table together with zero geometry
  shift. Cards are keyboard-operable buttons in both diagram
  variants with a selected ring; Esc or Close returns focus to
  the card. Marker and identifier strings are guard-tested
  against the parser constants so the panel cannot drift from
  what the tool actually matches. IFD cards stay static for now.
  History screenshots now frame the open APP1 EXIF panel.

## v0.5.5 - 2026-12-30

- Timeline era separators and category nodes, adapted from the
  AdminLTE timeline pattern: the 13 entries group under era pills
  (1990s cameras, 2000s layers and phones, 2010s consequences,
  2020s provenance), and each entry node carries a hand-drawn
  glyph for its category (Exif release, other metadata layer, era
  and practice) with a legend above the list. Category colors are
  blue, violet, and pink so they cannot be read as the anatomy
  tones (green kept, amber rebuilt, red dropped) on the same page;
  glyph shape and a screen-reader category name carry the meaning
  without color. No card entries, footer actions, or alternating
  sides: those are activity-feed furniture. Timeline screenshots
  added to the set (12 shots).

## v0.5.4 - 2026-12-30

- Slice-list swatches now center on their label line. Rows reserve
  two lines so preset toggling cannot shift the list, and centering
  in that reserved height sat each colored box half a line below
  its text (measured 11.81px); the offset is now half a line
  height, matching the legend pairing.
- Bar and diagram colors fixed after review: fills now use
  saturated tone tokens shared with the legend (kept green,
  rebuilt amber, dropped red, structural slate) in both themes,
  instead of the pale/near-black risk text tints, and removed
  bytes hatch in their tone color instead of gray. Slice color
  follows the selected preset, so Edit only shows XMP kept green
  rather than dropped red.

- Anatomy definitions expanded in place: SOI/EOI, JFIF, EXIF,
  XMP, IPTC, ICC, and SOS are spelled out where they first appear,
  0th vs 1st IFD naming is explained, and the intro says why APP1
  appears twice (EXIF and XMP both claimed the marker). Copy only,
  no new column or glossary layer; table geometry re-measured at
  zero shift across presets.
- Proportional segment bar above the anatomy diagram: the
  fictional sample file (26,711 B) cut into its real segments in
  file order, widths by byte size, with a header zoom for the
  thin metadata slices. The SOS scan is 80% of the file; EXIF is
  15% and rebuilds to 274 B under Share-safe (result 22,262 B),
  Strip everything leaves 21,988 B, Edit only keeps all 26,711 B.
  Removed bytes stay in place hatched in their tone color so
  toggling never resizes the bar. The sample has no IPTC or ICC segment and the bar
  says so instead of inventing slices. Sizes are guard-tested
  against the sample fixture and real preset exports.

## v0.5.3 - 2026-12-30

- The anatomy table no longer resizes when toggling presets.
  Auto table layout redistributed columns by the longest state
  text (column 3 measured 394px Share-safe to 305px Edit only on
  desktop; table height 620px to 550px on mobile). Fixed layout
  with declared column widths (20/44/36), a two-line row reserve
  and a three-line preset-description reserve on narrow screens,
  guard-tested. Measured zero geometry change across presets on
  Desktop Chrome and Pixel 7, dark and light.

## v0.5.2 - 2026-12-29

The build recommendations from the 2026-12-29 pre-push UI/UX
audit, plus the two deferred items Justin added the same evening.
The skip call (trimming empty-state cards) was honored.

- History page contents list (Timeline, Anatomy, Layers, What
  failed, Good uses, Privacy, What to do, Sources) under the intro.
  Buttons, not anchors, so the hash router never moves; each jump
  scrolls the section heading into view and focuses it. Switching
  views now restores each view's scroll position instead of
  resetting to the top; a dropped or pasted photo still starts the
  tool at the top.
- Mobile pinned chrome: the footer is one line on narrow screens
  (version + Source; the tagline duplicates the intro), 81px to
  53px, with the Source link keeping its 44px target. Desktop
  footer unchanged. The mobile header half was not approved and is
  untouched.
- Skip to fields and Skip to export links beside Skip to main
  content when a photo is loaded, visible on focus, landing focus
  on the first field group and the export card inside the shell
  scroller.
- The mobile sticky export bar preset is now a button that cycles
  Share-safe, Strip everything, Edit only (Custom cycles back to
  Share-safe); counts update through the same shared predicate as
  the export card. Strip-only formats keep the static label.
- The verification panel gains an expandable kept-fields list
  naming every kept field confirmed present, guard-tested to match
  the diff line count and labels exactly.
- The anatomy switcher now starts each history visit from the
  tool's current preset (Custom maps to Share-safe, since a custom
  selection has no single block state). Switching in history is a
  teaching view only and never changes the tool preset or the
  loaded photo.
- The Location (GPS) group gains one combined coordinate line
  ("lat, lon" decimal) with a Copy coordinates button and an
  aria-live confirmation. No map link. If the clipboard is
  unavailable or denied, the coordinates appear in a selectable
  text field instead. Southern/western signs, missing refs, DMS
  and XMP forms, and Null Island 0, 0 are guard-tested.
- Test fix, same version: source-text guard tests now read files
  through a line-ending-normalizing helper (tests/helpers.ts), and
  .gitattributes pins LF checkout for text sources. A Windows
  clone with core.autocrlf checked sources out as CRLF and broke
  one literal-newline assertion locally while Ubuntu CI stayed
  green; the suite is now verified against a CRLF tree too.

## v0.5.1 - 2026-12-29

Interactive anatomy preset switcher on the Background & history
page, plus a full text-width parity sweep.

- The JPEG anatomy diagram now has Share-safe / Strip everything /
  Edit only buttons (same preset row language as the tool).
  Switching recolors every segment and IFD block, updates captions,
  the footnote, the table's third column, and the diagram's
  accessible description. Per-preset states are derived from actual
  export behavior and guard-tested: Strip everything drops the
  whole EXIF segment and the ICC profile; Edit only keeps every
  block; Share-safe rebuilds EXIF, drops XMP/IPTC, keeps ICC.
- One-line color legend added: Kept, Rebuilt (part kept, part
  removed), Dropped, Structural (always copied). Kept blocks get
  their own green tone, distinct from structural gray; caption text
  still carries the state for colorblind readers.
- Text-width parity: every ch-based max-width cap removed (dropzone
  subtext 58ch, history section text 72ch, advice list 72ch, source
  list 85ch). Body, intro, and section text now runs the full
  container width on both tabs. A guard test fails if a ch cap
  returns; px caps remain only for the 1180px container and the
  420px/480px edit-field components, allowlisted with reasons.
- Export counts share one kept/removed predicate (rows, group
  pills, diff line, mobile bar, JSON report, verification panel),
  over metadata fields only. The diff line previously counted
  display rows by their own keep-set entry while the export
  builder mirrored their parent segment, and PNG verification
  counted File facts the diff line excludes, so promised and
  verified counts could disagree. Guard tests assert diff equals
  verification on the sample across presets and strip formats.
- Link targets: brand link and history source-list links are
  44px; inline links get padding past the 24px WCAG AA floor
  without moving text. Pinned header/footer heights unchanged.

## v0.5.0 - 2026-12-29

ExifReader reader swap, second of the two library replacements
Justin picked after the 2026-12-29 trial (MPL-2.0 accepted).

- Reading no longer uses exifr (dormant since 2021). ExifReader
  4.60.1 lean composable build (jpeg/png/webp/tiff/gif/heic/avif
  formats; exif/iptc/xmp/icc groups) is lazy-loaded as a same-origin
  chunk on first file read. MPL-2.0 notice added in NOTICE.
- Field parity measured against the exifr output on every fixture:
  same fields, canonical tag names (BodySerialNumber,
  ISOSpeedRatings, PixelXDimension), several descriptions improved
  (ColorSpace sRGB, GPSAltitude in metres). WebP EXIF and XMP
  contents are now displayed, fixing the disclosed WebP XMP
  limitation; both are still removed on export. GIF parses
  read-only. Malformed files land in error/no-metadata states.
- Bundle: initial JS+CSS 130,504 B to 105,291 B gzip because the
  reader is lazy; lazy chunk 39,885 B gzip, total 145,176 B. The
  143,360 B initial budget is unchanged; check:bundle now counts
  index.html-referenced assets as initial and reports lazy bytes
  separately. A straight static swap measured 144,482 B initial,
  over budget, which is why the reader is lazy.
- Writer untouched: sample Share-safe export still verifies 33
  removed gone, 21 kept present, pixel data byte-identical.

## v0.4.0 - 2026-12-29

Own EXIF writer, first of the two library replacements Justin
picked after the 2026-12-29 trial (ExifReader reader swap is next,
conditional on bundle trim and MPL-2.0 acceptance).

- JPEG EXIF writing no longer uses piexifjs (dormant since 2019).
  The new in-repo raw-entry writer parses TIFF IFDs into entries
  whose value bytes are copied verbatim, applies deletions and
  edits, and serializes with recomputed offsets. Tag names are an
  owned spec table; the local piexifjs type declarations are gone.
- Unknown EXIF tags are fixed: previously dropped on any rewrite,
  now listed as medium-risk fields, removed by Share-safe, and
  preserved byte-for-byte when kept. Limitation copy updated in
  the app, README, and AGENTS.md. MakerNote raw bytes are
  preserved when kept; the internal-offset caveat remains and
  Share-safe still removes MakerNote.
- Malformed EXIF (declared entry/value counts, looping or
  out-of-bounds offsets) is refused before any allocation sized
  by the declared values. Rebuilds over the 65,533-byte JPEG
  segment limit fail with a clear error instead of corrupting.
- Sample photo and test fixtures are now generated with the own
  writer. Parity: sample Share-safe export verifies 33 removed
  fields gone, kept fields present, pixel data byte-identical;
  Strip everything emits no EXIF segment; Edit only with no edits
  still preserves the original segment byte-for-byte.
- Bundle: 135,944 B to 130,504 B gzip (saving 5,440 B) against
  the unchanged 143,360 B budget.

## v0.3.4 - 2026-12-29

The full v0.3.3 audit recommendation list, plus an app-shell layout
Justin asked for. The audit's skip/defer calls stay skipped: no
field search or risk filter, no sticky group headers, edit boxes
stay visible on removed fields, preset wrapping unchanged.

- Keep/remove toggle labeling: the visible label always reads
  "Keep", matching the accessible name ("Keep GPS Latitude"). The
  checked state plus the strikethrough row carry kept vs removed.
  Before, 28 of 45 toggles showed unchecked plus "Remove" under
  Share-safe, reading state and action in opposite directions.
  Display-only rows keep their past-tense Kept/Removed tags.
- Risk reasons once per group: the most common reason per risk
  tier now sits at the top of the group with its badge, and a
  field keeps its own line only where its reason differs. Every
  unique sentence still renders exactly once per group. Sample
  page: 54 reason lines down to 15, desktop height 8,052px to
  7,267px, Pixel 7 height 13,869px to 12,388px.
- Expand all / Collapse all above the field groups, covering
  every group including Add a field. Buttons disable when they
  would be no-ops, group open state is controlled so summary
  clicks, chevrons, preset changes, and clear/reload stay in sync.
- Export diff summary in the export card ("33 removed, 21 kept",
  plus ", n added" when Add a field entries are pending), live
  across presets, toggles, and edits, at parity with the mobile
  sticky bar and the group header pills.
- Group titles are real h2 headings inside their summaries, so
  screen-reader heading navigation reaches the groups. No visual
  change.
- App shell: header and footer are pinned outside the scroll
  region and only the main content scrolls, with the themed thin
  scrollbar in the content area. Footer padding shrunk to fit its
  one line (107px to 56px desktop, 212px to 81px on Pixel 7
  where the text wraps; the Source link keeps a 44px target).
  The mobile export bar now sits above the pinned footer, the
  export-card observer roots at the scroll region, and view
  switches, the skip link, and verification scrolling all target
  the content region.

## v0.3.3 - 2026-12-29

Field-group headers now show they collapse. Justin spotted that the
group headers gave no sign of being expandable.

- Root cause: the group summary is a flex row (title plus count
  pill), and `display: flex` suppresses the native disclosure
  marker in Chromium, so the headers read as static headings even
  though clicking them collapsed the group.
- Added a decorative chevron at the right edge of every field-group
  header, including Add a field: points right when closed, down
  when open, themed via the muted color in both palettes, rotation
  animation disabled under `prefers-reduced-motion`. Native summary
  semantics still announce expanded and collapsed; the chevron is
  `aria-hidden`. The native marker is now suppressed explicitly so
  Safari does not show a second indicator.
- Guard tests pin the chevron markup, both rotation states, marker
  suppression, and the reduced-motion rule. Screenshots refreshed;
  loaded-state shots show the chevrons.
- A loaded-state UI/UX audit ran alongside (Desktop Chrome and
  Pixel 7, dark and light, real clicks). No other clear defects
  found; design judgment calls are ranked in the delivery note,
  not built.

## v0.3.2 - 2026-12-29

Dependency bumps folded in from Dependabot PR #2, plus three UI
changes Justin asked for after using the live v0.3.1.

- Dev dependencies updated to the PR #2 set: @types/react 19.3.4,
  @types/react-dom 19.3.0, @vitejs/plugin-react 6.4.0,
  playwright-core 1.66.1, typescript 7.1.2, vite 8.4.6,
  vitest 5.1.2. No runtime dependencies changed.
- Removed the GitHub link from the top nav. The footer Source link
  and the FAQ GitHub link remain.
- The top-left icon and exif-scrub wordmark now link home (relative
  `./`, so local dev stays local and production lands on the Pages
  URL). It is a plain link, so it reloads the app and clears any
  loaded photo; the stored theme mode survives the reload.
- Added a Clear photo button beside the sample-photo button,
  visible whenever a photo is loaded (sample or real). Clearing
  returns to the empty state: photo, edits, preset, verification,
  and errors reset, preview URL revoked, focus moves to Choose a
  photo, and the status line announces the clear.
- Guard tests pin the nav, brand link, clear button, and the
  dependency version set. Screenshots refreshed for the nav change.
- Intro paragraph now spans the full container width instead of
  stopping at a 72ch cap short of the dropzone and cards. The
  history intro shares the same rule; text inside cards keeps its
  narrower measure.
- Em dash sweep: all copy in the app, history page, README,
  CHANGELOG, and page metadata rewritten without em dashes per
  the standing copy rule, with a guard test keeping it at zero.

## v0.3.1 - 2026-12-29

Layout spacing and footer fix (from Justin's screenshot of the live
v0.3.0): the sample-photo button touched the dropzone and the cards
below nearly touched each other, and the footer floated above the
bottom of tall viewports.

- Root cause: tool content sits inside a plain wrapper div, so the
  1.25rem column gap on `.main` never applied between intro, dropzone,
  sample row, status, workspace, format matrix, and limits card. Both
  view wrappers now carry a `.view-stack` flex column with that gap;
  `[hidden]` still wins, so view switching is unchanged.
- Sticky footer: `.app` is a flex column with `min-height: 100dvh`
  and `.main` flexes, so the footer sits at the viewport bottom when
  content is short and is pushed below the fold naturally when it is
  long. The mobile export-bar footer padding is unchanged.
- Guard tests pin the wrapper gap, the `[hidden]` rule, and the
  sticky-footer rules.
- README gallery restructured like with like: tool desktop, tool
  mobile, history desktop, and history mobile, each dark beside
  light, all 8 shots embedded. Mobile shots render at a fixed
  260px display width so the tall Pixel 7 captures stay in
  proportion with the desktop rows. Guard tests pin the pairing
  and the shared mobile width.
- Added per-repo `AGENTS.md`.

## v0.3.0 - 2026-12-14

All 8 UI/UX audit judgment calls built (Justin picked the full set
over the recommended top 3):

- Mobile sticky export bar (<=860 px): preset name, removed count,
  and Download pinned to the bottom while the real export card is
  off screen (IntersectionObserver; inert + aria-hidden when hidden,
  safe-area aware, focus handed to the real Download button when it
  hides). Desktop unchanged: the export card is already sticky, and
  the sticky column now bottom-aligns when taller than the viewport
  so the card/verification are never clipped below the fold.
- Per-group "n of m removed" summaries in group headers, live with
  preset/custom/edit changes ("n of m added" on Add a field).
- One-line plain-language description under the preset row, updating
  with the active preset including Custom.
- Mobile intro shortened (Choose y623 -> y440, sample y703 -> y616
  on Pixel 7); the CSP privacy proof moves below the dropzone as a
  trust row on mobile. Desktop layout unchanged.
- Verification panel scrolls into view on export (block: nearest,
  reduced-motion respected, instant jump for long distances) and now
  sits above the export buttons, where sticky-column clipping cannot
  hide it. Focus stays on Download.
- Stacked responsive anatomy diagram under 860 px (vertical segment
  stack, no sideways scrolling; text table retained). Comparison
  table keeps scroll + hint.
- Visible "Edit"/"Add" prefix labels on edit boxes.
- Dropzone is no longer click-to-open: text inside is selectable,
  the Choose button is the picker affordance, drag/drop + paste
  unchanged.
- Guard tests for preset descriptions, group summaries, and
  sticky-bar visibility (70 unit tests). Every item re-verified with
  real clicks on Desktop Chrome + Pixel 7, dark + light.

## v0.2.1 - 2026-12-14

UI/UX usage-and-flow audit fixes (every flow walked with real clicks,
Desktop Chrome + Pixel 7, dark + light):

- History source-reference links and the skip link no longer bounce
  the reader into the tool view (hash is the router; in-page anchors
  now stay in their view, skip link moves focus without touching it).
- Edit boxes are no longer all disabled under the default Share-safe
  preset; typing in one keeps that field and switches to Custom.
  Edit errors are associated with their input, and the export card
  explains why export is disabled.
- Non-image/corrupt files are rejected with a clear error instead of
  loading as "no metadata"; a failed load says the previous photo is
  still loaded.
- Honest counts and copy: basic file facts (dimensions etc.) are not
  counted as metadata, so a metadata-free PNG shows the no-metadata
  result; risk counts cover strip-only/read-only display rows;
  status and export-button labels match the format's support level.
- Hidden file input removed from the tab order; theme menu closes on
  Escape from the button; source-reference tap targets at least
  24 px; sideways-scroll hints on narrow screens; reduced-motion
  respected; concurrent loads guarded.

## v0.2.0 - 2026-12-14

- Background & history page at `#/history` (hash routing, no router
  library; tool stays mounted so a loaded photo survives view
  switches; deep links and back/forward work, focus moves to the view
  heading). Header nav: Tool | Background & history.
- Sourced content as typed data (`src/lib/history.ts`): timeline
  1995–2026 (Exif 1.0 → 3.1, XMP, IPTC Core, smartphone GPS era,
  platform stripping, C2PA), JPEG anatomy SVG tied to Share-safe
  behavior, EXIF/IPTC/XMP/ICC/PNG-text/C2PA comparison table, what
  failed, good uses, privacy concerns mapped to presets, what to do,
  numbered primary sources (CIPA, IPTC, Adobe/ISO XMP, C2PA, W3C PNG,
  ExifTool). Two secondary-source date discrepancies resolved and
  disclosed on-page: GPS arrived in Exif 2.0 (1997), and Exif 2.31 is
  the July 2016 document (DC-008-2016), not 2013.
- Guard tests: timeline chronology, every entry sourced, sources
  https and cited, external anchors `target=_blank
  rel="noopener noreferrer"`. `check:site` allowlists exactly the
  source URLs from the data module; CSP unchanged, zero external
  requests proven in-browser on both views.
- Screenshots refreshed to 8 (tool + history × desktop/mobile ×
  dark/light, device descriptors), axe 0 on all 8, view-switch
  state-preservation check added. 50 unit tests. Bundle 133,213 B
  gzip vs 140 KB budget (no lazy chunk needed).

## v0.1.0 - 2026-12-13

Initial release.

- Client-side-only photo metadata viewer/editor/privacy scrubber
  (React 19 + TypeScript + Vite, GitHub Pages). The built page runs
  under CSP `connect-src 'none'`; nothing is uploaded, ever.
- Input via drag/drop anywhere, file picker, or clipboard paste, plus
  a fictional sample photo (GPS at Null Island, serial
  `FICTIONAL-0001`) drawn and injected in the browser.
- Reading via exifr (EXIF/GPS/XMP/IPTC/ICC/PNG text); JPEG field list
  comes from piexifjs so every row is a tag that can actually be kept
  or deleted. WebP EXIF chunk parsed via its TIFF payload.
- Risk tiers (high/medium/low, unknown defaults to medium) and
  presets: Share-safe (default), Strip everything, Edit only, Custom
  per-field keep checkboxes. Orientation-removal warning.
- Whitelisted editing (Artist, Copyright, ImageDescription, Make,
  Model, Software, date/times, GPS lat/lon) with validation,
  including adding absent fields.
- Lossless export: JPEG EXIF segment rebuilt and spliced, XMP/IPTC/
  ICC/comment segments dropped when deselected, compressed scan
  copied byte for byte; PNG/WebP metadata chunk stripping;
  HEIC/AVIF/TIFF read-only. Export verified by re-parsing the result
  (removed gone, kept present, pixel data byte-identical). JSON
  metadata report download.
- Unknown EXIF tags detected and disclosed; Edit-only with no edits
  preserves the EXIF segment byte-for-byte.
- Slate palette with Light/Dark/Auto picker (Auto default, follows
  the OS), themed scrollbars, skip link, 44px tap targets.
- 42 unit tests, axe 0 violations on desktop/mobile × dark/light,
  bundle and site privacy guards in CI, Pages validate → build →
  deploy as separate jobs.
