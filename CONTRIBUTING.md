# Contributing

Thanks for your interest. exif-scrub is a small, focused tool; the
bar for changes is that they keep its promises:

1. **Privacy is enforced, not promised.** No network calls, no
   analytics, no external assets. The CSP (`connect-src 'none'`) and
   `npm run check:site` must keep passing.
2. **Exports are lossless and verified.** Never re-encode image data.
   Any new export path must re-parse its output and prove removed
   fields are gone and pixel data is byte-identical.
3. **Honest format support.** If a format cannot be rewritten
   losslessly in the browser, it stays read-only and labeled as such.
4. **No real photos in the repo.** Fixtures and screenshots use the
   synthetic fictional sample only.

## Development

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
npm run check:site
npm run check:bundle
npm run screenshots
```

Pure logic belongs in framework-free modules under `src/lib/` with
unit tests. UI changes should keep axe at zero violations in both
themes on desktop and mobile (`npm run screenshots` checks this).
