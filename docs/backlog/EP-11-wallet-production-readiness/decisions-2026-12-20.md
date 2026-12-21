> **Status:** Live · **Last verified:** 2026-12-20

# EP-11 bug run: decision log (2026-12-20)

An unsupervised run fixed EP-11's bugs in seven batches, one PR each. The owner
waived the daybook-flow gates and asked for every judgement call to be written
down here instead of asked. Each entry lists the options, the choice, the reason
and how to undo it.

## Run-wide

### D-01 · Where this log lives
- **Options:** a top-level doc; the epic folder.
- **Chose:** `EP-11-wallet-production-readiness/decisions-2026-12-20.md`, as asked.
  `scripts/backlog.mjs check` rejected any non-item file in an epic folder, so it now also
  accepts `decisions-YYYY-MM-DD.md`.
- **Undo:** move this file to `docs/archive/` and revert the regex in `scripts/backlog.mjs`.

### D-02 · What "move to Shipped" means
- **Options:** move each item file to `docs/archive/ep-11-…/` with a Shipped table (the EP-06/07 pattern);
  or set `Status: Shipped`, link the PR, and keep the file where it is (the BUG-013 pattern).
- **Chose:** keep the file in place, set `Shipped` with the PR link, and update the index row.
  The epic stays open for its FEAT items, so archiving half of it now would scatter it.
- **Undo:** archive the shipped files when EP-11 closes.

### D-03 · Who built batch 1
- daybook-flow says never generate code with Haiku. The owner's brief said "Haiku to build" for
  batch 1, and the owner's brief wins. The changes were exactly specified edits. Sonnet reviewed them.

### D-04 · How each bug was reproduced
- Items marked "checked in the code" were confirmed by reading the cited line before fixing.
  The new e2e spec for each item is the reproduction on the local app. A spec is written so that
  it fails without the fix. Visual items (batch 5) were also checked in the Browser pane.

## Batch 1: quick fixes

### BUG-031 · Wording of the bills notice
- **Chose:** the title stays "N bills due soon". The body now names up to three rules by merchant,
  then "and N more", ending "— due in the next seven days." A rule with no merchant reads "Unnamed bill".
  Only `type = 'expense'` rules count.
- **Undo:** revert `billsDue` in `worker/lib/notifications.ts`.

### BUG-028 · What sign a card balance has
- **Options:** (a) keep "debt is negative" and say so on the form; (b) treat a card's opening balance
  as an amount owed and flip it; (c) a data migration flipping existing card balances.
- **Chose:** (a). Transactions on a card already push its balance negative, so the rest of the app
  already treats debt as negative. Use is now `max(0, −balance) / limit`, so an overpaid card shows 0%.
  For type Card, the form hint says "For a card, enter what you owe as a negative amount, e.g. -500."
  (b) and (c) would silently change existing balances.
- **Noticeable:** a card that someone entered with a positive balance meaning debt now shows 0% used
  and adds to total balance until they edit it to a negative figure.
- **Undo:** revert the two lines in `AccountCard.tsx` and `AccountForm.tsx`.

### BUG-019 · Removing the Split rules card
- Removed outright, with no "coming soon" placeholder. FEAT-025 tracks the real feature.
- **Undo:** restore the `split-rules` section in `SharedPage.tsx` from git.

### BUG-022 · The over-budget percentage
- The sentence shows the uncapped percentage, for example "161% through the money". The bar width
  stays capped at 100%.

### BUG-031 · Client badge count too
- The Sonnet review found that `useNotificationBadges.ts` also counted income rules. Nothing renders that
  count today, but it now gets the same `type === 'expense'` filter, so the two counts cannot drift apart.

### BUG-028 · Card form hint copy
- For cards only, the hint "Starting balance — included in the computed balance" is replaced, not added to.
  Every other account type keeps the old text.

### CI · main run for batch 1 (9233648)
- Shard 8/10 of run 50618109428 hit the known `wrangler dev` crash: an empty `✘ [ERROR]`, then every test failing in about 740ms. The PR run of the same tree was 11/11 green. It was re-run once with `gh run rerun --failed`, as the runbook says.

