> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Severity:** high · **Phase:** P0 · **Size:** M

# BUG-014 — SPA document ships with no security headers and no CSP

**Expected.** The HTML document and static assets carry a strict CSP, HSTS,
`frame-ancestors 'none'`, COOP and a narrow `Permissions-Policy`
([design §3.6](design.md#36-request-integrity-and-browser-hardening)).

**Actual.** `wrangler.toml` `run_worker_first = ["/api/*", "/assets/*"]` means
`secureHeaders()` in `worker/index.ts` never sees `/` or any SPA route. The
document is served with no frame, HSTS or CSP header, and there is no CSP on any
response ([design §5](design.md#5-known-gaps-today-from-the-2026-11-29-review)).

**Repro.**
1. `curl -sI https://daybook.moascode.workers.dev/`
2. No `Content-Security-Policy`, `Strict-Transport-Security` or `X-Frame-Options` / `frame-ancestors`.

**Fix.** A `public/_headers` file with the design's target set, including the
`sha256-…` hash of the one inline theme script in `index.html`.

**Verify before building (blocking).** Load every module with the CSP applied
and read the console for violations. The design lists no `img-src` or
`style-src`, so `default-src 'self'` covers them: `blob:`/`data:` images and any
library that writes `style="…"` attributes (charts) may break. Resolve by
widening the CSP only as far as evidence requires, and record the reason
(decided (owner, 2026-11-29): start strict, widen on evidence).

**Acceptance (e2e).**
- `GET /` and a deep SPA route return the CSP, HSTS, COOP and `Permissions-Policy` headers with the design's values.
- The CSP hash matches the inline script actually in the built `index.html` (a spec that recomputes it, so editing the script without updating `_headers` fails CI).
- Visiting each module page produces zero `securitypolicyviolation` events.

**Depends on.** None.
**Schema.** None. **Packages.** None.

**Out of scope.** The Origin / Content-Type write check (FEAT-071).

**Shipped.** `public/_headers` (matches `/*`, so the document, every deep SPA route and the assets) sets the design's CSP with the `sha256` of the inline theme script, HSTS, `Cross-Origin-Opener-Policy: same-origin` and `Permissions-Policy`. `/api/*` keeps `secureHeaders()`. Spec: `e2e/134-security-headers.spec.ts` (headers on `/` and a deep route; recomputes the hash from `dist/index.html`; zero `securitypolicyviolation` events and no CSP console errors across login, wallet, tasks, day and settings routes in light and dark; a canary proves the collector fires).

**Violation sweep (2026-11-29, production build, headless Chromium).** None. No `img-src`/`style-src` widening was needed: React and the charts set styles through CSSOM, not `style=""` markup, and the only `blob:` use is an `<a href>` to the source photo plus `createImageBitmap`, neither of which `img-src` governs. **Widenings: none.** Re-open this section if a future feature adds a `blob:`/`data:` `<img>` or inline `<style>`. If the inline theme script changes, update the hash in `_headers` (the spec fails until you do).

**Still needed?** No (was: yes — no CSP means any XSS runs unbounded, threat T4).
