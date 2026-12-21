> **Status:** Open · **Filed:** 2026-12-19 · **Last verified:** 2026-12-19

# EP-11 — Wallet production readiness

**What.** The findings of a page-by-page product review of Wallet: figures that
are wrong or made up, then the gaps in daily use.

**Is this epic still worth doing?** Yes for the bugs. The features are each a
separate call.

**Order.** 1) BUG-018 to BUG-040, money figures and blocked tasks first. 2) FEAT-087, 088, 089. 3) FEAT-101, with
FEAT-094. 4) FEAT-093 and FEAT-103. 5) FEAT-102 once BUG-023 is decided, and
FEAT-104. 6) FEAT-091, 092. The rest in any order. Login rate limiting, also needed before
calling the app production grade, stays in
[BUG-001](../EP-05-production-hardening/BUG-001-no-rate-limiting.md).

**Second review, 2026-12-19.** An independent pass confirmed BUG-020, 021
and 023, FEAT-087 and FEAT-094, and added BUG-024, BUG-025 and FEAT-101 to
FEAT-104. Those four features turn the list into a direction: one honest
spending figure, pots, a monthly ritual that ends in a letter, and noticing
what is missing.

**Third review, 2026-12-20.** Five agents used Wallet as real users: forms, CSV
import, phone and dark mode, a couple sharing money, and a planner with 1,500
transactions. Added BUG-026 to BUG-040 and FEAT-105 to FEAT-107. Items marked
"checked in the code" were confirmed there; the rest were seen in a user test.
Dark mode passed on every Wallet page.

**Not reviewed.** Push and digest delivery, AI features with a key, account
deletion, file download.

