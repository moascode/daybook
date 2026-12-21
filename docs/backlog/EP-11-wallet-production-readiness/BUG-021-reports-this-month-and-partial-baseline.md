> **Status:** Shipped ([PR #307](https://github.com/moascode/daybook/pull/307)) · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# BUG-021 — Reports calls last month "this month" and trends from a partial first month

**Expected.** A figure for the last complete month is labelled with that month's name, and growth is not computed from a month with only partial data.

**Actual.** In December, November's savings rate is chipped "this month". With history starting late in August, the page says spending is "up 200.9%" and "the gap closes in about 3 months".

**Repro.**

1. Have history that starts part-way through a month, then three full months.
2. Open Wallet → Reports.

**Where.** `anchorMonth` in `src/modules/wallet/reports/insights.ts` is the previous month; `SavingsRateCard.tsx` and the "What changed" card label it "this month".

**Impact.** Money figure (misleading trend).

**Still needed?** No — shipped in [PR #307](https://github.com/moascode/daybook/pull/307). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
