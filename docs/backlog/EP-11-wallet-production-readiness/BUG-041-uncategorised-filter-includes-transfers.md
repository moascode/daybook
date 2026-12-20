> **Status:** Shipped ([PR #316](https://github.com/moascode/daybook/pull/316)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-041 — The Uncategorised filter includes transfers

**Expected.** "Uncategorised" lists money that still needs a category: expenses and income with no category. Transfers are never categorised by design, so they never belong in it.

**Actual.** Filtering Transactions by Uncategorised, and opening the Uncategorised row from Reports (which links to `?category=__uncategorised__`), also returns every transfer. The server clause is `category_id IS NULL` with no type check (`worker/routes/wallet.ts`, `applyFilters`, around line 738).

**Repro.** Add a transfer between two accounts and an expense with no category. Filter Transactions by Uncategorised. Both rows appear.

**Where.** `worker/routes/wallet.ts` `applyFilters`, the `__uncategorised__` branch. Reports' own totals are not affected: `categorySpendByMonthMap` counts expenses only. The Reports drill-down is the path that reaches the list.

**Impact.** Wrong list, not a wrong total. It sends the user to "fix" rows that cannot take a category, and it inflates the "N uncategorised" count the list shows.

**Fix (proposed).** Make the uncategorised clause `category_id IS NULL AND type != 'transfer'`. Income and expenses without a category still match. Add an e2e spec: a transfer and an uncategorised expense exist, and the Uncategorised filter shows only the expense.

**Still needed?** Yes — small, and it corrects a wrong list the owner can see.
