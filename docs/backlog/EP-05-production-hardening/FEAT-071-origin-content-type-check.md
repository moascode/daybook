> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P0 · **Size:** S

# FEAT-071 — Reject cross-origin and non-JSON writes

**What.** Middleware on `/api/*` that rejects any non-GET request whose
`Origin` is not the app's own, and any write that is not
`Content-Type: application/json`. With `SameSite` (FEAT-075) these are the three
independent CSRF layers in [design §3.6](design.md#36-request-integrity-and-browser-hardening); the JSON requirement forces a CORS
preflight from any foreign origin.

**Why now.** P0 in [design §6](design.md#6-rollout). Today only the session cookie's `SameSite`
setting stands between a foreign page and a write.

**Resolve before building (blocking).** Two cases the design does not state —
see *Design questions* in the [epic README](README.md#design-questions):
bodyless writes (`src/lib/api.ts` sends `Content-Type` only when there is a
body, so `DELETE` and bodyless `POST`s carry none) and requests with no `Origin`
at all (Shortcuts on `/api/capture/*`).

**Acceptance (e2e).**
- A `POST` with a foreign `Origin` returns 403 with a JSON error; the same request with the app's origin succeeds.
- A `POST`/`PUT`/`PATCH` with `Content-Type: text/plain` or a form type returns 415.
- Every existing write in the app still works (the suite stays green).
- `/api/capture/*` from a client with no `Origin` header (iOS Shortcuts) still works.

**Depends on.** None.
**Schema.** None.
**Packages.** None.

**Out of scope.** Session cookie changes (FEAT-075).

**Still needed?** **Yes** — cheap, and closes CSRF independently of the cookie.