## Batch 2: import

### BUG-026 · Detecting Debit and Credit columns
- **Options:** a "two amount columns" mode the user switches on; detect the pair automatically and still let it be changed.
- **Chose:** detect it automatically when one header is a money-out word (Debit, Withdrawal, Money out, DR) and another is a
  money-in word (Credit, Deposit, Money in, CR). The whole header has to match. The map step gains a "Credit (money in)"
  select, and the Amount label becomes "Debit (money out)" while a credit column is set. Each row's amount is credit minus
  debit, so a row that fills both is netted.
- **Undo:** clear the Credit select in the map step for one import, or revert `rowAmount`/`detectColumns` in `src/lib/csv.ts`.

### BUG-027 · Card statement signs
- **Options:** (a) flip signs automatically when the target is a card account; (b) a per-file "charges are positive" switch;
  (c) a "flip all" button on the review page.
- **Chose:** (b) plus the `CR`/`DR` markers. "CR" always means money in to that account, whether a bank deposit or a card
  payment or refund. "DR" always means money out, and either marker beats the sign. The map step has the checkbox
  "Card statement: charges are positive". When at least 80% of a file's unmarked rows (and at least 3) are positive, a hint
  suggests ticking it. Nothing flips on its own. (a) is wrong for cards whose export already signs charges negative, and the
  account is chosen only after rows are built.
- **Double-counted card payments:** no new matcher. With the signs right, the card-side payment is income and the bank-side
  payment is expense, which is the pair the existing "Link as transfer" candidate search already finds. It came up empty
  only because both legs were expenses. The same goes for Touch n Go reloads. Whether to link automatically on import is a
  feature question, left for FEAT-094.
- **Undo:** revert `parseAmount`'s marker and `rowAmount` in `src/lib/csv.ts` and the checkbox in `ImportModal.tsx`.

### BUG-039 · Junk rows
- **Chose:** keep these rows visible but unticked, each with a badge saying why: "Looks like a total line",
  "Not a valid date: 31/11/2026", "Status: Failed". They are not hidden. The user can still tick one, so a real row the
  heuristic catches is never lost.
  - Total lines: Total / Subtotal / Grand total / Opening or Closing balance / Balance b/f or c/f / Brought or Carried
    forward, in the date, merchant or description column.
  - Status: a column named Status, Transaction status or Txn status, matched against
    fail/declin/reject/cancel/revers/void/unsuccessful. The map step has a Status select.
  - Preamble: the header is the first row in the top 15 that has both a date and an amount column. Otherwise it is row 1,
    as before.
- A failed import's toast now adds the server's reason, for example "row 4: …".
- **Undo:** revert `skipReasonFor`/`rowsUnderHeader` in `src/lib/csv.ts`.

### Batch 2 · Fixes from the Opus review
- `50.00DR` (no space) had no word boundary, so it lost its marker. The marker regex now uses `(?<![A-Za-z])`.
- "TOTAL MALAYSIA KL", a fuel merchant, would have matched as a total line. Now a date cell that starts with "Total"
  is flagged, but a merchant or description cell is flagged only when it is the bare label ("Total", "Total:").
- The header-row search replaced Papa's header mode, which had reported ragged rows. The same row-length warnings
  are now added back into the "N parsing warning(s)" count.
- Toggling "First row is a header" keeps the card-statement checkbox.

### CI · main run for batch 2 (b7bac82)
- Green on the first run.

## Batch 3: money figures

### BUG-023 · Goals: set-aside amounts or a priority split ⚠️ owner call made for you
- **Options:** (a) a set-aside amount per goal (new `goals.saved_amount` column and an additive migration,
  plus UI to move money in and out of a goal); (b) split each account's balance across its goals in priority
  order, with no schema change.
