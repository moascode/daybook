> **Status:** Shipped ([PR #305](https://github.com/moascode/daybook/pull/305)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-028 — Card usage uses the absolute balance, and card debt adds to total balance

**Expected.** An overpaid card shows 0% used; money owed on a card lowers total balance.

**Actual.** An overpaid card read "17% of RM8,000.00 limit". Entering a +500 opening balance (nothing says debt is negative) raised total balance.

**Repro.** Create a card with a limit and a positive opening balance.

**Where.** `Math.abs(balance)` in `src/modules/wallet/AccountCard.tsx:71` (checked in the code). Total-balance treatment seen in a user test.

**Impact.** Money figure.

**Still needed?** No — shipped in [PR #305](https://github.com/moascode/daybook/pull/305). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
