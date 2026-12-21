> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-12-19 · **Epic:** [EP-05](README.md) · **Phase:** P2 · **Size:** M

# FEAT-077 — `auth_events` audit log with 12-month purge

**Shipped 2026-12-19.** Migration `worker/migrations/0037_auth_events.sql` (mirrored
`server/migrations/0036_auth_events.sql`); `worker/lib/auth-events.ts`; spec
`e2e/138-auth-events.spec.ts` with DAYBOOK_TEST hooks `/api/test/auth-event`
and `/api/test/purge-auth-events`. Owner signed off the schema 2026-12-19. Written now:
`login` (login and signup) and `capture_token_minted`; other events are written
by the item that adds the feature. Fields: user, type, device label, country,
`created_at`. **No IP, user-agent, session id, password or token is stored.**
A failed audit write is `console.error`ed and never fails the login. The purge
(older than 365 days) rides the existing 08:10 MYT cron case, so no new cron.
Own events are readable at `GET /api/auth/events` (scoped to the session user).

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
