> **Status:** Live · **Last verified:** 2026-12-21

# Backlog

Everything wanted but not yet built: features, bugs, and ideas still being
thought about — together with the design thinking behind them. Work that
shipped lives in [../archive/](../archive/); once something ships, its e2e spec
and its code describe it better than any document here could.

**One folder per epic, and the folder owns its items.**

```
docs/backlog/
├── README.md                          ← this index
├── EP-06-wallet-depth/
│   ├── README.md                      ← the epic
│   ├── FEAT-015-accounts-composition.md
│   ├── FEAT-018-budgets-suggestions.md
│   └── …
└── EP-08-trips-module/
    ├── README.md
    └── …
```

The folder *is* the epic membership — an item cannot drift away from its epic
the way a metadata field can, and opening an epic folder on GitHub renders its
`README.md` with every item sitting underneath. This file stays the index so
`CLAUDE.md` can point at one path instead of carrying a backlog.

---

## Epics

An epic is a body of work too big to be one PR. It owns items; reviewing an
epic means asking two questions — *is the epic still worth doing?* and *is
every item under it still needed?* Both are answered in the epic's own file.

| ID | Epic | Items | Status |
|---|---|---|---|
| [EP-01](EP-01-business-module/README.md) | Business module | 5 | **Needs decision** |
| [EP-03](EP-03-consistency-remainder/README.md) | Consistency remainder | 4 | Open |
| [EP-04](EP-04-money-figure-correctness/README.md) | Money-figure correctness | 2 | Open |
| [EP-05](EP-05-production-hardening/README.md) | Production hardening | 22 | Open |
| [EP-06](EP-06-wallet-depth/README.md) | Wallet depth | 3 | Open |
| [EP-07](EP-07-tasks-depth/README.md) | Tasks depth | 2 | Open |
| [EP-08](EP-08-trips-module/README.md) | Trips module | 8 | **Needs decision** |
| [EP-09](EP-09-day-module/README.md) | Day module | 6 | Open |
| [EP-10](EP-10-cross-cutting/README.md) | Cross-cutting | 4 | Open |
| [EP-11](EP-11-wallet-production-readiness/README.md) | Wallet production readiness | 45 | Open |

## Items, by epic

Every item belongs to an epic. There are no standalone items — an item with no
epic has nowhere its continued relevance gets reviewed, which is the question
this backlog exists to answer.

### [EP-01](EP-01-business-module/README.md) — Business module

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [FEAT-001](EP-01-business-module/FEAT-001-business-foundation.md) | Feature | Business schema + routes foundation | Only if EP-01 proceeds |
| [FEAT-002](EP-01-business-module/FEAT-002-invoice-editor.md) | Feature | Invoice editor with live preview and print | **The high-value piece** — the only part Wallet cannot express today |
| [FEAT-003](EP-01-business-module/FEAT-003-customers-products.md) | Feature | Customers and products CRUD | Only if EP-01 proceeds |
| [FEAT-004](EP-01-business-module/FEAT-004-purchases-sales.md) | Feature | Purchases and sales ledgers | ⚠️ Question first — overlaps Wallet transactions |
| [FEAT-005](EP-01-business-module/FEAT-005-business-dashboard.md) | Feature | Business summary dashboard | ⚠️ Question first — overlaps the Wallet dashboard |

### [EP-03](EP-03-consistency-remainder/README.md) — Consistency remainder

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [FEAT-011](EP-03-consistency-remainder/FEAT-011-non-mutating-fetch.md) | Feature | Non-mutating `fetchTransactions` variant | Yes |
| [FEAT-012](EP-03-consistency-remainder/FEAT-012-batch-delete-transactions.md) | Feature | Batch `DELETE /transactions` endpoint | Yes |
| [FEAT-013](EP-03-consistency-remainder/FEAT-013-centralise-date-formatting.md) | Feature | Centralise `formatDisplayDate` | Yes — 15+ inline copies |
| [FEAT-014](EP-03-consistency-remainder/FEAT-014-fold-split-dialog.md) | Feature | Fold `SplitDialog` into the bulk split path | Question it — it may be earning its place |

