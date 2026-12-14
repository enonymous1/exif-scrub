# Security policy

exif-scrub is a static, client-side-only site: no backend, no accounts,
no uploads. The built page runs under a Content Security Policy with
`connect-src 'none'`, so it cannot open network connections at all.

## Reporting a vulnerability

Please report security issues privately via GitHub's private
vulnerability reporting on this repository (Security tab → "Report a
vulnerability") rather than opening a public issue. Reports about the
privacy claims are especially welcome — for example, any way the page
could exfiltrate a loaded photo, or any export that claims a field was
removed while leaving it in the file.

## Supported versions

Only the latest release on `main` is supported.
