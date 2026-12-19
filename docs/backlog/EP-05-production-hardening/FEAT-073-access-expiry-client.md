> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-12-19 · **Epic:** [EP-05](README.md) · **Phase:** P1 · **Size:** S

# FEAT-073 — Client recovers when the Access session expires

**What.** When an API `fetch` gets a redirect or an opaque CORS failure
instead of JSON — what Cloudflare Access returns once its session has expired —
`src/lib/api.ts` detects it and offers a full reload into the Access login
instead of failing silently ([design §3.1](design.md#31-edge-gate-cloudflare-access), CLAUDE.md rule 10).

**Why now.** It must be live before the gate (FEAT-074) is switched on, or the
first expiry looks like a broken app. It is harmless without the gate, so it
ships first.

**Acceptance (e2e).**
- A stubbed API response that is a redirect or an opaque network failure shows a message with a reload action; it never renders as empty data.
- Ordinary network-offline still shows the existing offline state, not the Access prompt.

**Depends on.** None.
**Schema.** None.
**Packages.** None.

**Out of scope.** The gate itself (FEAT-074).

**Shipped:** `api.ts` opens requests with `redirect: 'manual'`; an opaque redirect or HTML body (or an online failure whose `/api/health` probe is bounced) raises `AccessExpiredBanner`. Spec: `e2e/142-access-expiry-client.spec.ts`.
