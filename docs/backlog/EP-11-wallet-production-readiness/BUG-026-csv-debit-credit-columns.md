> **Status:** Shipped ([PR #306](https://github.com/moascode/daybook/pull/306)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-026 — CSV import breaks on separate Debit and Credit columns

**Expected.** Each row lands with the right sign whether the file has one signed Amount column or separate Debit and Credit columns.

**Actual.** Only one amount column can be mapped. On a Maybank-style Debit/Credit file every debit imports as Income and every credit row is dropped, while the toast says "9 transactions imported". A test import left the balance RM7,293.02 short of the statement.

**Repro.** Import a CSV with headers Date,Description,Debit,Credit,Balance.

**Where.** `detectColumns` and `isNegative ? 'expense' : 'income'` in `src/lib/csv.ts` (checked in the code). The owner's monthly-settlement skill rewrites exports into one signed column first, which hides this.

**Impact.** Money figure.

**Still needed?** No — shipped in [PR #306](https://github.com/moascode/daybook/pull/306). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
