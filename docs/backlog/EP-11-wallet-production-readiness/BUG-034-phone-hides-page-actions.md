> **Status:** Shipped ([PR #309](https://github.com/moascode/daybook/pull/309)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-034 — Phone hides page actions with no replacement

**Expected.** Every page action is reachable on a phone.

**Actual.** Below 680px `.page-actions` is hidden "replaced by the FAB", but the FAB has no Recurring, Budget or Goal entries. A phone cannot add a recurring rule, budget or goal, switch Month/Rolling 30d, or Month/Year on Overview.

**Repro.** Phone width, open Wallet → Recurring.

**Where.** `src/styles/layout.css:81` (checked in the code).

**Impact.** Blocks task.

**Still needed?** No — shipped in [PR #309](https://github.com/moascode/daybook/pull/309). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