## Items

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [BUG-018](BUG-018-own-share-counted-as-claim.md) | Bug | Your own share of a split counts as a claim to review | Shipped — [PR #308](https://github.com/moascode/daybook/pull/308) |
| [BUG-019](BUG-019-split-rules-card-is-sample-data.md) | Bug | Shared "Split rules" card shows hardcoded sample data | Shipped — [PR #305](https://github.com/moascode/daybook/pull/305) |
| [BUG-020](BUG-020-net-worth-zero-before-account-created.md) | Bug | Net worth history is zero before an account's creation date | Shipped — [PR #307](https://github.com/moascode/daybook/pull/307) |
| [BUG-021](BUG-021-reports-this-month-and-partial-baseline.md) | Bug | Reports calls last month "this month" and trends from a partial first month | Shipped — [PR #307](https://github.com/moascode/daybook/pull/307) |
| [BUG-022](BUG-022-budget-percent-capped.md) | Bug | Budgets says "100% through the money" when overspent | Shipped — [PR #305](https://github.com/moascode/daybook/pull/305) |
| [BUG-023](BUG-023-goals-count-whole-balance.md) | Bug | Goals treat the whole account balance as saved | Shipped — [PR #307](https://github.com/moascode/daybook/pull/307) |
| [BUG-024](BUG-024-refunds-count-as-income.md) | Bug | Refunds count as income | Shipped — [PR #307](https://github.com/moascode/daybook/pull/307) |
| [BUG-025](BUG-025-budget-projection-spreads-lump-bills.md) | Bug | Budget projection spreads one-off bills over the whole month | Shipped — [PR #307](https://github.com/moascode/daybook/pull/307) |
| [BUG-026](BUG-026-csv-debit-credit-columns.md) | Bug | CSV import breaks on separate Debit and Credit columns | Shipped — [PR #306](https://github.com/moascode/daybook/pull/306) |
| [BUG-027](BUG-027-card-statement-sign-and-payment.md) | Bug | Card statement import gets signs wrong and counts card payments twice | Shipped — [PR #306](https://github.com/moascode/daybook/pull/306) |
| [BUG-028](BUG-028-card-utilisation-abs.md) | Bug | Card usage uses the absolute balance, and card debt adds to total balance | Shipped — [PR #305](https://github.com/moascode/daybook/pull/305) |
| [BUG-029](BUG-029-recurring-resume-backposts.md) | Bug | Resuming a recurring rule posts every missed charge; Post now duplicates imported bills | Shipped — [PR #310](https://github.com/moascode/daybook/pull/310) |
| [BUG-030](BUG-030-full-ledger-link-broken.md) | Bug | Reports "Full ledger" opens an error page | Shipped — [PR #305](https://github.com/moascode/daybook/pull/305) |
| [BUG-031](BUG-031-bell-counts-income-as-bills.md) | Bug | Bell's "bills due soon" counts recurring income and names nothing | Shipped — [PR #305](https://github.com/moascode/daybook/pull/305) |
| [BUG-032](BUG-032-capture-rejects-refunds.md) | Bug | Phone capture rejects refunds and negative amounts | Shipped — [PR #310](https://github.com/moascode/daybook/pull/310) |
| [BUG-033](BUG-033-bulk-bar-offscreen.md) | Bug | Bulk action bar renders off-screen on long lists | Shipped — [PR #309](https://github.com/moascode/daybook/pull/309) |
| [BUG-034](BUG-034-phone-hides-page-actions.md) | Bug | Phone hides page actions with no replacement | Shipped — [PR #309](https://github.com/moascode/daybook/pull/309) |
| [BUG-035](BUG-035-phone-layout-overflow.md) | Bug | Budgets rows and Week rhythm overflow on phone | Shipped — [PR #309](https://github.com/moascode/daybook/pull/309) |
| [BUG-036](BUG-036-silent-filter-failure.md) | Bug | A failed fetch leaves a stale list with no error | Shipped — [PR #311](https://github.com/moascode/daybook/pull/311) |
| [BUG-037](BUG-037-partner-share-uncategorised.md) | Bug | A partner's share of shared spending is uncategorised and floods their ledger | Shipped — [PR #308](https://github.com/moascode/daybook/pull/308) |
| [BUG-038](BUG-038-shared-notifications-and-badges.md) | Bug | Shared badge never clears and the bell is silent on counter-offers and payments | Shipped — [PR #308](https://github.com/moascode/daybook/pull/308) |
| [BUG-039](BUG-039-csv-junk-rows-imported.md) | Bug | CSV import pre-ticks failed, invalid-date and total rows | Shipped — [PR #306](https://github.com/moascode/daybook/pull/306) |
| [BUG-040](BUG-040-rules-skip-manual-entries.md) | Bug | Merchant rules don't apply to hand-entered transactions | Shipped — [PR #310](https://github.com/moascode/daybook/pull/310) |
| [BUG-041](BUG-041-uncategorised-filter-includes-transfers.md) | Bug | The Uncategorised filter includes transfers | Shipped — [PR #316](https://github.com/moascode/daybook/pull/316) |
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
| [FEAT-101](FEAT-101-free-until-payday.md) | Feature | Free until payday: one honest spending figure | Yes — the main idea of the second review; takes in parts of FEAT-090/095/096 |
| [FEAT-102](FEAT-102-pots-and-sinking-funds.md) | Feature | Pots: money set aside for goals and yearly bills | Needs decision — the schema-change option for BUG-023 |
| [FEAT-103](FEAT-103-month-letter-and-year-review.md) | Feature | Month letter and year in review | Yes — no API spend; fix BUG-020/021/024 first |
| [FEAT-104](FEAT-104-notice-whats-missing.md) | Feature | Notice what's missing | Yes — cheap rule checks, includes the unshipped capture silence detector |
| [FEAT-105](FEAT-105-unsaved-changes-guard.md) | Feature | Warn before throwing away a typed transaction | Yes |
| [FEAT-106](FEAT-106-composer-local-parse.md) | Feature | Composer understands dates, accounts and income without AI | Yes — the app must stay fully usable with no key |
| [FEAT-107](FEAT-107-transactions-pagination.md) | Feature | Paginate transactions instead of fetching all | Yes — before history grows |
