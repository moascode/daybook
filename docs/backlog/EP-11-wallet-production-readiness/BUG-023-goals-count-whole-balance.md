> **Status:** Shipped ([PR #307](https://github.com/moascode/daybook/pull/307)) · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# BUG-023 — Goals treat the whole account balance as saved

**Expected.** A goal shows only money meant for it, and two goals never count the same ringgit.

**Actual.** A new RM12,000 goal linked to a savings account showed "100% funded" at once. Two goals on one account each count the full balance.

**Repro.**

1. Have an account with a balance above the target.
2. Create a goal linked to it.
3. Create a second goal on the same account.

**Where.** `goalSaved` in `src/modules/wallet/goals/projection.ts` returns the account balance clamped to the target. This is as originally specified, so it is a design flaw rather than a coding slip. Options: a set-aside amount per goal (schema change), or split the balance across goals in priority order (no schema change).

**Impact.** Money figure.

**Still needed?** No — shipped in [PR #307](https://github.com/moascode/daybook/pull/307). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
