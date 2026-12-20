> **Status:** Shipped ([PR #307](https://github.com/moascode/daybook/pull/307)) · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# BUG-020 — Net worth history is zero before an account's creation date

**Expected.** History dated before the account record was created still counts towards past balances.

**Actual.** Reports showed "Net worth change +RM0.00, RM0.00 → RM0.00" over four months with real activity.

**Repro.**

1. Create an account with an opening balance today.
2. Add or import transactions dated in earlier months.
3. Open Wallet → Reports and read "Net worth change".

**Where.** `accountBalanceAsOf` in `src/modules/wallet/accounts/insights.ts` returns 0 when `asOfDate < account.createdAt`. It also feeds the Accounts net worth chart. Fix by using the earlier of creation date and first transaction date.

**Impact.** Money figure.

**Still needed?** No — shipped in [PR #307](https://github.com/moascode/daybook/pull/307). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
