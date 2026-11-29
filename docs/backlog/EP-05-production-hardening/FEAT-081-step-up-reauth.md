> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P3 · **Size:** M

# FEAT-081 — Step-up re-authentication for sensitive operations

**What.** `requireRecentAuth(5 min)` middleware asks for a fresh passkey
assertion (updating `step_up_at`, keeping the session) before: adding or
removing a passkey, viewing or regenerating recovery codes, minting a capture
token, setting the Anthropic key, Sign out everywhere, data export, and deleting
an account or bulk delete ([design §3.5](design.md#35-step-up-re-authentication)).

**Why now.** A stolen session or XSS can then read but **cannot persist** — it
cannot add its own credential.

**Resolve before building (blocking).** What a password-only user (no passkey yet, during P3) sees on a guarded operation — see *Design questions* in the [epic README](README.md#design-questions).

**Acceptance (e2e).**
- Each listed operation, 6 minutes after login, returns a step-up challenge; after a virtual-authenticator assertion it succeeds without a new session.
- Within 5 minutes of a step-up it succeeds directly.
- Each step-up writes an `auth_events` row.

**Depends on.** FEAT-080, FEAT-076 (`step_up_at`).
**Schema.** None (column comes with FEAT-076).
**Packages.** None (reuses FEAT-080's).

**Out of scope.** Recovery codes (FEAT-082).

**Still needed?** **Yes.**
