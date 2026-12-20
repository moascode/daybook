> **Status:** Shipped ([PR #307](https://github.com/moascode/daybook/pull/307)) · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# BUG-024 — Refunds count as income

**Expected.** A refund lowers spending in the category it came back from. It does not raise income or the savings rate.

**Actual.** A refund can only be recorded as income. A RM300 Shopee refund raises "Money in" and the savings rate, while Shopping spend stays RM300 too high, both on the dashboard and against its budget.

**Repro.**
1. Record a RM300 expense in Shopping.
2. Type "refund 300 shopee" in the composer, or add it as income by hand.
3. Open Wallet → Overview, Budgets and Reports.

**Where.** `INCOME_KEYWORD_RE` in `src/modules/wallet/composer/parseComposerInput.ts` sends "refund" to income. `TransactionForm.tsx` only offers categories whose type matches the transaction's, so an income row cannot carry an expense category. One option that needs no schema change: allow an expense category on an income row and treat it as a refund, netting it against that category inside `countableAmount` (`src/hooks/useWallet.ts`). Every income and savings-rate figure would need to exclude it. Not verified on screen; found by reading the code.

**Impact.** Money figure.

**Still needed?** No — shipped in [PR #307](https://github.com/moascode/daybook/pull/307). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
