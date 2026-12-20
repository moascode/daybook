> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-12-20 · **Epic:** [EP-05](README.md) · **Phase:** P3 · **Size:** L

# FEAT-080 — Passkey registration and login, alongside passwords

**What.** Discoverable-credential passkeys with `userVerification:
required`, attestation `none`, RP ID `daybook.moascode.workers.dev`. The server
checks origin, `rpIdHash`, UP and UV, a single-use challenge, and the sign count
only when non-zero. Challenges are stateless — HMAC-signed, five minutes, in a
`__Host-` cookie, keyed by `SESSION_SECRET` (current and previous key, so
rotation logs no one out) — so unauthenticated endpoints never write to D1. Per-IP rate
limits on the options and verify routes. The Security page lists passkeys
(synced or device-bound, name, last used), allows adding and removing, and warns
while a user has only one ([design §3.2](design.md#32-application-authentication-passkeys-only), [design §3.6](design.md#36-request-integrity-and-browser-hardening)). Passwords keep working.

**Why now.** Threat T2 (phishing), and it retires the PBKDF2 CPU vector.

**Decided (owner, 2026-11-29).**
- The packages are approved.
- Hardware security keys are **optional but suggested**: the one-passkey
  warning suggests one as the second passkey but accepts any passkey.

**Acceptance (e2e).**
Using Chromium's CDP virtual authenticator:
- Register a passkey from the Security page, sign out, sign in with it and no username.
- Rotating `SESSION_SECRET` to the previous-key slot keeps an in-flight challenge valid.
- A tampered origin, a replayed challenge, an expired challenge, and UV=false each fail with a visible error.
- A credential with a non-zero counter that goes backwards is rejected; a synced (counter 0) one is accepted.
- The one-passkey warning shows with one and clears with two.
- Adding a passkey writes an `auth_events` row and triggers the FEAT-079 alert.
- The N+1th options/verify request from one IP returns 429.

**Depends on.** FEAT-076, FEAT-077, FEAT-078, FEAT-079.
**Schema.** **Yes — additive (a passkeys table). Owner sign-off required (CLAUDE.md rule 3).**
**Packages.** **Yes — `@simplewebauthn/server` and `@simplewebauthn/browser`. Approved (owner, 2026-11-29)**; add them to `docs/reference/architecture.md`'s approved list in this item's PR.

**Out of scope.** Step-up (FEAT-081); removing passwords (FEAT-086).

**Still needed?** **Yes.**

**Shipped 2026-12-20.** Migration `worker/migrations/0039_passkeys.sql` (mirrored
`server/migrations/0038_passkeys.sql`): a `passkeys` table, signed off by the
owner 2026-12-19, with `@simplewebauthn/server` 14.2.1 and `/browser` 14.2.0.
Routes: `worker/routes/passkeys.ts` (own list, register, remove) and
`worker/routes/passkey-login.ts` (usernameless login). Decisions:

- **RP ID and origin come from the request host**, so one build serves
  `daybook.moascode.workers.dev` and `localhost`. Only that exact origin verifies.
- **Single use without D1 writes on the options routes.** The challenge cookie
  (`__Host-daybook_pk`, HMAC-sealed, 5 minutes, cleared on every verify attempt)
  carries no state. Replay of a consumed assertion is refused by a compare-and-swap
  on the single-use `consumed_challenges` id and the counter, written only after verification.
  `SESSION_SECRET_PREVIOUS` (optional) is the previous-key slot.
- **Rate limit:** new `PASSKEY_LIMITER` binding, 10 a minute per IP, each of
  options and verify keyed separately (README design question 8).
- **Login button reads "Use a passkey"**, not "Sign in with passkey": the specs
  find the submit button by the substring `Sign in`.
- Removing the last passkey is refused only when the user has no password; today
  every user has one. Removing a passkey does not end sessions it opened (shortcut).
- Passkey login writes a `login` event; add and remove write `passkey_added` and
  `passkey_removed`; adding also fires the FEAT-079 alert. CSP and
  Permissions-Policy already allow the flow (`script-src 'self'`; the client is bundled).

Spec `e2e/143-passkeys.spec.ts` (virtual authenticator). Key rotation is covered
there and in `worker/lib/passkey-challenge.test.ts`.
