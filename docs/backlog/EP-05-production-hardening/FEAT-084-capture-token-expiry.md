> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** — (§3.2, unphased) · **Size:** S

# FEAT-084 — Optional expiry on capture tokens

**What.** Capture tokens gain an optional expiry, set when minting and
enforced on `/api/capture/*` ([design §3.2](design.md#32-application-authentication-passkeys-only)). `capture_tokens` today has
`revoked_at` but no expiry.

The design assigns this no rollout phase; it stays unphased and ships early (decided 2026-11-29); it can ship any time.

**Acceptance (e2e).**
- A token minted with an expiry works before it and returns 401 after (test hook moves the clock); the Shortcut-facing error says the token expired.
- A token minted without one keeps working as today.

**Depends on.** None.
**Schema.** **Yes — additive (`expires_at`). Owner sign-off required (CLAUDE.md rule 3).**
**Packages.** None.

**Out of scope.** Step-up on minting (FEAT-081).

**Still needed?** Yes — small.
