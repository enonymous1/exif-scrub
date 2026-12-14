# Changelog

## v0.2.0 — 2026-12-14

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

## v0.1.0 — 2026-12-13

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
