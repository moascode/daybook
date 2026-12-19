> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-12-19 · **Epic:** [EP-05](README.md) · **Phase:** P2 · **Size:** L

# FEAT-076 — Sessions v2: hashed ids, real columns, idle and absolute expiry

**What.** D1 stores `SHA-256(session id)`, not the id. Sessions get real
columns — `user_id`, `created_at`, `last_seen_at`, `idle_expires_at`,
`absolute_expires_at`, `auth_method`, `credential_id`, `step_up_at`, a coarse
device label and the `request.cf` country. `last_seen_at` is written at most
hourly ([design §3.3](design.md#33-sessions),
[design §3.4](design.md#34-secrets-at-rest)).

**Why now.** A database read must not be a session hijack (threat T5). Every
later item (Security page, audit, step-up, passkeys) reads these columns.

**Decided (owner, 2026-11-29).**
- Lifetimes are **7 days idle, 30 days absolute**.
- `SESSION_SECRET` (current and previous key) is the HMAC key for FEAT-080's
  stateless passkey challenges, not a session-storage secret. Sessions are
  stored as plain `SHA-256(id)`, so this item needs no secret.

**Acceptance (e2e).**
- After login the stored row holds a hash that differs from the cookie value; presenting the hash as a cookie fails.
- A session past `idle_expires_at` or `absolute_expires_at` is rejected (test hook to move the clock), and the client shows the login.
- Two requests inside an hour write `last_seen_at` once.

**Depends on.** FEAT-075.
**Schema.** **Yes — additive migration. Needs owner sign-off on the exact columns (CLAUDE.md rule 3).**
**Packages.** None.

**Out of scope.** The Security page (FEAT-078).

**Still needed?** **Yes.**

**Shipped 2026-12-19.** `worker/session.ts`, migration `worker/migrations/0036_sessions_v2.sql`
(mirrored `server/migrations/0035_sessions_v2.sql`); spec `e2e/137-sessions-v2.spec.ts`
with DAYBOOK_TEST hooks `/api/test/sessions` and `/api/test/age-session`.
Owner signed off the columns 2026-12-19. Idle 7 days (slides, written at most
hourly together with `last_seen_at`), absolute 30 days. Change-password and
logout delete by `user_id` / hashed `sid`; login purges expired rows. The legacy
`sess`/`expire` columns remain (additive-only). **Release note:** the migration
deletes all existing sessions (they held raw ids), so both users sign in once.
Apply migrations before the Worker deploys (release.yml already does).