### [EP-04](EP-04-money-figure-correctness/README.md) — Money-figure correctness

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [BUG-002](EP-04-money-figure-correctness/BUG-002-impossible-calendar-dates.md) | Bug | ISO date validation accepts impossible calendar dates | Fixed — branch `fix/bug-002-iso-validation` |
| [BUG-003](EP-04-money-figure-correctness/BUG-003-day-header-split-totals.md) | Bug | Transaction-list day headers may double-count splits | **Yes** — first step is confirming it is real |

### [EP-05](EP-05-production-hardening/README.md) — Production hardening

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [BUG-001](EP-05-production-hardening/BUG-001-no-rate-limiting.md) | Bug | No rate limiting on the public URL | **Shipped** — per-IP login limit (10/min) |
| [BUG-014](EP-05-production-hardening/BUG-014-spa-no-security-headers.md) | Bug | SPA document ships with no security headers and no CSP | **Shipped** — `public/_headers` CSP, HSTS, COOP |
| [BUG-015](EP-05-production-hardening/BUG-015-self-settle-routes.md) | Bug | Debtor can mark their own split settled or unsettled | **Shipped** — routes removed |
| [BUG-016](EP-05-production-hardening/BUG-016-push-upsert-reassign.md) | Bug | Push-subscription upsert can reassign another user's endpoint | **Shipped** — foreign endpoint now 409 |
| [BUG-017](EP-05-production-hardening/BUG-017-actions-pinned-by-tag.md) | Bug | GitHub Actions pinned by tag in jobs holding Cloudflare credentials | **Shipped** — pinned to SHAs, gated in flow-checks |
| [FEAT-071](EP-05-production-hardening/FEAT-071-origin-content-type-check.md) | Feature | Reject cross-origin and non-JSON writes | **Shipped** — Origin and JSON checks on writes |
| [FEAT-072](EP-05-production-hardening/FEAT-072-deny-by-default-authz-spec.md) | Feature | CI spec: every route denies another user's records | **Shipped** — `e2e/135`, route list read from the app |
| [FEAT-073](EP-05-production-hardening/FEAT-073-access-expiry-client.md) | Feature | Client recovers when the Access session expires | **Shipped** — P1, `e2e/142` |
| [FEAT-074](EP-05-production-hardening/FEAT-074-cloudflare-access-gate.md) | Feature | Cloudflare Access in front of the app, JWT validated | **Yes, if both §3.1 checks pass** — P1 |
| [FEAT-075](EP-05-production-hardening/FEAT-075-session-cookie-hardening.md) | Feature | Session cookie: `__Host-` prefix and `SameSite=Strict` | **Shipped** — P2 |
| [FEAT-076](EP-05-production-hardening/FEAT-076-sessions-v2-storage.md) | Feature | Sessions v2: hashed ids, real columns, idle and absolute expiry | **Shipped** — P2 |
| [FEAT-077](EP-05-production-hardening/FEAT-077-auth-events-audit.md) | Feature | `auth_events` audit log with 12-month purge | **Shipped** — P2 |
| [FEAT-078](EP-05-production-hardening/FEAT-078-security-page-sessions.md) | Feature | Settings → Security: session list, revoke, sign out everywhere | **Shipped** — P2 |
| [FEAT-079](EP-05-production-hardening/FEAT-079-high-risk-push-alerts.md) | Feature | Push alerts for high-risk auth events | **Shipped** — P2 |
| [FEAT-080](EP-05-production-hardening/FEAT-080-passkeys.md) | Feature | Passkey registration and login, alongside passwords | **Shipped** — P3 |
| [FEAT-081](EP-05-production-hardening/FEAT-081-step-up-reauth.md) | Feature | Step-up re-authentication for sensitive operations | **Shipped** — P3 |
| [FEAT-082](EP-05-production-hardening/FEAT-082-recovery-codes.md) | Feature | Recovery codes and enrolment-only sessions | **Shipped** — P4 |
| [FEAT-083](EP-05-production-hardening/FEAT-083-break-glass-enrolment.md) | Feature | Break-glass enrolment workflow | **Yes** — P4, schema |
| [FEAT-084](EP-05-production-hardening/FEAT-084-capture-token-expiry.md) | Feature | Optional expiry on capture tokens | **Shipped** — unphased |
| [FEAT-085](EP-05-production-hardening/FEAT-085-anthropic-key-encryption.md) | Feature | Encrypt the Anthropic key at rest | Yes — unphased |
| [FEAT-086](EP-05-production-hardening/FEAT-086-remove-passwords.md) | Feature | Remove password login | **Yes** — P5, last |
| [BUG-004](EP-05-production-hardening/BUG-004-e2e-account-residue.md) | Bug | 273 `e2e_*` accounts pollute the retired Mac's database | Consider dropping — the live D1 database is clean |

