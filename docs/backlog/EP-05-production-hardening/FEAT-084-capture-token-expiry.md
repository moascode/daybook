> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-12-19 · **Epic:** [EP-05](README.md) · **Phase:** — (§3.2, unphased) · **Size:** S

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

**Shipped 2026-12-19.** Migration `worker/migrations/0038_capture_token_expiry.sql`
(mirrored `server/migrations/0037_capture_token_expiry.sql`): nullable
`capture_tokens.expires_at`; NULL = never, so existing tokens are unchanged.
Owner signed off the column 2026-12-19. Mint takes optional `expiresInDays` (whole days,
1-365; else 400). `requireCaptureToken` answers an expired token 401 with a
distinct, actionable message; still no Origin check on `/api/capture/*`. UI:
"Expires after" select (Never / 30 / 90 / 365 days) and an Expired badge plus
guidance on the row. Spec `e2e/141-capture-token-expiry.spec.ts` ages the stored
expiry through `/api/test/expire-capture-token` (no sleeping).
