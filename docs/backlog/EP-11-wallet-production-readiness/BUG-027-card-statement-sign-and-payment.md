> **Status:** Shipped ([PR #306](https://github.com/moascode/daybook/pull/306)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-027 — Card statement import gets signs wrong and counts card payments twice

**Expected.** Charges on a card are spending; the card payment is a transfer matched to the bank-side row.

**Actual.** CIMB charges defaulted to Income and the refund and payment to Expense, with no way to flip a file's sign. The payment could not be matched to the Maybank row, so December read "Money in RM1,055.32". A Touch n Go reload counted as income the same way.

**Repro.** Import a card CSV with positive charges and "-816.32 CR" payment; import the bank CSV with the matching payment.

**Where.** Unknown beyond `src/lib/csv.ts` sign rule. Seen in a user test.

**Impact.** Money figure.

**Still needed?** No — shipped in [PR #306](https://github.com/moascode/daybook/pull/306). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
