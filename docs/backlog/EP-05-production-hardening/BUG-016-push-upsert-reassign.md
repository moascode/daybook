> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Severity:** medium · **Phase:** P0 · **Size:** S

# BUG-016 — Push-subscription upsert can reassign another user's endpoint

**Expected.** Registering a push endpoint never changes who owns an endpoint
already registered by someone else.

**Actual.** `worker/routes/notifications.ts` upserts with
`ON CONFLICT (endpoint) DO UPDATE SET …`, which rewrites the row's `user_id` to
the caller. A user who submits the other's endpoint receives their notifications
from then on ([design §5](design.md#5-known-gaps-today-from-the-2026-11-29-review)).

**Repro.**
1. User A subscribes; note the endpoint.
2. As B, subscribe with A's endpoint.
3. The row now belongs to B; A's reminders and digests go to B's handler.

**Fix.** Make the conflict update a no-op (or a 409) unless the existing row is
the caller's.

**Acceptance (e2e).** As B, re-submitting A's endpoint leaves the row's owner as
A and returns a non-2xx or a no-op; A re-submitting their own endpoint still
updates its keys.

**Depends on.** None.
**Schema.** None. **Packages.** None.

**Shipped.** The conflict update only fires for the caller's own row; a foreign endpoint returns 409. `e2e/131-push-subscribe-no-reassign.spec.ts`.

**Still needed?** No (was: yes — becomes the alert channel in FEAT-079, so it must be trustworthy first.)
