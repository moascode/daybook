> **Status:** Open · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# FEAT-089 — Yearly recurring bills

**What.** Add a bill that repeats yearly, and see its monthly equivalent in the committed total.

**Why now.** Recurrence is only weekly or monthly (`RECURRING_FREQS` in `worker/routes/wallet.ts`).

**Out of scope.** Arbitrary intervals such as every 6 weeks. Check whether the column needs a migration before starting.

**Still needed?** Yes — road tax and insurance cannot be entered.
