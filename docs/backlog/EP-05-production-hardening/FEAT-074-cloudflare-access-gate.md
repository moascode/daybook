> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P1 · **Size:** M

# FEAT-074 — Cloudflare Access in front of the app, JWT validated

**What.** Cloudflare Access covers all of `daybook.moascode.workers.dev`,
allowing exactly the two users' emails. The Worker validates
`Cf-Access-Jwt-Assertion` (JWKS signature, `aud`, `exp`, email allow-list) on
every gate-protected request and fails closed. Bypass paths, each with its own
credential: `/api/capture/*` (bearer capture token) and `/api/health` or a CI
service token ([design §3.1](design.md#31-edge-gate-cloudflare-access)).

**Why now.** Removes threat T1 almost entirely — the main threat per the owner's
2026-11-29 decision.

**Verify before building (blocking — both, by the owner, in the Cloudflare
dashboard):**
1. Access can be enabled on the `workers.dev` hostname from this account
   (Worker → Settings → Domains & Routes).
2. The Access login completes **inside the standalone iOS home-screen PWA**, not
   in Safari's cookie jar. If it fails, this item is dropped and P2–P5 become the
   outer wall ([design §3.1](design.md#31-edge-gate-cloudflare-access)).

**Blocked on owner decision 4** (health bypass vs Access service token).

**Rollout order.** Enable the Access application before deploying the
validation, or the fail-closed check locks both users out.

**Acceptance (e2e).**
- With `DAYBOOK_TEST` set and a test JWKS, a request with no or an invalid assertion (bad signature, wrong `aud`, expired, unknown email) gets 403 before any route runs.
- A valid assertion for an allowed email reaches the route.
- `/api/capture/*` with a capture token works with no assertion; a session cookie there is still rejected (existing `77-capture-tokens.spec.ts`).
- The release smoke test still passes through the chosen health path.

**Depends on.** FEAT-073 (client expiry handling must be live first).
**Schema.** None.
**Packages.** None.

**Out of scope.** Configuring Access itself — owner dashboard work, recorded in `docs/guides/`.

**Still needed?** **Yes, if both verifications pass.**
