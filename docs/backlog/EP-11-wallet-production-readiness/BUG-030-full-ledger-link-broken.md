> **Status:** Shipped ([PR #305](https://github.com/moascode/daybook/pull/305)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-030 — Reports "Full ledger" opens an error page

**Expected.** The link opens the transaction list.

**Actual.** It goes to `/wallet/transactions`, which is not a route; the page shows "Something went wrong".

**Repro.** Wallet → Reports → Cash flow → Full ledger.

**Where.** `src/modules/wallet/reports/CashFlowTable.tsx:22` (checked in the code). Should be `/wallet`.

**Impact.** Cosmetic, but a dead end.

**Still needed?** No — shipped in [PR #305](https://github.com/moascode/daybook/pull/305). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
