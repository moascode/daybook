> **Status:** Shipped ([PR #309](https://github.com/moascode/daybook/pull/309)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-033 — Bulk action bar renders off-screen on long lists

**Expected.** Ticking a row shows the bulk bar at the bottom of the screen.

**Actual.** On lists over ~14 rows the bar sits below the viewport until you scroll to the end.

**Repro.** Wallet → Transactions with 15+ rows; tick two.

**Where.** The `rise` animation with `both` fill on `.content` (`src/styles/motion.css:110`) leaves it the containing block for the fixed bar (cause from a user test, code matches).

**Impact.** Blocks task.

**Still needed?** No — shipped in [PR #309](https://github.com/moascode/daybook/pull/309). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
