> **Status:** Open · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-030 — Reports "Full ledger" opens an error page

**Expected.** The link opens the transaction list.

**Actual.** It goes to `/wallet/transactions`, which is not a route; the page shows "Something went wrong".

**Repro.** Wallet → Reports → Cash flow → Full ledger.

**Where.** `src/modules/wallet/reports/CashFlowTable.tsx:22` (checked in the code). Should be `/wallet`.

**Impact.** Cosmetic, but a dead end.

**Still needed?** Yes — one-line fix.
