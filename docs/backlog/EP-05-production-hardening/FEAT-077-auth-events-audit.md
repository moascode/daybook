> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P2 · **Size:** M

# FEAT-077 — `auth_events` audit log with 12-month purge

**What.** An `auth_events` table recording login, passkey added/removed,
recovery code used, enrolment token used, session revoked, sign out everywhere,
capture token minted, and step-up — each with device label and country. A cron
purges rows older than 12 months ([design §3.8](design.md#38-audit-and-user-alerting)).

**Why now.** It is the record the alerts (FEAT-079) and the Security page read.
Events whose feature does not exist yet are written by that feature's item.

**Crons.** A new cron string needs its own `case` in `scheduled()` (CLAUDE.md §8); prefer folding the purge into an existing cron.

**Acceptance (e2e).**
- Login and capture-token minting each write one row with user, type, device label, country.
- The purge removes a row back-dated 13 months and keeps one at 11 (test hook invokes the cron handler).
- A user cannot read the other user's events.

**Depends on.** FEAT-076 (device label and country helpers).
**Schema.** **Yes — additive migration. Owner sign-off required (CLAUDE.md rule 3).**
**Packages.** None.

**Out of scope.** Alerting (FEAT-079).

**Still needed?** **Yes.**
