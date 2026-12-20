> **Status:** Shipped ([PR #308](https://github.com/moascode/daybook/pull/308)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-037 — A partner's share of shared spending is uncategorised and floods their ledger

**Expected.** The debtor's share lands in the payer's category and counts towards their budgets.

**Actual.** Partner 2's Overview read "Uncategorised RM733.20 100.0%" and "Top merchants: Settlement". Rows from a shared account appear as "-RM1,800.00 / your share RM0.00" and count in the "N payments" tile.

**Repro.** Share an account; partner 1 splits rent and groceries; open partner 2's Overview.

**Where.** Unknown (user test).

**Impact.** Money figure.

**Still needed?** No — shipped in [PR #308](https://github.com/moascode/daybook/pull/308). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
