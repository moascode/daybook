> **Status:** Shipped ([PR #310](https://github.com/moascode/daybook/pull/310)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-029 — Resuming a recurring rule posts every missed charge; Post now duplicates imported bills

**Expected.** Resuming starts from the next future date; posting warns when the same bill already exists.

**Actual.** A weekly rule paused for 7 weeks posted 7 rows (RM280) on resume with no message. "Post now" on a bill already imported created a duplicate.

**Repro.** Pause a weekly rule, move past several due dates, resume.

**Where.** Resume does not move `next_due_date`; the sweep at `worker/routes/wallet.ts:3393` loops `while next <= today` (checked in the code).

**Impact.** Money figure.

**Still needed?** No — shipped in [PR #310](https://github.com/moascode/daybook/pull/310). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