- **Chose (b).** Goals on one account share its balance. Earliest target date goes first, undated goals last,
  oldest first on a tie. Each goal takes up to its target before the next. Two goals can no longer count the
  same ringgit, and the goal form now says so ("Goals on the same account share its balance, earliest target
  date first").
- **Why:** it fixes the double count, the part that is a bug, with no migration and no new UI. (a) is really
  a feature, the pots and sinking funds that FEAT-102 already describes. Building half of it here would
  pre-empt that design. The brief said a migration only if a fix truly needs one, and this one doesn't.
- **What (b) does not fix:** one goal on a savings account that already holds its target still shows
  100% funded at once. The money is genuinely there. Only set-aside amounts (FEAT-102) can say "this money
  is meant for that goal". Funding rate and ETA still use the whole account's inflow for each goal on it.
- **Undo:** revert `goalSaved` in `src/modules/wallet/goals/projection.ts` to `min(max(balance,0), target)`.

### BUG-024 · What a refund is
- **Options:** (a) income filed under an expense category is a refund (the item's suggestion, no schema);
  (b) a new transaction type or flag column (schema); (c) a negative expense (the server rejects
  amounts of 0 or less, and every balance sum would change).
- **Chose (a).** A refund still adds to the account balance like any income. In every income, spending,
  savings-rate, budget and category figure it now subtracts from its category's spending and never
  counts as income. The server's list query emits `is_refund`, and the client derives it after a
  create or edit. Budget spending SQL and the budget-threshold push net refunds too.
- **UI:** an income row's category list now includes the expense categories, labelled "Refund · Shopping".
  In the composer, "refund 300 shopee" looks up Shopee's usual expense category (from your own history or the
  built-in map; no AI) and files it there. When there isn't one, a toast says it will count as income and
  points to Edit.
- **Noticeable:** any existing income row a user had already filed under an expense category now counts as
  a refund. That is almost certainly what it was.
- **Not changed:** the evening "spent today" push, trips totals, recurring income actuals, and the import
  batch page's money in/out. Those either sum raw ledger amounts or are not budget or income figures.
- **Undo:** revert `incomeAmount`/`spendAmount` to the type-only checks, and drop `SPEND_ROWS_SQL`/`SPEND_SIGN_SQL`.

### BUG-025 · Which spending counts as a lump bill
- **Options:** (a) match this month's transactions to recurring rules by merchant; (b) use the recurring rules
  alone: each active monthly expense rule with a category is one lump in that category this month.
- **Chose (b).** The Budgets page loads no transactions, only per-category totals from the server. A rule's
  occurrence this month is read from `nextDueDate`: due later this month means upcoming; already moved
  to next month (and its day has passed) means paid this month. A rule overdue from an earlier month counts
  as upcoming. Weekly rules stay
  everyday spending, since they spread across the month anyway.
- **Projection** = bills paid + bills still to come + everyday spending ÷ share of month gone, where everyday is
  spent minus bills paid, floored at 0. **Pace** for a row with bills compares only the everyday part against
  (limit − bills). A row over its limit is still "Over pace". "You should be at" and "N points ahead of pace" use
  bills paid + (budget − bills) × share of month gone.
- **Limit:** a bill paid without a recurring rule is still extended across the month, as before. A rule whose
  charge hasn't arrived yet is counted as paid on its due day.
- **Undo:** revert `monthBills`/`projectedSpend`/`billAwareStatus` usage in `BudgetsPage.tsx`.

### BUG-021 · What counts as a partial first month
- **Chose:** the first month is partial when the earliest transaction is after the 7th. A week of slack keeps
  a month whose first entry simply came a few days in. A partial month is dropped only from the
  trend percentages and the "gap closes in…" sentence. Totals, the cash-flow table and the window still show it.
- Labels: the savings-rate chip, the What changed subtitle and the Category trends column now name the month,
  for example "November", instead of "this month".
- **Undo:** set the threshold in `startsPartWay` (`src/modules/wallet/reports/insights.ts`) back, or revert it.

### BUG-020 · Where an account's history starts
- The earlier of the record's creation date and its first transaction, as the item suggested. It is used by the
  net-worth chart, Reports' net worth change, each account's month change, and the Accounts page change chip.
  Spec 104 asserted the old "+RM0 by design" figure; it now expects the real +RM18,950.

### Batch 3 review fixes (Opus review)
- **BUG-025 paid-bill guard dropped.** The first draft skipped a rule created after its due day. But the
  common way to make a rule is "make recurring" on the rent you just paid, which is exactly that case, so the
  bug came back. A rule set up in advance for next month whose day has already passed this month is now read
  as paid. That's the smaller error.
- **BUG-023 chart matches the band.** The goals trajectory chart now splits each month's balance with the
  same priority rule, and the total funding rate counts a shared account's inflow once.
  **Not done:** each goal's own ETA still uses the whole account's inflow rate. Splitting inflow by priority
  is a new rule nobody asked for; noted here.
- **BUG-024 edges.**
  - An imported row filed as a refund is flagged on import, not only after a reload.
  - Budget spent is floored at 0, so a refund-only month doesn't show negative.
  - Dashboard category, merchant, day and weekday figures drop or clamp refund-only negatives; a refund
    isn't counted as a merchant visit.
  - The recurring page's income baseline excludes refunds.
  - **Left as is:** the evening "you spent today" push and the Trips spend total still count gross expenses.
    Both are spend summaries, not comparisons, and changing them is out of this item's scope.
- **Spec 88 fixture changed.** Its "income is excluded" test filed a RM5,000 salary under an expense category.
  Under BUG-024 that is a refund, so the test now files it under Salary, as a real salary would be.
- **Composer:** a second submit is blocked while the refund category lookup is in flight.

## Batch 4 — Shared (BUG-018, BUG-037, BUG-038)

### BUG-018 / BUG-038 · What the Shared badge counts
- **Options:** (a) keep the raw `status=pending` filter and only drop the caller's own share; (b) count what
  actually waits on you.
- **Chose (b).** The badge and the Overview line now count three things:
  - claims against you in the derived `pending` state (not paid, not settled, not your own share);
  - counter-offers on claims you made;
  - payments to you awaiting confirmation.
  The raw column was why a paid claim kept the badge lit: a claimed payment leaves the split `pending` on
  purpose (§3). The Overview copy now reads "N items waiting for you: claims to review, counter-offers to
  answer or payments to confirm", because the count is no longer only claims.
- **Undo:** revert `src/lib/claim-badge.ts`.

### BUG-038 · Bell notices
- "Splits to review" now names who and how much ("kakon split RM50.00 with you."), and skips claims already
  paid and waiting for confirmation.
- Two new notices go to the person who must act:
  - a counter-offer ("tumpa made a counter-offer: RM30.00 instead of RM80.00.");
  - payments to confirm ("tumpa paid you RM50.00. Confirm it arrived.").
  Both are `attention` items, so they count in the bell and go out in the morning push.
- **Undo:** remove `counterOffers`/`paymentsToConfirm` from the morning list in `worker/lib/notifications.ts`.

### BUG-038 · "You owe" after paying
- The headline subtracts payments you have recorded that the other person hasn't confirmed yet (cash plus
  netting), floored at 0. The netted part also comes off "Owed to you", since it cleared their debt too. A
  caption shows the cash part: "RMx paid, waiting for confirmation". "Owed to you" is unchanged:
  for the creditor, money isn't received until they confirm it.

