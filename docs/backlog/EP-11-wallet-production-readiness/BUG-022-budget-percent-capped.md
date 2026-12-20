> **Status:** Shipped ([PR #305](https://github.com/moascode/daybook/pull/305)) · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# BUG-022 — Budgets says "100% through the money" when overspent

**Expected.** The sentence shows the real percentage, matching the pace badge.

**Actual.** At 161% spent it reads "61% through the month and 100% through the money" next to "100 points ahead of pace".

**Repro.**

1. Set budgets and overspend their total.
2. Open Wallet → Budgets.

**Where.** `monthPct` in `src/modules/wallet/BudgetsPage.tsx` is capped with `Math.min(…, 100)`. Cap the bar width only, not the text.

**Impact.** Money figure.

**Still needed?** No — shipped in [PR #305](https://github.com/moascode/daybook/pull/305). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
