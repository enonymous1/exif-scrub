# exif-scrub

[![CI](https://github.com/enonymous1/exif-scrub/actions/workflows/ci.yml/badge.svg)](https://github.com/enonymous1/exif-scrub/actions/workflows/ci.yml)
[![Pages](https://github.com/enonymous1/exif-scrub/actions/workflows/pages.yml/badge.svg)](https://github.com/enonymous1/exif-scrub/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Live site:** <https://enonymous1.github.io/exif-scrub/>

See what your photo reveals. Remove what it shouldn't.

Drop, pick, or paste a photo and exif-scrub shows its EXIF, GPS, XMP,
and IPTC metadata grouped by privacy risk, lets you choose what to
keep, edit a whitelisted set of fields, and export a cleaned copy.
**Nothing is uploaded**: the built page carries a Content Security
Policy of `connect-src 'none'`, so the browser itself blocks it from
opening any network connection. There is no backend, no analytics, no
external font or script.

| Tool, desktop (dark) | Tool, desktop (light) |
| --- | --- |
| ![Tool desktop dark](screenshots/desktop-dark.png) | ![Tool desktop light](screenshots/desktop-light.png) |

| Tool, mobile (dark) | Tool, mobile (light) |
| --- | --- |
| <img src="screenshots/mobile-dark.png" alt="Tool mobile dark" width="260"> | <img src="screenshots/mobile-light.png" alt="Tool mobile light" width="260"> |

| History, desktop (dark) | History, desktop (light) |
| --- | --- |
| ![History desktop dark](screenshots/history-desktop-dark.png) | ![History desktop light](screenshots/history-desktop-light.png) |

| History, mobile (dark) | History, mobile (light) |
| --- | --- |
| <img src="screenshots/history-mobile-dark.png" alt="History mobile dark" width="260"> | <img src="screenshots/history-mobile-light.png" alt="History mobile light" width="260"> |

Screenshots use the built-in fictional sample photo (drawn in the
browser, GPS at Null Island 0,0, serial `FICTIONAL-0001`) captured with
Playwright device descriptors (Desktop Chrome and Pixel 7, tool and
history views, dark and light, 8 shots). See
`screenshots/manifest.json` for device/viewport/DPR/touch/UA per shot.

## Background & history

The second view (`#/history`) is a sourced reference page: a timeline
from Exif 1.0 (1995) through Exif 3.1 (2026), including the GPS,
timezone, and UTF-8 gaps; a JPEG anatomy diagram tied to what the
Share-safe preset removes, an EXIF/IPTC/XMP/ICC/PNG-text/C2PA
comparison, what failed (MakerNote, stale thumbnails, Orientation,
forgeability), good uses, privacy concerns mapped to the presets, and
numbered primary sources (CIPA, IPTC, Adobe/ISO XMP, C2PA, W3C PNG,
ExifTool). Content lives as typed data in `src/lib/history.ts` with
guard tests for chronology, sourcing, and external-link safety.
Switching views never loses a loaded photo.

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
  scrolled off screen, and hides while it is visible.
- **Lossless export, then proof.** JPEG exports rebuild only the EXIF
  APP1 segment (via [piexifjs](https://github.com/hMatoba/piexifjs))
  and drop deselected XMP/IPTC/ICC/comment segments; the compressed
  image scan is copied byte for byte, never re-encoded. PNG/WebP
  exports remove metadata chunks the same way. After building the
  file, the tool re-parses it and reports removed fields confirmed
  gone, kept fields confirmed present, and whether pixel data is
  byte-identical. A JSON metadata report can be downloaded too.
- **Editing is whitelisted.** Any field can be removed; only Artist,
  Copyright, ImageDescription, Make, Model, Software, the three
  date/time fields, and GPS latitude/longitude can be edited (with
  validation), including adding them when absent. Arbitrary raw-tag
  editing is where file corruption lives, so it is not offered.

## Format support

| Format | View metadata | Edit / choose fields | Cleaned export |
| --- | --- | --- | --- |
| JPEG | Yes | Yes | Lossless, per-field |
| PNG | Yes | No | Strip all metadata chunks |
| WebP | Yes (EXIF chunk) | No | Strip EXIF/XMP chunks |
| HEIC / AVIF / TIFF | Yes | No | Read-only |

Reading uses [exifr](https://github.com/MikeKovarik/exifr) (EXIF, GPS,
XMP, IPTC, ICC, PNG text). exifr has no WebP parser, so the WebP EXIF
chunk's TIFF payload is extracted and parsed directly; WebP XMP chunk
contents are not parsed, only removed. HEIC/AVIF/TIFF are read-only
because browsers cannot rewrite them losslessly, and HEIC previews
depend on browser support. Pasted clipboard images are usually PNG
screenshots with little or no EXIF, so "no metadata found" is a
first-class result.

## Limitations

- **MakerNote offsets.** Keeping a manufacturer MakerNote while other
  EXIF fields change can invalidate its internal offsets. Share-safe
  removes it. *Edit only* with no edits preserves the entire EXIF
  segment byte-for-byte.
- **Unknown EXIF tags.** piexifjs silently drops tags it does not
  know when rewriting EXIF. exif-scrub detects them by walking the
  TIFF IFDs, lists them as medium-risk fields, and warns that they
  survive only if EXIF is left completely unchanged.
- **Segment-level XMP/IPTC/ICC.** Those blocks are kept or removed as
  a whole (their parsed fields are shown inside); individual XMP/IPTC
  fields cannot be edited.
- One photo at a time; batch/ZIP export is future work.

## Development

Requires Node >= 20.19. React 19 + TypeScript strict + Vite, plain CSS
custom properties, no router/state library/Tailwind. One palette
(Slate, neutral so photo colors pop) with the Light/Dark/Auto picker;
Auto is the default and follows the OS live.

```sh
npm ci
npm run dev          # next-available-port dev server
npm run typecheck
npm test             # 70 Vitest tests
npm run build
npm run check:site   # CSP + external-URL privacy guard on dist/
npm run check:bundle # bundle budget guard
npm run screenshots  # 8 device-descriptor shots + axe + export/view-switch checks
npm run fixtures     # regenerate synthetic test fixtures (needs Python + Pillow)
```

Pure logic (risk classification, presets, JPEG segment splice,
PNG/WebP chunk stripping, field model, hash routing, history content) lives in framework-free modules
under `src/lib/` and is unit-tested, including a round-trip test on
the synthetic fixture: parse → Share-safe strip → re-parse asserts
GPS/serial/artist gone, exposure kept, scan bytes identical. All
fixtures are synthetic with fictional values; no real photos or PII
are in this repo.

### Bundle

Initial JS+CSS measured at v0.3.4: 135,944 B gzip (React + exifr full
bundle + piexifjs dominate; the history page and v0.3.0 UI work stay
within budget, so no lazy chunk). Budget: 140 KB gzip, enforced by
`scripts/check-bundle.mjs`.

### Workflows

CI (Ubuntu + Windows: typecheck, tests, build, guards) and Pages
(validate → build → deploy as separate jobs). Every action's vendor,
link, and typical usage: [docs/workflows.md](docs/workflows.md).
Dependabot groups npm and GitHub Actions updates monthly.

## License

MIT. See [LICENSE](LICENSE).