### BUG-038 · Review action and overpay
- The unlabelled Review icon on a Balances tile is now a "Review payment" text button.
- **Overpay:** the server already capped the payment at the net and said so in a notice after recording.
  The dialog now caps the amount field as you type (at the net once the preview loads, else the balance) and
  says "Up to RMx". POST /settlements is untouched.

### BUG-037 · The partner's share was uncategorised
- **Cause:** one settlement covering several categories (rent and groceries) wrote its expense leg with no
  category, on purpose (§9.7: "no honest single category"). For the paying partner, every ringgit of shared
  household spending therefore read as Uncategorised.
- **Options:**
  - (a) one expense leg per category. Exact, but a settlement row links exactly one leg
    (`from_transaction_id`), and undo, confirm and the CAS compensation path all depend on that. Changing it
    means reworking POST /settlements, which the run's hard limits forbid.
  - (b) file the leg under the category carrying the most money.
  - (c) leave it.
- **Chose (b), ⚠️ owner call.** RM600 rent plus RM133 groceries now lands entirely in Bills. The smaller
  category is under-counted in budgets, but nothing reads as Uncategorised. Exact per-category legs are a
  follow-up if wanted.
- **Payments tile:** rows that aren't your money (another person's spend on a shared account, your share RM0)
  no longer count as payments or deposits.
