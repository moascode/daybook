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
