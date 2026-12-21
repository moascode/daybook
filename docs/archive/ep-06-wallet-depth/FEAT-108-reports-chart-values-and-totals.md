> **Status:** Archived · **Last verified:** 2026-12-21 · **Filed:** 2026-12-21 · **Shipped:** 2026-12-21 (PR #314, `v3.28.0`) · **Epic:** [EP-06](../../backlog/EP-06-wallet-depth/README.md)

# FEAT-108 — Reports: hover values, category totals and peaks

**What.** On Reports the user can read the actual figures behind the charts:

1. Hovering (tapping on a phone) Income vs spending shows month, income,
   spending and kept; Savings rate shows month and rate; a Category trends
   sparkline shows month and amount.
2. Category trends shows, per category, the **total** and the **peak** (amount
   and month) for the period picked at the top (3m / 6m / 12m / All), plus a
   totals row for all categories.

**Why now.** The owner hit this using the page: no amount on hover, and no max
or total for the chosen timeline.

**Notes from reading the code.**

- Category trends' "Average" is the 12-month baseline before the last complete
  month and ignores the period picker. `Change` compares against it, so keep it
  and label it "12-mo avg".
- Cash flow lists at most 6 months while its total covers the whole period.
  Left as is unless the owner wants every month listed.
- `.tip` in `src/styles/charts.css` is an unused tooltip style; no new package
  is needed.

**Out of scope.** New charts, drill-down to transactions, changing what
Average or Change compare against, any schema or API change.

**Shipped as.** `useChartTip.tsx`, `CategoryTrends.tsx`; spec `e2e/146-reports-values-totals.spec.ts`.