- **Not changed:** the merchant on those legs is still "Settlement", so it can top the merchants list.
- **Undo:** restore the `set.size === 1` check in `categoryOf` (`worker/routes/settlements.ts`).

### Batch 4 review fixes (Opus review)
- The payments-to-confirm notice skips three-way chain hops. Those are confirmed through the chain card, not
  the normal dialog, and the badge already left them out.
- A mixed-category payment counts uncategorised money as a bucket of its own, so RM500 uncategorised plus
  RM10 Groceries stays uncategorised rather than landing in Groceries.
- The Settle Up field re-clamps when the preview loads, because netting or a date scope can make the payable
  amount smaller than the gross default.
- The Shared page refreshes the badge after every reload, so settling, confirming and undoing update it
  straight away rather than at the next 60s poll.
- A pure netting (no cash) notice reads "… settled up by netting. Confirm it." rather than "paid you RM0.00".
- **Spec gap, logged:** the BUG-037 payments-tile change (skip rows where your share is RM0) has no e2e.
  Reproducing it needs a shared-in account fixture the suite doesn't have. The change only skips rows that
  add nothing to the totals.

### CI · batch 4 PR #308 hit the known wrangler crash
- Shard 6/10 died mid-run: one badge test timed out, then every following test failed with
  `ECONNREFUSED ::1:5173`. The same test passed locally. Re-ran the failed shard once (`gh run rerun --failed`)
  and it went green. Main CI for the merge commit was green on the first run.

## Batch 5 — Phone layout (BUG-033, BUG-034, BUG-035)

Checked in the rendered page at 375px and 320px, light and dark (no `dark:` variant added).

### BUG-034 · Page actions on a phone
- **Options:**
  - (a) add Recurring, Budget and Goal entries to the FAB;
  - (b) stop hiding `.page-actions` below 680px.
- **Chose (b).** The hidden header also held the period toggles (Month/Rolling 30d, Month/Year), which the FAB
  can't stand in for. The actions now wrap onto their own full-width line under the title. The FAB stays as
  the quick add for transactions. Some pages now show the same "add" twice on a phone (header button and FAB);
  that's acceptable for one release.
- **Undo:** restore `.page-actions { display: none; }` in the 680px block of `src/styles/layout.css`.

### BUG-035 · Overflow on phones
- **Budget rows:** the fixed six-column grid (652px) moved from inline style into `.lrow--budget`. Below 680px
  it becomes a four-row stack: category, pace bar, Spent and Left (each labelled, since the header is
  hidden), then status and the edit/delete icons. Checked: 238px rows at 320px, nothing clipped.
- **Week rhythm:** bars get `min-width: 0`, and on phones only the busiest day keeps its RM label. Seven
  labels were what widened Overview to 466px and pushed Trips off the tab bar.
- **Composer confirm card:** Confirm/Edit/Cancel wrap to their own row under `sm`, so the merchant and account
  stay readable.
- **FAB over Save:** the FAB is z-index 51, above dialogs (50). It now hides while any dialog is open, the
  same way it already hides for the bulk bar.

### BUG-033 · Bulk bar below the fold
- The `.content` entrance animation now fills `backwards` instead of `both`. With `both` the final
  `transform: none` stayed applied as an animation value, which kept `.content` the containing block for
  `position: fixed` children. The visible animation is unchanged.
- **Review fixes (Sonnet):**
  - The phone bar-label rule is scoped to Week rhythm, because Habits' weekday card uses the same `.bar`.
  - The stale AccountsPage comment is updated.
  - The bulk-bar spec also checks the bar after scrolling to the end of the list.
- **Pre-existing flake, not fixed:** `e2e/91-tasks-upcoming.spec.ts` "keyboard drag-and-drop…" failed 1 in 5
  repeats both on this branch and on a clean `origin/main` worktree. Out of scope for EP-11; worth filing.

