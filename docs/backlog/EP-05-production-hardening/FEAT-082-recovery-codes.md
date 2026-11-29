> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P4 · **Size:** M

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
