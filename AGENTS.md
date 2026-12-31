# AGENTS.md

Client-side-only EXIF viewer/editor: Vite + React 19 + TypeScript strict,
plain CSS, no backend, router, or state library. Photos never leave the
browser; that claim is the product, and it is enforced, not promised.

## Commands

- Install: `npm ci` (Node >= 20.19)
- Dev: `npm run dev` · Preview build: `npm run preview`
- Test: `npm test` (Vitest) · Single file: `npx vitest run tests/<file>`
- Typecheck: `npm run typecheck` · Build: `npm run build`
- Site guards: `npm run check:site` (CSP) and `npm run check:bundle`
  (140 KB initial gzip budget) after a build
- Screenshots: `npm run screenshots` (Playwright device descriptors;
  manifest in `screenshots/`)

Done means: tests, typecheck, build, check:site, and check:bundle all
pass and are reported with real numbers. Never claim a gate passed
without running it. Source-text guard tests read files via
`readText` in `tests/helpers.ts` (line-ending normalized); a raw
utf8 `readFileSync` in a test breaks on a Windows CRLF checkout and
is guard-tested against. `.gitattributes` pins LF for text sources.

## Boundaries

Always:
- Keep CSP `connect-src 'none'`. Any change that adds a network request,
  external font/script, or analytics breaks the core claim: stop and ask.
- JPEG export must leave scan/pixel bytes untouched; verify by re-parsing
  the export and comparing pixel data, not by trusting the library.
- Fixtures and screenshots use fictional/sample photos only. Never commit
  a real photo or real metadata.
- Preserve the disclosed limitations in UI and README: MakerNote
  internal offsets may not line up after a rewrite. PNG is full
  since v0.6.6: eXIf rebuilt as bare TIFF before IDAT,
  text/XMP/tIME/iCCP and unknown ancillary chunks are per-field
  parents, kept chunks copy byte-for-byte. WebP is full since
  v0.6.7: EXIF rebuilt as bare TIFF, XMP/ICCP/unknown chunks are
  per-field parents kept byte-for-byte, VP8X flags track chunks
  emitted in both directions, simple VP8/VP8L files get a
  synthesized VP8X on Add (stated refusal when dimensions are
  unreadable), ANIM/ANMF/ALPH copy verbatim. GIF stays
  strip-only. AVIF is strip-only since v0.6.8 and HEIC/HEIF
  since v0.6.10: Exif/XMP/uri/iptc and thumbnail item extents
  zeroed in place via the lazy-loaded ISOBMFF module,
  size/offsets/image extents unchanged, auxiliary images and ICC
  kept and disclosed, sequences/fragmented/unknown structures
  downgrade per file. HEIC copy must keep disclosing that
  real-device Apple/Windows tolerance is unverified and Justin
  iOS/Android originals are still needed. Classic single-page
  TIFF is full since v0.6.11: lazy-loaded rebuild under a strict
  structural-tag whitelist, strip/tile extents and kept values
  byte-for-byte in the file's byte order, offsets remapped,
  unreferenced bytes dropped, Edit only exact. BigTIFF is
  detected, listed, and read-only; multi-page, SubIFD, DNG,
  old-style JPEG, and unwhitelisted image-directory tags
  downgrade per file with the reason. Never widen the whitelist
  to make a file pass; classify the tag honestly or refuse it.
  MP4/MOV video is strip-only since v0.6.12 and is not a photo
  format: no Formats card or timeline marker, the seven photo
  formats stay the catalog. The lazy video module zeroes
  mvhd/tkhd/mdhd dates and handler names in place and converts
  udta/meta/uuid/XMP/unknown top-level and movie-level boxes
  to free boxes of identical size; size, mdat bytes, and
  stco/co64 offsets never move, and verification proves diffs
  confined to neutralized ranges. Timed GPS/subtitle/chapter/
  timecode sample data is kept and disclosed, never counted
  as removed. Fragmented, encrypted, externally referenced,
  unknown-track-structure, and over-512 MB files are
  inspect-only with the reason. PDF is excluded entirely; do
  not add it without a fresh pick.
  Unknown EXIF tags are preserved byte-for-byte
  when kept (own raw-entry writer since v0.4.0); do not regress that.
- Stacked blocks in both views keep the 1.25rem column gap via the
  `.view-stack` wrapper; `[hidden]` must keep winning over it.

Ask first:
- Adding a dependency, a backend, or any upload path.
- Changing risk-tier defaults (Share-safe is the default preset) or the
  whitelisted editable fields.
- Raising the bundle budget instead of shrinking the bundle.

Never:
- Edit `dist/` or `node_modules/`; both are generated.
- Weaken CSP, axe, screenshot-manifest, layout, or bundle guards to go
  green.
- Commit secrets or `.env` files.

## Further context

- `README.md`: user-facing behavior and limitations; keep it truthful
  when behavior changes.
- `docs/workflows.md`: workflow/action vendors and usage; read before
  touching CI or Pages.
- `.github/workflows/`: Pages validate/build/deploy are separate jobs;
  keep them split.
