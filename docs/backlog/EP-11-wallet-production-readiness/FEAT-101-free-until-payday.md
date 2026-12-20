> **Status:** Open · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# FEAT-101 — Free until payday: one honest spending figure

**What.** Overview leads with one figure: money in spending accounts, minus bills due before next payday, minus the card statement owed, minus pot set-asides ([FEAT-102](FEAT-102-pots-and-sinking-funds.md)), minus what you owe your partner. Each line you subtract can be opened. It also shows the amount per day until payday. Payday comes from the recurring income rules (`recurring/insights.ts` already finds it), and falls back to month end when there are none.

**Why now.** "Safe to spend" covers only the featured account (`safeToSpend` in `dashboard/insights.ts`). It ignores card debt, money meant for goals and shared debts. So the one number a person opens the app for is wrong in both directions.

**Out of scope.** Forecasting everyday spend that has no rule behind it. Budget periods that run from payday to payday (a separate question).

**Still needed?** Yes — this is the main idea from the 2026-12-19 review. It takes in [FEAT-090](FEAT-090-overview-what-needs-me.md)'s safe-to-spend half, [FEAT-095](FEAT-095-budget-daily-allowance.md)'s amount per day, and [FEAT-096](FEAT-096-recurring-forecast.md)'s low point. It depends on [FEAT-094](FEAT-094-credit-card-statement-pay.md) for the statement figure, and decide those three alongside it.