### [EP-06](EP-06-wallet-depth/README.md) — Wallet depth

FEAT-015 through FEAT-023 and FEAT-063 through FEAT-070 have all
shipped — see the epic's own
[Shipped table](EP-06-wallet-depth/README.md#shipped) for how each one landed.

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [FEAT-024](EP-06-wallet-depth/FEAT-024-shared-minimum-transfers.md) | Feature | Shared: group-wide minimum-transfer set | Yes — R9. Touches settlement maths — see the §3 CAS trap before starting. |
| [FEAT-025](EP-06-wallet-depth/FEAT-025-shared-split-rules.md) | Feature | Shared: split rules with staleness | Yes — R9, unstarted |
| [FEAT-108](EP-06-wallet-depth/FEAT-108-reports-chart-values-and-totals.md) | Feature | Reports: hover values, category totals and peaks | Yes — owner hit it using the page |

### [EP-07](EP-07-tasks-depth/README.md) — Tasks depth

17 of 19 items shipped 2026-09-18 through 2026-09-21 — see the epic's own
[Shipped table](EP-07-tasks-depth/README.md#shipped) and their archived item
files.

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [BUG-013](EP-07-tasks-depth/BUG-013-task-row-grid-not-structurally-fixed.md) | Bug | `.task`'s fixed-column grid doesn't fit `TaskListRow`'s variable children | Fixed — PR #235 |
| [FEAT-031](EP-07-tasks-depth/FEAT-031-tasks-worth-knowing.md) | Feature | Tasks: "Worth knowing" insight engine | Narrowed and folded into FEAT-054, 2026-09-22 |
| [FEAT-062](EP-07-tasks-depth/FEAT-062-tasks-list-detail-design-adoption.md) | Feature | Tasks: List detail page exact design adoption | Yes — composer, real Recurring/Wallet band stats, wallet chips + assignees in List view, 2026-10-03 |

### [EP-08](EP-08-trips-module/README.md) — Trips module

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [FEAT-033](EP-08-trips-module/FEAT-033-trips-schema.md) | Feature | Trips: schema and `trip_id` threading | Yes — R12, the foundation |
| [FEAT-034](EP-08-trips-module/FEAT-034-trip-chips.md) | Feature | Trips: trip chips in Wallet, Tasks and Day | Yes — R12. Depends on FEAT-033. |
| [FEAT-035](EP-08-trips-module/FEAT-035-trips-burndown.md) | Feature | Trips: list, trip page and burn-down | Yes — R12, unstarted |
| [FEAT-036](EP-08-trips-module/FEAT-036-trips-itinerary.md) | Feature | Trips: itinerary with estimate/actual grammar | Yes — R13, unstarted |
| [FEAT-037](EP-08-trips-module/FEAT-037-trips-prep.md) | Feature | Trips: phase-aware prep readiness | Yes — R13, unstarted |
| [FEAT-038](EP-08-trips-module/FEAT-038-trips-bookings-packing.md) | Feature | Trips: bookings, wishlist and packing | Yes — R13, unstarted |
| [FEAT-039](EP-08-trips-module/FEAT-039-trips-trip-mode.md) | Feature | Trips: trip mode | Yes — R14, unstarted |
| [FEAT-040](EP-08-trips-module/FEAT-040-trips-multi-currency.md) | Feature | Trips: multi-currency | Yes, but **a one-way door.** It touches every money surface in the app and the release plan flags it as likely to overrun. Split it before starting. |

### [EP-09](EP-09-day-module/README.md) — Day module

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [FEAT-041](EP-09-day-module/FEAT-041-day-hour-ribbon.md) | Feature | Day: real time-of-day and the hour ribbon | Yes — R15, the foundation for EP-09 |
| [FEAT-042](EP-09-day-module/FEAT-042-day-notes.md) | Feature | Day: notes as timeline entries | Yes — R15, unstarted |
| [FEAT-043](EP-09-day-module/FEAT-043-day-composer.md) | Feature | Day: composer writing to either module | Yes — R15, unstarted |
| [FEAT-044](EP-09-day-module/FEAT-044-day-close-the-day.md) | Feature | Day: Close the day | Yes — R16, the payoff |
| [FEAT-045](EP-09-day-module/FEAT-045-day-usual-and-on-this-day.md) | Feature | Day: Against your usual, and On this day | Yes — R16, unstarted |
| [FEAT-046](EP-09-day-module/FEAT-046-day-month-grid.md) | Feature | Day: month grid, This week, Calendar, Weekly review | Yes — R16, unstarted |

### [EP-10](EP-10-cross-cutting/README.md) — Cross-cutting

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [FEAT-047](EP-10-cross-cutting/FEAT-047-command-palette.md) | Feature | Command palette (⌘K) | Yes — and it is the most visible unfinished thing in the app |
| [FEAT-048](EP-10-cross-cutting/FEAT-048-page-states.md) | Feature | Empty, loading and error states for every page | Yes — rule 10 makes this non-optional |
| [FEAT-049](EP-10-cross-cutting/FEAT-049-density-toggle.md) | Feature | Density toggle | Question it — nobody has asked for it |
| [FEAT-050](EP-10-cross-cutting/FEAT-050-number-formatting-rules.md) | Feature | Number-formatting rules (D-9) | Yes — but resolve D-9 first |

### [EP-11](EP-11-wallet-production-readiness/README.md) — Wallet production readiness

| ID | Type | Title | Still needed? |
|---|---|---|---|
| [BUG-018](EP-11-wallet-production-readiness/BUG-018-own-share-counted-as-claim.md) | Bug | Your own share of a split counts as a claim to review | Shipped — [PR #308](https://github.com/moascode/daybook/pull/308) |
| [BUG-019](EP-11-wallet-production-readiness/BUG-019-split-rules-card-is-sample-data.md) | Bug | Shared "Split rules" card shows hardcoded sample data | Shipped — [PR #305](https://github.com/moascode/daybook/pull/305) |
| [BUG-020](EP-11-wallet-production-readiness/BUG-020-net-worth-zero-before-account-created.md) | Bug | Net worth history is zero before an account's creation date | Shipped — [PR #307](https://github.com/moascode/daybook/pull/307) |
| [BUG-021](EP-11-wallet-production-readiness/BUG-021-reports-this-month-and-partial-baseline.md) | Bug | Reports calls last month "this month" and trends from a partial first month | Shipped — [PR #307](https://github.com/moascode/daybook/pull/307) |
| [BUG-022](EP-11-wallet-production-readiness/BUG-022-budget-percent-capped.md) | Bug | Budgets says "100% through the money" when overspent | Shipped — [PR #305](https://github.com/moascode/daybook/pull/305) |
| [BUG-023](EP-11-wallet-production-readiness/BUG-023-goals-count-whole-balance.md) | Bug | Goals treat the whole account balance as saved | Shipped — [PR #307](https://github.com/moascode/daybook/pull/307) |
| [BUG-024](EP-11-wallet-production-readiness/BUG-024-refunds-count-as-income.md) | Bug | Refunds count as income | Shipped — [PR #307](https://github.com/moascode/daybook/pull/307) |
| [BUG-025](EP-11-wallet-production-readiness/BUG-025-budget-projection-spreads-lump-bills.md) | Bug | Budget projection spreads one-off bills over the whole month | Shipped — [PR #307](https://github.com/moascode/daybook/pull/307) |
| [BUG-026](EP-11-wallet-production-readiness/BUG-026-csv-debit-credit-columns.md) | Bug | CSV import breaks on separate Debit and Credit columns | Shipped — [PR #306](https://github.com/moascode/daybook/pull/306) |
| [BUG-027](EP-11-wallet-production-readiness/BUG-027-card-statement-sign-and-payment.md) | Bug | Card statement import gets signs wrong and counts card payments twice | Shipped — [PR #306](https://github.com/moascode/daybook/pull/306) |
| [BUG-028](EP-11-wallet-production-readiness/BUG-028-card-utilisation-abs.md) | Bug | Card usage uses the absolute balance, and card debt adds to total balance | Shipped — [PR #305](https://github.com/moascode/daybook/pull/305) |
| [BUG-029](EP-11-wallet-production-readiness/BUG-029-recurring-resume-backposts.md) | Bug | Resuming a recurring rule posts every missed charge; Post now duplicates imported bills | Shipped — [PR #310](https://github.com/moascode/daybook/pull/310) |
| [BUG-030](EP-11-wallet-production-readiness/BUG-030-full-ledger-link-broken.md) | Bug | Reports "Full ledger" opens an error page | Shipped — [PR #305](https://github.com/moascode/daybook/pull/305) |
| [BUG-031](EP-11-wallet-production-readiness/BUG-031-bell-counts-income-as-bills.md) | Bug | Bell's "bills due soon" counts recurring income and names nothing | Shipped — [PR #305](https://github.com/moascode/daybook/pull/305) |
| [BUG-032](EP-11-wallet-production-readiness/BUG-032-capture-rejects-refunds.md) | Bug | Phone capture rejects refunds and negative amounts | Shipped — [PR #310](https://github.com/moascode/daybook/pull/310) |
| [BUG-033](EP-11-wallet-production-readiness/BUG-033-bulk-bar-offscreen.md) | Bug | Bulk action bar renders off-screen on long lists | Shipped — [PR #309](https://github.com/moascode/daybook/pull/309) |
| [BUG-034](EP-11-wallet-production-readiness/BUG-034-phone-hides-page-actions.md) | Bug | Phone hides page actions with no replacement | Shipped — [PR #309](https://github.com/moascode/daybook/pull/309) |
| [BUG-035](EP-11-wallet-production-readiness/BUG-035-phone-layout-overflow.md) | Bug | Budgets rows and Week rhythm overflow on phone | Shipped — [PR #309](https://github.com/moascode/daybook/pull/309) |
| [BUG-036](EP-11-wallet-production-readiness/BUG-036-silent-filter-failure.md) | Bug | A failed fetch leaves a stale list with no error | Shipped — [PR #311](https://github.com/moascode/daybook/pull/311) |
| [BUG-037](EP-11-wallet-production-readiness/BUG-037-partner-share-uncategorised.md) | Bug | A partner's share of shared spending is uncategorised and floods their ledger | Shipped — [PR #308](https://github.com/moascode/daybook/pull/308) |
| [BUG-038](EP-11-wallet-production-readiness/BUG-038-shared-notifications-and-badges.md) | Bug | Shared badge never clears and the bell is silent on counter-offers and payments | Shipped — [PR #308](https://github.com/moascode/daybook/pull/308) |
| [BUG-039](EP-11-wallet-production-readiness/BUG-039-csv-junk-rows-imported.md) | Bug | CSV import pre-ticks failed, invalid-date and total rows | Shipped — [PR #306](https://github.com/moascode/daybook/pull/306) |
| [BUG-040](EP-11-wallet-production-readiness/BUG-040-rules-skip-manual-entries.md) | Bug | Merchant rules don't apply to hand-entered transactions | Shipped — [PR #310](https://github.com/moascode/daybook/pull/310) |
| [BUG-041](EP-11-wallet-production-readiness/BUG-041-uncategorised-filter-includes-transfers.md) | Bug | The Uncategorised filter includes transfers | Shipped — [PR #316](https://github.com/moascode/daybook/pull/316) |
| [FEAT-087](EP-11-wallet-production-readiness/FEAT-087-reconcile-balance.md) | Feature | Reconcile an account to its real balance | Yes — the biggest gap; nothing catches drift |
| [FEAT-088](EP-11-wallet-production-readiness/FEAT-088-confirm-variable-bills.md) | Feature | Confirm variable recurring bills before posting | Yes |
| [FEAT-089](EP-11-wallet-production-readiness/FEAT-089-yearly-recurrence.md) | Feature | Yearly recurring bills | Yes — road tax and insurance cannot be entered |
| [FEAT-090](EP-11-wallet-production-readiness/FEAT-090-overview-what-needs-me.md) | Feature | Overview: safe to spend and what needs you | Yes |
| [FEAT-091](EP-11-wallet-production-readiness/FEAT-091-phone-transactions-first.md) | Feature | Phone: show transactions on the first screen | Yes |
| [FEAT-092](EP-11-wallet-production-readiness/FEAT-092-review-queue.md) | Feature | One Review queue for imports and captures | Question it — Imports also holds batch history |
| [FEAT-093](EP-11-wallet-production-readiness/FEAT-093-month-close.md) | Feature | Month close routine | Yes — the most distinctive idea for a two-person household |
| [FEAT-094](EP-11-wallet-production-readiness/FEAT-094-credit-card-statement-pay.md) | Feature | Credit card: statement amount and Pay card | Yes |
| [FEAT-095](EP-11-wallet-production-readiness/FEAT-095-budget-daily-allowance.md) | Feature | Budgets: amount left per day and move between budgets | Yes |
| [FEAT-096](EP-11-wallet-production-readiness/FEAT-096-recurring-forecast.md) | Feature | Recurring: 30-day balance forecast and paid bills on the calendar | Yes |
| [FEAT-097](EP-11-wallet-production-readiness/FEAT-097-reports-drill-through.md) | Feature | Reports: open the transactions behind a figure | Yes |
| [FEAT-098](EP-11-wallet-production-readiness/FEAT-098-shared-one-settle-action.md) | Feature | Shared: one headline and one Settle button | Question it — the parts exist; this is layout |
| [FEAT-099](EP-11-wallet-production-readiness/FEAT-099-receipt-attachments.md) | Feature | Attach a receipt to a transaction | Question it — needs file storage (R2), a new service |
| [FEAT-100](EP-11-wallet-production-readiness/FEAT-100-tax-relief-summary.md) | Feature | Tax-relief tag and year-end total | Yes — small if built on existing tags |
| [FEAT-101](EP-11-wallet-production-readiness/FEAT-101-free-until-payday.md) | Feature | Free until payday: one honest spending figure | Yes — the main idea of the second review; takes in parts of FEAT-090/095/096 |
| [FEAT-102](EP-11-wallet-production-readiness/FEAT-102-pots-and-sinking-funds.md) | Feature | Pots: money set aside for goals and yearly bills | Needs decision — the schema-change option for BUG-023 |
| [FEAT-103](EP-11-wallet-production-readiness/FEAT-103-month-letter-and-year-review.md) | Feature | Month letter and year in review | Yes — no API spend; fix BUG-020/021/024 first |
| [FEAT-104](EP-11-wallet-production-readiness/FEAT-104-notice-whats-missing.md) | Feature | Notice what's missing | Yes — cheap rule checks, includes the unshipped capture silence detector |
| [FEAT-105](EP-11-wallet-production-readiness/FEAT-105-unsaved-changes-guard.md) | Feature | Warn before throwing away a typed transaction | Yes |
| [FEAT-106](EP-11-wallet-production-readiness/FEAT-106-composer-local-parse.md) | Feature | Composer understands dates, accounts and income without AI | Yes — the app must stay fully usable with no key |
| [FEAT-107](EP-11-wallet-production-readiness/FEAT-107-transactions-pagination.md) | Feature | Paginate transactions instead of fetching all | Yes — before history grows |

---

## Conventions

**Every item belongs to an epic** — there is nowhere else to put one. If nothing
fits, create the epic folder first, even for a small one. An item floating on its own never gets the "is this still needed?"
question asked of it, and that question is the reason this backlog exists rather
than a list of wishes. `npm run check:backlog` enforces it.

**IDs never get reused and never get renumbered.** An ID means one thing
forever, including after the item ships and its file moves to `archive/`.

| Prefix | Means | Lives in |
|---|---|---|
| `EP-NN` | Epic | `EP-NN-slug/README.md` |
| `FEAT-NNN` | Feature request | `EP-NN-slug/FEAT-NNN-slug.md` |
| `BUG-NNN` | Defect in shipped behaviour | `EP-NN-slug/BUG-NNN-slug.md` |
| `IDEA-NNN` | Brainstorm, not yet a commitment | `EP-NN-slug/IDEA-NNN-slug.md` |

An item's `**Epic:**` header must name the folder it sits in. `check:backlog`
rejects a mismatch, so the two can't disagree silently.

**Status values**

| Status | Means |
|---|---|
| `Open` | Wanted, not started |
| `Needs decision` | Blocked on an owner call — the question is stated in the item |
| `Scheduled` | Committed to and in flight; the item links to the branch or PR |
| `Shipped` | Done. Item links to the PR or tag |
| `Dropped` | Deliberately not doing it. **The reason stays in the file** — a dropped item that keeps getting re-proposed is a sign the reason was never written down |

**Filing something new:** use the `intake` skill (`/intake feature …`,
`/intake bug …`, `/intake brainstorm …`). It picks the epic, writes the item
file, allocates the next ID, and adds the row here. Filing by hand works too —
just do all three parts, because an item file with no index row is invisible and
an item with no epic never gets reviewed.

**An item is not a design.** When the thinking outgrows a page, it moves into
the epic's `design.md` (or `FEAT-NNN-design.md` for one item), and the item
shrinks to a link. The item tracks *whether*; the design tracks *how*.

**Design docs die when the work ships.** Once a feature is live, its behaviour
is described by `e2e/NN-*.spec.ts` — which CI enforces and which therefore
cannot rot — and by the code. The design doc goes to `archive/`. Only what code
and tests *cannot* say survives into [`../reference/`](../reference/): why a
decision went the way it did, and traps that aren't visible in a diff.

---

## What the conversion found

These items came from converting four old proposal documents on 2026-09-16.
Each was verified against the code first, and the verification mattered more
than the conversion:

- **`feature-consistency-plan.md` and `deferred-items-plan.md` propose ~45 items
  across 11 waves. Almost all of them had already shipped.** Filing them
  unverified would have produced a backlog that was 90% noise. What survived is
  four items in EP-03, and the epic carries the table showing what shipped so
  nobody re-derives it.
- **`business-module-plan.md` (604 lines) was never started** and is the one
  genuine open question — it needs a product decision, not an estimate.
- **`phase-5c-wallet-ux.md`'s five leftovers became EP-02**, and shipped or were
  dropped the same week (2026-09-18) — see
  [`docs/archive/ep-02-wallet-ux-remainder/`](../archive/ep-02-wallet-ux-remainder/README.md).

The bugs are lifted from `CLAUDE.md` §8's open-risks list so they live somewhere
they can be worked, rather than in a status section that gets skimmed.

**EP-06 to EP-10 are the old design-adoption roadmap**, converted the same way
and grouped by module rather than release number: "do we still want Trips?" is a
question worth asking, and "do we still want R13?" is not. Each of those epics
carries the module's design doc in its own folder, so an epic can be judged
without leaving it. `docs/roadmap/` no longer exists — what described shipped
work moved to `archive/`, and what tracked forward work is this file.

Two of them carry a real open question rather than an estimate.
[EP-08 (Trips)](EP-08-trips-module/README.md) is the largest unbuilt body of work
in the project and has a much cheaper alternative worth trying first.
[EP-09 (Day)](EP-09-day-module/README.md) is almost entirely scaffolding for one
feature — if you would not close your day in this app, most of it can go.
