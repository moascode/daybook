> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** — (§3.7, unphased) · **Size:** M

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

**Still needed?** **Yes** — the only control that scales to routes not yet written.
