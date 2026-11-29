> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P3 · **Size:** L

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
