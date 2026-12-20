> **Status:** Shipped ([PR #307](https://github.com/moascode/daybook/pull/307)) · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# BUG-025 — Budget projection spreads one-off bills over the whole month

**Expected.** "Projected finish" extends only everyday spending to month end, and adds bills that land once (rent, insurance) once.

**Actual.** Everything spent so far is divided by the share of the month gone. On 19 December, RM2,988.81 spent projected to RM4,876.48, which is exactly 2,988.81 ÷ 19 × 31. A rent payment on the 1st is treated as if it happened every day. The same per-category pace marks a bills budget "Over pace" all month, from the day the bill is paid.

**Repro.**
1. Budget a category that holds a large bill paid early in the month, such as rent in Bills & Utilities.
2. Record the bill on the 1st and a little everyday spending after it.
3. Open Wallet → Budgets mid-month and read "Projected finish" and that category's status.

**Where.** `projected = totalSpent / elapsed` in `src/modules/wallet/BudgetsPage.tsx`, and the `statusElapsed` pace for each row. The recurring rules already say which charges are bills, and could be split out from the everyday spend before projecting.

**Impact.** Money figure: a wrong forecast, and alarms that never clear.

**Still needed?** No — shipped in [PR #307](https://github.com/moascode/daybook/pull/307). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
