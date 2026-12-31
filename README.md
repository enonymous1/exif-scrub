# exif-scrub

[![CI](https://github.com/enonymous1/exif-scrub/actions/workflows/ci.yml/badge.svg)](https://github.com/enonymous1/exif-scrub/actions/workflows/ci.yml)
[![Pages](https://github.com/enonymous1/exif-scrub/actions/workflows/pages.yml/badge.svg)](https://github.com/enonymous1/exif-scrub/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Live site:** <https://enonymous1.github.io/exif-scrub/>

See what your photo reveals. Remove what it shouldn't.

Drop, pick, or paste a photo and exif-scrub shows its EXIF, GPS, XMP,
and IPTC metadata grouped by privacy risk, lets you choose what to
keep, edit a whitelisted set of fields, and export a cleaned copy.
Two or more photos open a batch queue instead: one preset for every
file, per-file predicted counts, and a ZIP download where each file
is cleaned without re-encoding and verified before it enters the
ZIP. An opt-in Auto-clear after download toggle (off by default,
remembered as that preference only) clears the photo or queue
after a successful cleaned download or ZIP; report and single
batch-row downloads do not clear. Read-only or unreadable files are left out with the reason
shown, never included uncleaned, and the optional report inside the
ZIP lists field labels only, with no values. The dropzone states
what works per format up front (JPEG, PNG, WebP, and TIFF view,
edit, export; HEIC/HEIF, AVIF, GIF, MP4, and MOV view and strip) and
offers three fictional samples (JPEG, PNG, HEIC) as thumbnail buttons.
**Nothing is uploaded**: the built page carries a Content Security
Policy of `connect-src 'none'`, so the browser itself blocks it from
opening any network connection. There is no backend, no analytics, no
external font or script. A sixteen-question FAQ under the tool, grouped as The basics,
Privacy and proof, Formats and editing, and Presets and quality, answers what EXIF is, how to see it on your device, the upload,
quality, format, preset, GPS-duplication, batch, and offline
questions, and
the page carries FAQPage, WebApplication, and HowTo structured data
guard-tested to match the answers. The basics and Privacy and proof
answers render open; Formats and editing and Presets and quality
start collapsed as native details.

| Tool, desktop (dark) | Tool, desktop (light) |
| --- | --- |
| ![Tool desktop dark](screenshots/desktop-dark.png) | ![Tool desktop light](screenshots/desktop-light.png) |

| Tool, mobile (dark) | Tool, mobile (light) |
| --- | --- |
| <img src="screenshots/mobile-dark.png" alt="Tool mobile dark" width="260"> | <img src="screenshots/mobile-light.png" alt="Tool mobile light" width="260"> |

<details>
<summary>More screenshots: basics, history, timeline, layers, failures, good uses, privacy, formats, batch queue (36)</summary>

| Basics, desktop (dark) | Basics, desktop (light) |
| --- | --- |
| ![Basics desktop dark](screenshots/basics-desktop-dark.png) | ![Basics desktop light](screenshots/basics-desktop-light.png) |

| Basics, mobile (dark) | Basics, mobile (light) |
| --- | --- |
| <img src="screenshots/basics-mobile-dark.png" alt="Basics mobile dark" width="260"> | <img src="screenshots/basics-mobile-light.png" alt="Basics mobile light" width="260"> |

| History, desktop (dark) | History, desktop (light) |
| --- | --- |
| ![History desktop dark](screenshots/history-desktop-dark.png) | ![History desktop light](screenshots/history-desktop-light.png) |

| History, mobile (dark) | History, mobile (light) |
| --- | --- |
| <img src="screenshots/history-mobile-dark.png" alt="History mobile dark" width="260"> | <img src="screenshots/history-mobile-light.png" alt="History mobile light" width="260"> |

| Timeline, desktop (dark) | Timeline, desktop (light) |
| --- | --- |
| ![Timeline desktop dark](screenshots/timeline-desktop-dark.png) | ![Timeline desktop light](screenshots/timeline-desktop-light.png) |

| Timeline, mobile (dark) | Timeline, mobile (light) |
| --- | --- |
| <img src="screenshots/timeline-mobile-dark.png" alt="Timeline mobile dark" width="260"> | <img src="screenshots/timeline-mobile-light.png" alt="Timeline mobile light" width="260"> |

| Layers, desktop (dark) | Layers, desktop (light) |
| --- | --- |
| ![Layers desktop dark](screenshots/layers-desktop-dark.png) | ![Layers desktop light](screenshots/layers-desktop-light.png) |

| Layers, mobile (dark) | Layers, mobile (light) |
| --- | --- |
| <img src="screenshots/layers-mobile-dark.png" alt="Layers mobile dark" width="260"> | <img src="screenshots/layers-mobile-light.png" alt="Layers mobile light" width="260"> |

| Failures, desktop (dark) | Failures, desktop (light) |
| --- | --- |
| ![Failures desktop dark](screenshots/failures-desktop-dark.png) | ![Failures desktop light](screenshots/failures-desktop-light.png) |

| Failures, mobile (dark) | Failures, mobile (light) |
| --- | --- |
| <img src="screenshots/failures-mobile-dark.png" alt="Failures mobile dark" width="260"> | <img src="screenshots/failures-mobile-light.png" alt="Failures mobile light" width="260"> |

| Good uses, desktop (dark) | Good uses, desktop (light) |
| --- | --- |
| ![Good uses desktop dark](screenshots/good-uses-desktop-dark.png) | ![Good uses desktop light](screenshots/good-uses-desktop-light.png) |

| Good uses, mobile (dark) | Good uses, mobile (light) |
| --- | --- |
| <img src="screenshots/good-uses-mobile-dark.png" alt="Good uses mobile dark" width="260"> | <img src="screenshots/good-uses-mobile-light.png" alt="Good uses mobile light" width="260"> |

| Privacy, desktop (dark) | Privacy, desktop (light) |
| --- | --- |
| ![Privacy desktop dark](screenshots/privacy-desktop-dark.png) | ![Privacy desktop light](screenshots/privacy-desktop-light.png) |

| Privacy, mobile (dark) | Privacy, mobile (light) |
| --- | --- |
| <img src="screenshots/privacy-mobile-dark.png" alt="Privacy mobile dark" width="260"> | <img src="screenshots/privacy-mobile-light.png" alt="Privacy mobile light" width="260"> |

| Formats, desktop (dark) | Formats, desktop (light) |
| --- | --- |
| ![Formats desktop dark](screenshots/formats-desktop-dark.png) | ![Formats desktop light](screenshots/formats-desktop-light.png) |

| Formats, mobile (dark) | Formats, mobile (light) |
| --- | --- |
| <img src="screenshots/formats-mobile-dark.png" alt="Formats mobile dark" width="260"> | <img src="screenshots/formats-mobile-light.png" alt="Formats mobile light" width="260"> |

| Batch queue, desktop (dark) | Batch queue, desktop (light) |
| --- | --- |
| ![Batch desktop dark](screenshots/batch-desktop-dark.png) | ![Batch desktop light](screenshots/batch-desktop-light.png) |

| Batch queue, mobile (dark) | Batch queue, mobile (light) |
| --- | --- |
| <img src="screenshots/batch-mobile-dark.png" alt="Batch mobile dark" width="260"> | <img src="screenshots/batch-mobile-light.png" alt="Batch mobile light" width="260"> |

</details>

Screenshots use the built-in fictional JPEG and PNG sample photos
(drawn in the browser; JPEG with GPS at Null Island 0,0 and serial
`FICTIONAL-0001`, PNG with author, software, an AI prompt, and the
same GPS) captured with
Playwright device descriptors (Desktop Chrome and Pixel 7, tool and
history views, dark and light, 40 shots). See
`screenshots/manifest.json` for device/viewport/DPR/touch/UA per shot.

## Background & history

The second view (`#/history`) is a sourced reference page: it opens
with The basics, a plain-language front door (what EXIF stands for,
the field categories in everyday words guard-tied to the tool's
groups and risk tiers, why it matters both ways, and how to view
metadata on Windows, macOS, iPhone, and Android, checked against
vendor documentation 2026-12-30), then a timeline
from Exif 1.0 (1995) through Exif 3.1 (2026), with hollow
markers for the seven photo file formats this tool reads interleaved
at their arrival years (TIFF 1986 to AVIF 2019, derived from
the Formats cards), including the GPS,
timezone, and UTF-8 gaps; a JPEG anatomy diagram tied to what the
Share-safe preset removes, an EXIF/IPTC/XMP/ICC/PNG-text/C2PA
comparison, the file formats (seven photo containers, compression
class and year per card, browser support checked 2026-12-31,
support line per card derived from the same `supportFor` that
drives the pills and matrix), what failed (MakerNote, stale thumbnails, Orientation,
forgeability), good uses, privacy concerns mapped to the presets, and
numbered primary sources (CIPA, IPTC, Adobe/ISO XMP, C2PA, W3C PNG,
ExifTool). Content lives as typed data in `src/lib/history.ts` with
guard tests for chronology, sourcing, and external-link safety.
A sticky contents bar jumps to each section and highlights
the current one (one horizontally scrolling chip row on mobile), the anatomy section defines
its terms in place and cuts the fictional sample file into a
proportional segment bar (real byte sizes, guard-tested against
preset exports), segment and IFD cards that open a detail panel with
marker hex or pointer tag, identifier bytes, and
always/commonly contained fields, the anatomy switcher
starts from the tool's current preset, switching views never
loses a loaded photo, and each view restores its scroll position.

## Privacy model

- **Client-side only, enforced by CSP.** The production HTML includes
  `default-src 'self'; connect-src 'none'; img-src 'self' blob: data:`
  and more, injected at build time (`vite.config.ts`) so dev HMR still
  works. `npm run check:site` fails the build if the CSP disappears or
  a non-allowlisted external URL appears in the built output. The
  screenshot script also asserts zero external network requests in a
  real browser session.
- **Risk tiers, not a wall of tags.** High: GPS, location names,
  serial numbers, owner/artist, MakerNote, unique image ID, embedded
  thumbnail (it can show the pre-crop original). Medium: exact
  timestamps, make/model/software, descriptions, IPTC contact details.
  Low: exposure, focal length, ISO, dimensions, color space,
  orientation. Unrecognized fields default to medium, so Share-safe
  removes them rather than assuming they are safe.
- **Presets.** *Share-safe* (default) removes high + medium, keeps
  camera settings. *Strip everything* removes all metadata. *Edit
  only* keeps everything. Touching any keep checkbox switches to
  Custom; a one-line description under the preset row always says
  what the active preset does, each field group header shows
  "n of m removed" live, and the export card totals the outcome
  ("33 removed, 21 kept") above Download. Field groups collapse
  individually or all at once (Expand all / Collapse all), each
  risk reason is explained once per group instead of under every
  field, and keep checkboxes always read "Keep" with the checked
  state carrying kept vs removed. Deselecting Orientation warns that viewers
  may rotate the photo. On phones a sticky export bar (preset +
  removed count + Download) appears whenever the export card is
  scrolled off screen, and hides while it is visible; tapping its
  preset cycles Share-safe, Strip everything, and Edit only.
  Keyboard users get Skip to fields and Skip to export links once
  a photo is loaded. The Location (GPS) group shows one combined
  coordinate line with a copy button (no map link, clipboard
  failure falls back to selectable text).
- **Lossless export, then proof.** JPEG exports rebuild only the EXIF
  APP1 segment (via the project's own raw-entry EXIF writer)
  and drop deselected XMP/IPTC/ICC/comment segments; the compressed
  image scan is copied byte for byte, never re-encoded. PNG
  exports rebuild only the eXIf chunk and drop deselected text,
  XMP, profile, time, and unknown ancillary chunks, with IDAT and
  APNG frame data copied byte for byte. WebP exports rebuild
  only the EXIF chunk and drop deselected XMP, ICCP, and unknown
  chunks, with VP8/VP8L, ALPH, and ANIM/ANMF animation data
  copied byte for byte and VP8X flags tracking the chunks
  emitted; adding a field to a simple VP8/VP8L file synthesizes
  the VP8X header from the bitstream dimensions. GIF exports
  remove comment, plain-text, XMP, ICC, and unknown application
  extension blocks while image data, graphic control blocks (frame
  delays, disposal, transparency), and the loop-count block are
  copied byte for byte, so animation is preserved. Classic
  single-page TIFF exports rebuild the tag directories under a
  strict structural-tag whitelist (the TIFF module is lazy-loaded
  only for TIFF), copying strip or tile image extents and kept tag
  values byte for byte in the file's own byte order and dropping
  unreferenced bytes, so layout and size can change while pixels
  do not; Edit only with no edits returns the original bytes.
  Descriptive, GPS, and Exif tags are per-field, and XMP, IPTC,
  Photoshop, Print Image Matching, and ICC tags are whole-tag
  parents. BigTIFF (detected and labeled), multi-page, SubIFD,
  DNG, old-style JPEG, and TIFFs with structural tags outside the
  whitelist stay read-only for that file, with the reason shown.
  HEIC and
  AVIF exports zero Exif, XMP, uri, iptc, and thumbnail item
  extents in place (the ISOBMFF parser is lazy-loaded only for
  those formats), so file size,
  offset tables, and image item bytes do not move; auxiliary
  depth/gain-map/alpha images and an ICC profile are kept and
  disclosed, and sequences, fragmented files, and structures the
  parser cannot prove safe stay read-only for that file. MP4 and
  MOV video (not a photo format, no Formats card) is strip-only:
  header dates (mvhd/tkhd/mdhd), handler names, and metadata
  boxes (udta/meta QuickTime keys for GPS, make, and model,
  iTunes atoms, loci, XMP uuid, unknown top-level and
  movie-level boxes, free-space payloads) are zeroed in place
  or converted to free boxes of identical size (the video
  module is lazy-loaded only for MP4/MOV), so file size, mdat
  media bytes, and stco/co64 chunk offsets do not move;
  verification re-parses and proves mdat and chunk tables
  byte-identical with every differing byte confined to a
  neutralized range. Timed GPS, subtitle, chapter, and timecode
  sample data is kept and disclosed, never counted as removed.
  Fragmented (moof/mvex/mfra/styp/sidx), encrypted (pssh/sinf),
  externally referenced, and unknown-track-structure files are
  inspect-only with the reason, as are files over 512 MB,
  because the whole file is held in tab memory plus a cleaned
  copy. A malformed
  GIF, PNG, WebP, or TIFF whose structure cannot be parsed safely stays
  read-only for that file, with the reason shown. After building the
  file, the tool re-parses it and reports removed fields confirmed
  gone, kept fields confirmed present (expandable to the named
  list), and whether pixel data is byte-identical. A JSON metadata report can be downloaded too.
- **Editing is whitelisted.** Any field can be removed; only Artist,
  Copyright, ImageDescription, Make, Model, Software, the three
  date/time fields, and GPS latitude/longitude can be edited (with
  validation), including adding them when absent. On PNG, text
  chunks with the Author, Copyright, Description, Software, and
  Creation Time keywords can also be edited; compressed zTXt
  chunks are keep-or-drop so kept chunks are never recompressed.
  Arbitrary raw-tag editing is where file corruption lives, so it
  is not offered.

## Format support

| Format | View metadata | Edit / choose fields | Cleaned export |
| --- | --- | --- | --- |
| JPEG | Yes | Yes | Lossless, per-field |
| PNG | Yes | Yes | Lossless, per-field |
| WebP | Yes (EXIF + XMP) | Yes | Lossless, per-field |
| GIF | Yes | No | Strip comment/XMP/application extensions |
| HEIC/HEIF | Yes | No | Zero Exif/XMP/thumbnail items in place |
| AVIF | Yes | No | Zero Exif/XMP/thumbnail items in place |
| TIFF | Yes | Yes | Lossless, per-field |
| MP4 | Yes (video) | No | Zero boxes/dates in place |
| MOV | Yes (video) | No | Zero boxes/dates in place |

Reading uses [ExifReader](https://github.com/mattiasw/ExifReader)
(EXIF, GPS, XMP, IPTC, ICC, PNG text; lean composable build,
lazy-loaded on first file read, MPL-2.0, see [NOTICE](NOTICE)).
TIFF support is classic single-page only, proven on synthetic
fixtures (strips, big-endian tiles, JPEG-compressed strips, XMP,
IPTC, Photoshop, ICC, Exif, GPS, thumbnail) with Pillow/libtiff
reopening exports pixel-identical; BigTIFF is detected, listed,
and read-only. HEIC strip is proven against libheif and a public
iPhone-shaped sample (grid tiles, thumbnail, Exif TIFF offset 6,
dinf, irot, ICC) plus Android and auxiliary shapes, but
real-device Apple and Windows tolerance of zeroed items is
unverified: opening a cleaned HEIC on a real iPhone, in Safari,
or in Windows Photos has not been tested, and Justin iOS and
Android originals are still needed for that check. HEIC previews
also depend on browser support. Pasted clipboard images are usually PNG
screenshots with little or no EXIF, so "no metadata found" is a
first-class result.

## Limitations

- **MakerNote offsets.** Keeping a manufacturer MakerNote while other
  EXIF fields change can invalidate its internal offsets. Share-safe
  removes it. *Edit only* with no edits preserves the entire EXIF
  segment byte-for-byte.
- **Unknown EXIF tags.** Tags the tool cannot name are listed as
  medium-risk fields. Share-safe removes them; keeping one preserves
  it byte-for-byte, because the writer copies raw entry bytes instead
  of decoding into a tag dictionary.
- **Segment-level XMP/IPTC/ICC.** Those blocks are kept or removed as
  a whole (their parsed fields are shown inside); individual XMP/IPTC
  fields cannot be edited. The same applies to the PNG XMP and iCCP
  chunks, the WebP XMP and ICCP chunks, and the TIFF XMP, IPTC,
  Photoshop, and ICC tags.
- **Unknown PNG/WebP chunks.** Chunks the tool cannot name are
  listed as medium-risk fields; Share-safe removes them and Edit
  only keeps them byte-for-byte. Duplicate eXIf, tIME, or iCCP
  chunks (not allowed by the PNG spec) and duplicate EXIF, XMP,
  or ICCP chunks (not allowed by the WebP spec) are removed on
  export with a warning, keeping the first.
- **Simple WebP files.** Adding metadata to a simple VP8/VP8L
  file synthesizes a VP8X header from the bitstream dimensions.
  When those dimensions cannot be read, the file says so and
  adding is refused; removing metadata still works.
- GIF, HEIC, AVIF, MP4, and MOV editing are not offered; all
  five are strip-only. MP4/MOV timed GPS, subtitle, chapter,
  and timecode sample data is kept and disclosed; fragmented,
  encrypted, externally referenced, unknown-structure, and
  over-512 MB video is inspect-only with the reason. Video is
  inspected, not played, in the tool. HEIC and AVIF auxiliary images and ICC profiles
  are kept and disclosed; sequences, fragmented files, and
  unknown structures (for example Samsung sefd trailers or
  spatial-photo grpl and uuid camera properties) stay read-only
  for that file.
- **TIFF scope.** Only classic single-page TIFF is rebuilt.
  BigTIFF, multi-page and SubIFD files, DNG, old-style JPEG
  compression, free-space pointers, JPEG table offset arrays, and
  any image-directory tag outside the structural whitelist are
  read-only for that file with the reason, rather than risking a
  corrupt rebuild. Structural tags (dimensions, compression,
  strip/tile layout, color map, predictor, and friends) are
  always kept and never listed as removable fields. A rebuild
  moves offsets and drops unreferenced bytes, so size and layout
  change even when pixels do not.

## Development

Requires Node >= 20.19. React 19 + TypeScript strict + Vite, plain CSS
custom properties, no router/state library/Tailwind. One palette
(Slate, neutral so photo colors pop) with the Light/Dark/Auto picker;
Auto is the default and follows the OS live.

```sh
npm ci
npm run dev          # next-available-port dev server
npm run typecheck
npm test             # Vitest tests
npm run build
npm run check:site   # CSP + external-URL privacy guard on dist/
npm run check:bundle # bundle budget guard
npm run screenshots  # 40 device-descriptor shots + axe + export/view-switch checks
npm run fixtures     # regenerate synthetic test fixtures (needs Python + Pillow)
```

Pure logic (risk classification, presets, JPEG segment splice,
PNG/WebP chunk rebuilds, field model, hash routing, history content) lives in framework-free modules
under `src/lib/` and is unit-tested, including a round-trip test on
the synthetic fixture: parse → Share-safe strip → re-parse asserts
GPS/serial/artist gone, exposure kept, scan bytes identical. All
fixtures are synthetic with fictional values; no real photos or PII
are in this repo.

### Bundle

Initial JS+CSS measured at v0.5.0: 105,291 B gzip. The ExifReader
adapter is a lazy same-origin chunk (39,885 B gzip) loaded on first
file read, so it is not part of the initial payload; total JS+CSS
is 145,176 B gzip. Budget: 140 KB initial gzip, enforced by
`scripts/check-bundle.mjs`, which reports lazy bytes separately.

### Workflows

CI (Ubuntu + Windows: typecheck, tests, build, guards) and Pages
(validate → build → deploy as separate jobs). Every action's vendor,
link, and typical usage: [docs/workflows.md](docs/workflows.md).
Dependabot groups npm and GitHub Actions updates monthly.

## License

MIT. See [LICENSE](LICENSE).
