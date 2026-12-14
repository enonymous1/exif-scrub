# Changelog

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
