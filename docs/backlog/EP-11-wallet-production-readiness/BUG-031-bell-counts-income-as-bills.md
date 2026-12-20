> **Status:** Shipped ([PR #305](https://github.com/moascode/daybook/pull/305)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-031 — Bell's "bills due soon" counts recurring income and names nothing

**Expected.** Only expense rules count, and the notice names them.

**Actual.** Salary counts as a bill due; the notice says "2 bills due soon" without which.

**Repro.** Have a recurring salary due within 7 days.

**Where.** `billsDue` in `worker/lib/notifications.ts` has no `type = 'expense'` filter (checked in the code).

**Impact.** Confusing.

**Still needed?** No — shipped in [PR #305](https://github.com/moascode/daybook/pull/305). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
