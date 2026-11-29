> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** — (§3.7, unphased) · **Size:** M

# FEAT-072 — CI spec: every route denies another user's records

**What.** One e2e spec that enumerates every route registered on the Hono
app and calls each as user B against user A's record ids. Any status other than
403 or 404 fails the build, so a new route that forgets its ownership check
cannot ship ([design §3.7](design.md#37-authorization)).

**Why now.** It guards threat T6 for every later phase, needs no schema and no
other item, and is cheapest to land before the P2–P4 routes arrive. The design
gives it no rollout phase; it ships right after P0 (decided (owner, 2026-11-29)).

**Acceptance (e2e).**
- The spec derives the route list from the app itself, not a hand-kept list, and fails if it finds zero routes.
- Every route returns 403/404 for B against A's ids; shared-in accounts (`visibleAccountIds`) are exercised as the allowed case, not reported as a leak.
- Deliberately removing an ownership check from one route makes the spec fail (checked once by hand, noted in the PR).

**Depends on.** None.
**Schema.** None.
**Packages.** None.

**Out of scope.** Fixing any leak the spec finds — each is filed as its own BUG.

**Shipped.** `e2e/135-authz-deny-by-default.spec.ts`. The route list is read from the app (`GET /api/test/routes`, behind the `DAYBOOK_TEST` gate in `worker/index.ts`). User X, a stranger, calls every cookie-guarded route against user A's real ids (accounts, transactions, splits, budgets, goals, recurring, rules, tasks, lists, templates, habits, imports, groups, invites, settlements, chains, capture tokens). A route that fits no bucket fails as "unclassified", so a new route cannot ship without an ownership decision. Shared-in accounts are the allowed case (X reads, cannot write or manage).

**Result (2026-11-29): no authorization hole found.** Three deliberate shapes are accepted rather than 403/404, each asserted to have no effect: (1) `DELETE` of accounts, budgets, goals, recurring rules, rules, habits and task templates answers an idempotent 204 when X owns nothing there, and the spec checks A's record survives; (2) `GET /categories/:id/usage`, `POST /tasks/reschedule`, `/transactions/splits/approve`, `/transactions/splits/status` and `/captures/dismiss` scope on `user_id` and answer 200 with a zero/empty body; (3) routes that take ids in the body (e.g. `POST /transactions` with A's account) accept any 4xx, since an unowned reference answers 400. AI routes are never called (CLAUDE.md rule 12).

**Mutation check (by hand, once).** Removing the `ownedList` check from `GET /task-lists/:id/shares` made the spec fail with `-> 200 (want 403/404)`; restored.

**Still needed?** No (was: yes — the only control that scales to routes not yet written).
