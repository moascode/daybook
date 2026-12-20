> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-12-20 · **Epic:** [EP-05](README.md) · **Phase:** P4 · **Size:** M

# FEAT-082 — Recovery codes and enrolment-only sessions

**What.** Ten single-use recovery codes per user, stored as SHA-256. Viewing
or regenerating them needs step-up. Redeeming one grants a 10-minute
**enrolment-only** session that can register one passkey and nothing else.
Redemption is rate-limited per IP with a global daily cap that alerts when hit
([design §3.2](design.md#32-application-authentication-passkeys-only), [design §4](design.md#4-recovery-and-onboarding)).

**Decided (owner, 2026-11-29).** Redeeming a code **revokes every other session** for that user.

**Acceptance (e2e).**
- Generate codes behind step-up; redeem one signed out; the resulting session can register a passkey and gets 403 on every other route.
- A used code fails a second time; the session expires after 10 minutes.
- Redemption ends every other session of that user (their next request returns 401).
- Redemption writes an `auth_events` row and sends the FEAT-079 alert.
- The per-IP limit returns 429; the global cap blocks and alerts.

**Depends on.** FEAT-080, FEAT-081, FEAT-079.
**Schema.** **Yes — additive. Owner sign-off required (CLAUDE.md rule 3).**
**Packages.** None.

**Out of scope.** Break-glass (FEAT-083).

**Still needed?** **Yes** — without it, losing every passkey is losing the account.

**Shipped 2026-12-20.** Migration `worker/migrations/0041_recovery_codes.sql`
(mirrored `server/migrations/0040_recovery_codes.sql`): `recovery_codes` and
`recovery_attempts` (the global daily counter), signed off by the owner
2026-12-19/20. Routes: `worker/routes/recovery-codes.ts`; the enrolment allow-list is
`worker/lib/enrolment-scope.ts`. Decisions:

- **Codes:** 20 characters from a 32-letter alphabet (no 0/1/I/O), so 100 bits,
  shown as `XXXXX-XXXXX-XXXXX-XXXXX`. Stored as SHA-256 only. The equality runs on the
  hash inside one SQL statement (no secret prefix is compared in JS), so there is no
  timing oracle and no separate constant-time compare to get wrong.
- **Single use:** `UPDATE … SET used_at = ? WHERE code_hash = ? AND used_at IS NULL
  RETURNING user_id`. Whoever finds the code unspent spends it.
- **Redeem asks for the code only**, never a username, and every failure (malformed,
  unknown, spent) is the same 401 and body. Regenerating replaces the whole set in one batch.
- **Enrolment-only is enforced in `readSession`**, the one place every authenticated
  route reads the session, against an allow-list (`GET /auth/me`, `POST /auth/logout`,
  passkey register options and verify). Anything else is 403 `enrolment_only`, and the
  app switches to the "Add a passkey" screen. It is a thrown error, so no handler can
  forget it. `requireRecentAuth` is waived for these sessions on the allow-list only.
- **One registration upgrades it:** a successful passkey registration swaps the
  10-minute session for a normal passkey session (design 4, step 2) and the client
  reloads onto Settings → Security with a prompt to generate a fresh set.
- **Limits:** per IP through `PASSKEY_LIMITER` (route `recovery`, 10 a minute); plus a
  global 50 attempts per Malaysian day, counted on every attempt. Crossing it returns
  429 for everyone, writes `recovery_cap_hit` for each user and pushes both once.
  The trade-off is accepted: a spray can pause recovery for a day, which is why the
  alert exists.
- **Events:** `recovery_codes_generated`, `recovery_code_used`, `recovery_cap_hit`; the
  first two also fire the FEAT-079 alert. Using a code deletes every other session of
  that user (owner decision 2).
- Viewing: codes cannot be viewed after generation (hashes only), so "view needs step-up"
  collapses to generate/regenerate needing step-up; the status route returns counts only.
- Shortcut: `recovery_attempts` keeps one row per day and is not purged.

Spec `e2e/145-recovery-codes.spec.ts`. No owner action needed after deploy; the
migration applies on release.
