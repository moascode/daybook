> **Status:** Open · **Filed:** 2026-12-19 · **Last verified:** 2026-12-19

# EP-11 — Wallet production readiness

**What.** The findings of a page-by-page product review of Wallet: figures that
are wrong or made up, then the gaps in daily use.

**Is this epic still worth doing?** Yes for the bugs. The features are each a
separate call.

**Order.** 1) BUG-018 to BUG-023. 2) FEAT-087, 088, 089. 3) FEAT-091, 092.
4) FEAT-093. The rest in any order. Login rate limiting, also needed before
calling the app production grade, stays in
[BUG-001](../EP-05-production-hardening/BUG-001-no-rate-limiting.md).

**Not reviewed.** Add and edit forms, CSV import, settle-up, a filled Inbox,
dark mode, accessibility, large data volumes.

## Items

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [BUG-018](BUG-018-own-share-counted-as-claim.md) | Bug | Your own share of a split counts as a claim to review | Yes — verified; the payer is told to review claims that do not exist |
| [BUG-019](BUG-019-split-rules-card-is-sample-data.md) | Bug | Shared "Split rules" card shows hardcoded sample data | Yes — it reads as real configuration |
| [BUG-020](BUG-020-net-worth-zero-before-account-created.md) | Bug | Net worth history is zero before an account's creation date | Yes — hits anyone who imports older statements into a new account |
| [BUG-021](BUG-021-reports-this-month-and-partial-baseline.md) | Bug | Reports calls last month "this month" and trends from a partial first month | Yes — both sentences are wrong on screen |
| [BUG-022](BUG-022-budget-percent-capped.md) | Bug | Budgets says "100% through the money" when overspent | Yes — a one-line cap contradicts the badge beside it |
| [BUG-023](BUG-023-goals-count-whole-balance.md) | Bug | Goals treat the whole account balance as saved | Yes — needs an owner call: per-goal amounts require a schema change |
| [FEAT-087](FEAT-087-reconcile-balance.md) | Feature | Reconcile an account to its real balance | Yes — the biggest gap; nothing catches drift |
| [FEAT-088](FEAT-088-confirm-variable-bills.md) | Feature | Confirm variable recurring bills before posting | Yes |
| [FEAT-089](FEAT-089-yearly-recurrence.md) | Feature | Yearly recurring bills | Yes — road tax and insurance cannot be entered |
| [FEAT-090](FEAT-090-overview-what-needs-me.md) | Feature | Overview: safe to spend and what needs you | Yes |
| [FEAT-091](FEAT-091-phone-transactions-first.md) | Feature | Phone: show transactions on the first screen | Yes |
| [FEAT-092](FEAT-092-review-queue.md) | Feature | One Review queue for imports and captures | Question it — Imports also holds batch history |
| [FEAT-093](FEAT-093-month-close.md) | Feature | Month close routine | Yes — the most distinctive idea for a two-person household |
| [FEAT-094](FEAT-094-credit-card-statement-pay.md) | Feature | Credit card: statement amount and Pay card | Yes |
| [FEAT-095](FEAT-095-budget-daily-allowance.md) | Feature | Budgets: amount left per day and move between budgets | Yes |
| [FEAT-096](FEAT-096-recurring-forecast.md) | Feature | Recurring: 30-day balance forecast and paid bills on the calendar | Yes |
| [FEAT-097](FEAT-097-reports-drill-through.md) | Feature | Reports: open the transactions behind a figure | Yes |
| [FEAT-098](FEAT-098-shared-one-settle-action.md) | Feature | Shared: one headline and one Settle button | Question it — the parts exist; this is layout |
| [FEAT-099](FEAT-099-receipt-attachments.md) | Feature | Attach a receipt to a transaction | Question it — needs file storage (R2), a new service |
| [FEAT-100](FEAT-100-tax-relief-summary.md) | Feature | Tax-relief tag and year-end total | Yes — small if built on existing tags |