## Batch 6 — Recurring, capture, rules (BUG-029, BUG-032, BUG-040)

### BUG-029 · Resume and "Post now"
- **Resume:** when a paused rule is resumed (PATCH `paused: false`, no explicit `nextDueDate`), its next due
  date moves forward past every occurrence that fell before today. An occurrence due *today* still posts.
  "Missed while paused" is treated as "skipped", which is what pausing means.
  - **Option rejected:** a "post the missed ones?" prompt. That's a new feature, and the silent backfill
    was the bug.
- **Post now duplicates:** the server refuses with 409 when the same account already has a same-type,
  same-amount transaction within ±3 days whose merchant overlaps the rule's (either contains the other,
  case-insensitive; any merchant if the rule has none). The page shows the reason with a "Post anyway" action,
  which sends `force: true`. The ±3 days (narrow enough that last week's posting of a weekly rule isn't a twin) and the loose merchant match are judgement calls: they catch
  "NETFLIX.COM" against "Netflix" but can also flag a genuine second same-price charge that week. That case is
  one tap away.
- **Undo:** remove the twin check in `POST /recurring-transactions/:id/post` and the resume block in PATCH.

### BUG-032 · Capture refunds
- A negative amount is no longer rejected. It is stored as a positive amount with its direction flipped
  (expense → income, i.e. a refund; income → expense, a reversal; a negative transfer is refused) and lands in the Inbox for review like any capture. Zero and non-numbers
  are still refused ("amount must be a non-zero number"); spec 78 was updated to match.
- A body that isn't a JSON object now gets "the request body must be a JSON object" instead of the misleading
  Idempotency-Key error.
- **Not done:** a refund isn't auto-categorised to the original purchase's category. The reviewer picks it,
  and the BUG-024 refund rules then apply.

### BUG-040 · Rules on hand-entered transactions
- **Options:** (a) change the copy to say rules only suggest; (b) apply rules to hand-entered rows.
- **Chose (b), in the one shared path:** `useWallet.addTransaction`, opted in (`applyRules`) by the hand-entry
  surfaces only — transaction form and page composers (Transactions, Overview), quick add and goal "add money".
  Undo-of-delete and transfer-leg creation stay off so they restore exactly what they were given (review finding). When the row
  has no category, the first matching rule's category and tags are applied on save. A split is NOT applied
  automatically: it moves money onto someone else, so it stays the form's explicit "Apply" hint. A row where
  you picked a category is left alone.
- If the rules can't be loaded, the row still saves and a toast says rules weren't checked.
- **Out of scope:** "mark as transfer" / "exclude" rule actions are new features, not this bug.
- **Undo:** drop `withRules` from `addTransaction` in `src/hooks/useWallet.ts`.
- **Copy (BUG-029):** the resume toast used to say "the next run will catch up any missed charges"; it now
  says "charges missed while paused were skipped." Spec 103's catch-up test was inverted to match.

## Batch 7 — Error states (BUG-036)

### BUG-036 · A failed load says so
- **Reproduced** on the code: the Transactions page's load effect had no `catch`, so a failed filter fetch
  became an unhandled rejection. The old rows and the Money in / out / Net tiles stayed as if current.
- **Fix in the shared loader:** `useWallet.loadTransactions` records `transactionsError` in the wallet store when
  the latest load fails (a superseded request can't set it) and clears it on success. The Transactions page shows
  an alert ("…may be out of date") with **Retry**, and dims the three figure tiles while it stands.
  - **Options rejected:** clearing the list (it would read "no transactions", which is also false), or a toast
    only (it disappears while the stale figures stay).
- **Copy:** a network failure on a *read* no longer says "nothing was saved" (`api.ts`, GET only). The boot
  screen's "Database Error" heading now reads "Can't reach Daybook" for a network failure and
  "Couldn't load Daybook" otherwise.
- **Scope:** only the shared transactions list. Dashboard, Reports and other pages already catch their own loads
  and toast; they weren't in the repro.
- **Undo:** revert the store field and the alert block in `WalletPage.tsx`.
