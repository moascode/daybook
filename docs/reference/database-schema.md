> **Status:** Live · **Last verified:** 2026-12-20

# Database schema

The source of truth for the schema, its invariants, and the traps D1 imposes on it.

> Extracted from `CLAUDE.md` on 2026-09-16. `CLAUDE.md` keeps the rules and the traps;
> this file holds the long-form reference they point at.

---

## 6. Database Schema (Source of Truth)

**NEVER modify this schema without explicit user instruction.**

> **Schema changes post-v1:** Add a new numbered file `server/migrations/NNNN_description.sql`
> with only `ALTER TABLE … ADD COLUMN` or `CREATE TABLE IF NOT EXISTS` statements.
> Never edit a migration file that has already shipped. Never drop a table or column.
> The migration runner in `server/db.ts` applies pending files automatically on first boot.
> The `schema_migrations` table records which files have run.

```sql
-- ─────────────────────────────────────────
-- TASKS MODULE
-- ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS tasks (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  parent_id     TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  content       TEXT NOT NULL DEFAULT '',
  note          TEXT DEFAULT '',
  is_completed  INTEGER DEFAULT 0,   -- 0=false, 1=true (SQLite has no BOOLEAN)
  is_collapsed  INTEGER DEFAULT 0,
  sort_order    REAL NOT NULL DEFAULT 0,
  created_at    TEXT DEFAULT (datetime('now')),
  updated_at    TEXT DEFAULT (datetime('now'))
);

-- ─────────────────────────────────────────
-- WALLET MODULE
-- ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS accounts (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name        TEXT NOT NULL,
  description TEXT DEFAULT '',
  currency    TEXT NOT NULL DEFAULT 'MYR',
  type        TEXT NOT NULL DEFAULT 'cash',
  -- type values: 'cash' | 'card' | 'e-wallet' | 'bank' | 'investment' | 'other'
  color       TEXT DEFAULT '#1D9E75',
  icon        TEXT DEFAULT 'wallet',
  opening_balance REAL NOT NULL DEFAULT 0,
  -- starting balance before any transactions; included in the computed balance.
  -- Added post-v1 (server SCHEMA_VERSION 2). The app is single-currency (MYR):
  -- the per-account currency selector was removed; `currency` stays 'MYR'.
  created_at  TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name  TEXT NOT NULL,
  icon  TEXT DEFAULT 'tag',
  color TEXT DEFAULT '#378ADD',
  type  TEXT DEFAULT 'both'
  -- type values: 'income' | 'expense' | 'both'
);

CREATE TABLE IF NOT EXISTS transactions (
  id                    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  account_id            TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  destination_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  -- destination_account_id is only set when type = 'transfer'.
  -- A transfer moves money from account_id to destination_account_id.
  -- It does not count as income or expense; both accounts reflect the movement.
  date                  TEXT NOT NULL,          -- ISO date string: YYYY-MM-DD
  merchant              TEXT DEFAULT '',
  description           TEXT DEFAULT '',
  amount                REAL NOT NULL,          -- always positive; type field determines direction
  type                  TEXT NOT NULL DEFAULT 'expense',
  -- type values: 'income' | 'expense' | 'transfer'
  category_id           TEXT REFERENCES categories(id) ON DELETE SET NULL,
  tag                   TEXT DEFAULT '',
  -- Despite the singular column name, `tag` stores a JSON array of tag strings
  -- (e.g. '["groceries","reimbursable"]'); '' or '[]' means no tags. Transactions
  -- support MULTIPLE tags. Migrations 0002_normalize_tags / 0003_fix_empty_tags
  -- converted legacy plain-string values to JSON arrays so json_each() filtering
  -- works on every row. The client/API layer exposes this as `tags: string[]`;
  -- GET /api/tags returns the distinct tag values via json_each(t.tag).
  import_hash           TEXT DEFAULT '',
  -- import_hash: SHA-256 of (date + amount + merchant) used for CSV duplicate detection.
  -- Empty string for manually entered transactions.
  created_at            TEXT DEFAULT (datetime('now')),
  updated_at            TEXT DEFAULT (datetime('now'))
);

-- ─────────────────────────────────────────
-- SETTINGS (key-value store)
-- ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Known keys:
-- 'anthropic_api_key'   → user's API key (stored in DB, never in env vars at runtime)
-- 'default_currency'    → 'MYR'
-- 'theme'               → 'light' | 'dark' | 'system'  (all three shipped; default
--                          stays 'light'. Mirrored to localStorage 'daybook.theme'
--                          for the pre-paint script in index.html — see [`theming.md`](theming.md))
-- 'hide_completed'      → '0' | '1'
-- 'default_account_id'  → UUID of preferred account
-- 'review_bookmark_transactions' | 'review_bookmark_shared'
--                       → 'YYYY-MM-DD|<id>' of the last row reviewed on that page
--                          (transaction id | split id)
```

### Default category seed data
Insert these for each new user on signup (Phase 4 — previously seeded globally):

```
Expenses: Food & Drink, Transport, Shopping, Bills & Utilities,
          Health, Entertainment, Travel, Education, Personal Care, Other

Income: Salary, Freelance, Investment, Gift, Other Income
```

### Phase 4 auth additions (server SQLite — implemented PR3)

```sql
CREATE TABLE users (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,                 -- bcrypt
  created_at    TEXT DEFAULT (datetime('now'))
);

CREATE TABLE sessions (                        -- express-session store (legacy shape)
  sid TEXT PRIMARY KEY, sess TEXT NOT NULL, expire INTEGER NOT NULL
);
```

**Sessions v2 (FEAT-076, worker migration 0036 / server 0035).** `sid` now holds
`SHA-256(session id)` as hex, never the id. Columns added (all nullable,
epoch milliseconds where numeric): `user_id`, `created_at`, `last_seen_at`
(written at most hourly), `idle_expires_at` (7 days, slides with the hourly
touch), `absolute_expires_at` (30 days from login, never slides), `auth_method`
(`password` today; `passkey` | `recovery` | `enrolment` reserved), `credential_id`,
`step_up_at`, `device` (coarse "Browser on OS"), `country` (`request.cf`), plus
index `idx_sessions_user(user_id)`. The legacy `sess` (`'{}'`) and `expire`
(= absolute expiry) stay because they are NOT NULL and cannot be dropped
additively; nothing reads them. The migration deletes existing rows (they hold
raw ids), signing both users out once.

**`auth_events` (FEAT-077, worker migration 0037 / server 0036).** Audit log:
`id` INTEGER PK AUTOINCREMENT, `user_id` (FK users, cascade), `type`
(`login` | `capture_token_minted` today), `device` (coarse "Browser on OS"),
`country` (`request.cf`), `created_at` (epoch ms), indexes
`idx_auth_events_user(user_id, created_at)` and `idx_auth_events_created`.
Never holds an IP, user-agent, session id, password or token. Rows older than
365 days are deleted by the 08:10 MYT cron.

**`passkeys` (FEAT-080, worker migration 0039 / server 0038).** One row per WebAuthn
credential: `id` (credential id, base64url, primary key), `user_id` (cascade),
`public_key` (COSE, base64url), `counter`, `device_type` (`singleDevice` |
`multiDevice`, i.e. synced), `backed_up`, `transports` (JSON), `name`,
`created_at`, `last_used_at` (epoch ms) and `last_challenge`, the challenge the
last login consumed (login challenges are stateless cookies, so this is what makes
a replay fail). `idx_passkeys_user(user_id)`. Sessions started from one carry
`auth_method = 'passkey'` and the credential id in `sessions.credential_id`.
`auth_events.type` gains `passkey_added` and `passkey_removed`.

**`consumed_challenges` (FEAT-080, worker migration 0040 / server 0039).** `id` (the
challenge's random jti, primary key) and `exp` (epoch ms). A passkey ceremony
inserts its challenge id before verifying; a conflict means replay and is refused.
Rows past `exp` are deleted by the 08:10 MYT cron. `passkeys.last_challenge` is
no longer written (the replay defence moved here); the column stays, unused.

**`recovery_codes` (FEAT-082, worker migration 0041 / server 0040).** `id`, `user_id`
(cascade), `code_hash` (UNIQUE; SHA-256 of the normalised code, never the code),
`created_at`, `used_at` (NULL while unspent; set by an atomic compare-and-swap).
`idx_recovery_codes_user(user_id)`. Regenerating deletes the user's rows and inserts
ten. **`recovery_attempts`:** `day` (Malaysian `YYYY-MM-DD`, primary key) and `count`,
the global daily cap on redemption attempts. Sessions made by a code carry
`auth_method = 'recovery'` and live ten minutes. `auth_events.type` gains
`recovery_codes_generated`, `recovery_code_used` and `recovery_cap_hit`.

**`capture_tokens.expires_at` (FEAT-084, worker migration 0038 / server 0037).**
Nullable TEXT, UTC `YYYY-MM-DD HH:MM:SS` (same form as `datetime('now')`). NULL
means the token never expires. A token whose `expires_at` is not after now is
refused by `/api/capture/*` with 401 and an "expired" message.

- Every data table gains `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
  (tasks, accounts, categories, transactions, budgets, recurring_transactions,
  goals, task_templates).
- `settings` is now per-user: primary key is `(user_id, key)`.
- `categories` and `settings` are seeded per user on signup, not globally.
- Every server query is scoped by `user_id`; one user can never read or write
  another's rows.
- Migration: a pre-auth DB (no `user_id`) has its data tables dropped+recreated
  on startup (pre-v1, no real data). Otherwise delete `server/data/*.db`.

### Phase 5b sharing additions (server SQLite — implemented PR #18)

Household groups, shared accounts, transaction splits, and settlement tracking.

```sql
-- Household groups
CREATE TABLE IF NOT EXISTS groups (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name        TEXT NOT NULL,
  created_by  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT DEFAULT (datetime('now'))
);

-- Group membership (a user can belong to multiple groups)
CREATE TABLE IF NOT EXISTS group_members (
  group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'member',  -- 'owner' | 'member'
  joined_at  TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, user_id)
);

-- Pending username-based invites
CREATE TABLE IF NOT EXISTS group_invites (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  invitee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'accepted' | 'declined' | 'revoked'
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (group_id, invitee_id)
);

-- Per-account share grant (ownership stays with accounts.user_id)
CREATE TABLE IF NOT EXISTS account_shares (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  group_id   TEXT NOT NULL REFERENCES groups(id)   ON DELETE CASCADE,
  can_write  INTEGER NOT NULL DEFAULT 0,  -- 0=read-only, 1=can add/edit transactions
  shared_at  TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, group_id)
);

-- Split lines (one row per participating user per split transaction; the payer
-- has a row only when they participate in the split — "Keep as-is" shares
-- write a single recipient-owes-100% row with no payer row)
CREATE TABLE IF NOT EXISTS transaction_shares (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  transaction_id  TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  share_amount    REAL NOT NULL,
  note            TEXT DEFAULT '',
  settled_at      TEXT DEFAULT NULL,  -- NULL = outstanding; set when settled
  created_at      TEXT DEFAULT (datetime('now')),
  UNIQUE (transaction_id, user_id)
);

-- Settlement records linking two real ledger transfer transactions
CREATE TABLE IF NOT EXISTS settlements (
  id                   TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  group_id             TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  from_user            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user              TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount               REAL NOT NULL,
  currency             TEXT NOT NULL DEFAULT 'MYR',
  note                 TEXT DEFAULT '',
  from_transaction_id  TEXT REFERENCES transactions(id) ON DELETE SET NULL,
  to_transaction_id    TEXT REFERENCES transactions(id) ON DELETE SET NULL,
  settled_at           TEXT DEFAULT (datetime('now'))
);

-- Junction table linking settlements to the shares they cleared
CREATE TABLE IF NOT EXISTS settlement_share_lines (
  settlement_id TEXT NOT NULL REFERENCES settlements(id) ON DELETE CASCADE,
  share_id      TEXT NOT NULL REFERENCES transaction_shares(id) ON DELETE CASCADE,
  PRIMARY KEY (settlement_id, share_id)
);

-- Indexes for query performance
CREATE INDEX IF NOT EXISTS idx_group_members_user       ON group_members(user_id);
CREATE INDEX IF NOT EXISTS idx_account_shares_group     ON account_shares(group_id);
CREATE INDEX IF NOT EXISTS idx_txn_shares_user_settled  ON transaction_shares(user_id, settled_at);
CREATE INDEX IF NOT EXISTS idx_txn_shares_txn           ON transaction_shares(transaction_id);
CREATE INDEX IF NOT EXISTS idx_group_invites_invitee    ON group_invites(invitee_id, status);
CREATE INDEX IF NOT EXISTS idx_settlements_group        ON settlements(group_id);
```

**Key invariants**:
- Groups are opt-in; existing single-user data has no group visibility
- Account shares grant visibility + optional write access; ownership stays with the original user
- Transaction splits track who owes whom with `share_amount`; settling books two real ledger
  transactions — an expense on the payer's account and a matching income on the recipient's
  account (B-16: they are income/expense entries, not `transfer`-type rows)
- A payer row is written only when the payer participates in the split ("Keep as-is" writes just the recipient's row); group balances only count debtor rows, so both shapes settle correctly
- Non-members never see shared accounts or splits; visibility is scoped per user and group membership
- `settled_at` in `transaction_splits` marks when a split is cleared by a settlement

> **`POST /settlements` is the one route with a hand-built concurrency design.**
> D1 has no interactive transactions, so it hoists every read, computes the whole
> write set in JS, then issues ONE `batch()` whose split updates are
> compare-and-swap guarded on the exact `settled_amount` that was read
> (`WHERE id=? AND settled_at IS NULL AND settled_amount=?`).
> **`batch()` is atomic, but a CAS matching 0 rows is a SUCCESSFUL statement** —
> so `meta.changes` is inspected afterwards, and if any guard lost a race the
> settlement, its ledger legs and its split lines are removed by a compensating
> batch (restoring only splits still holding *our* value) and the caller gets
> 409. Verified by fault injection. Do not "simplify" this into a plain batch.

> **Optional `shareIds: string[]` on `POST /settlements`** settles exactly
> those splits instead of the group's net: debtor-initiated only (`toUserId`,
> not `fromUserId`), ≤90 de-duplicated ids (well under D1's 100-bound-parameter
> limit per statement, since this list is bound again inside the outstanding
> read alongside groupId/debtorId/creditorId), every one must be the caller's own
> outstanding split on the named counterparty within `groupId` — else 400
> naming how many are ineligible, no partial acceptance. Netting is disabled
> (`offset` is 0, the reverse-direction query is skipped entirely) and
> `dateFrom`/`dateTo` are ignored — the selection already says what is being
> settled. `amount` defaults to the selection's outstanding total; a larger
> value is a 400, not a silent cap. Reuses `allocate()`/the CAS batch/the
> compensation path unmodified — it only changes which rows the hoisted read
> covers.

> **Paying implies agreeing (D-1).** Every post-settlement and rollback resting
> state is `approved`, which is why undo needs no memory of the prior status. The
> trap that cost a session: a debtor-side CAS probe wrote `status='pending'` as a
> supposed no-op — true only while `pending` was the sole payable state. Once
> `approved` became payable too, it silently demoted an agreed claim back into the
> review queue on every payment. It now assigns `settled_amount` to itself.

> **Lifecycle UI must group on a DERIVED claim state, never on `status`.** A
> claimed-but-unconfirmed split deliberately stays `pending`, so grouping on the
> raw column shows a paid claim as untouched and invites paying it twice.

> **CD-05⁺ rename (migration `0007_rename_transaction_shares.sql`):** the two
> tables above were renamed to complete the internal Share→Split vocabulary —
> `transaction_shares` → **`transaction_splits`** and `settlement_share_lines` →
> **`settlement_split_lines`** (a lossless `ALTER TABLE … RENAME TO`; column
> names such as `share_amount`/`share_id` and the `idx_txn_shares_*` indexes are
> unchanged). All current server code references the new names; the DDL blocks
> above are shown as originally shipped by 0003/0004/0006. The matching
> client/API contract also changed: routes `POST /transactions/:id/split`,
> `GET /transactions/:id/splits`, `POST /transactions/splits`,
> `POST /transactions/splits/status`, and the transaction response field
> `hasSplits`. (The separate `account_shares` table — account-level sharing — is
> unrelated and keeps its name.)

### Three-party ("chain") settlement (migration `0028_settlement_chains.sql` / `0027_` on the server, FEAT-024 PR C)

```sql
CREATE TABLE settlement_chains (
  id          TEXT PRIMARY KEY,
  group_id    TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  created_by  TEXT NOT NULL REFERENCES users(id),
  payer_id    TEXT NOT NULL REFERENCES users(id),
  payee_id    TEXT NOT NULL REFERENCES users(id),
  amount      REAL NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'awaiting_confirmation', -- | 'confirmed' | 'rejected'
  rejected_reason TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  confirmed_at TEXT
);
CREATE TABLE settlement_chain_parties (
  chain_id     TEXT NOT NULL REFERENCES settlement_chains(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id),
  account_id   TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  confirmed_at TEXT,
  PRIMARY KEY (chain_id, user_id)
);
ALTER TABLE settlements ADD COLUMN chain_id TEXT REFERENCES settlement_chains(id);
CREATE INDEX IF NOT EXISTS idx_settlements_chain ON settlements(chain_id);
```

A minimum-transfer plan (`GET /groups/:id/settle-plan`, `worker/lib/min-transfers.ts`)
routinely proposes a payment between two people who share no splits — the money
has to discharge two or more bilateral edges at once, and an intermediary's
books move although they neither paid nor received anything. `worker/routes/settlement-chains.ts`
executes that atomically:

- **One `settlements` row per hop**, grouped by `chain_id`, so every existing
  reader (history, undo, the Shared activity feed) keeps working on pairs. The
  payer's hop(s) carry the real cash leg; an intermediary's hop carries a
  non-cash netted leg (`is_non_cash`); the payee's receipt is `is_balance_only`
  — the same three leg shapes the bilateral path already writes, nothing new.
- **Consent: every party on the chain confirms**, each picking their own
  account. Before the last confirmation, only a no-op probe CAS has run against
  the splits it will discharge — the same shape `POST /settlements` uses while
  `awaiting_confirmation`. Any party's reject releases the whole chain.
- **`POST /settlements/:id/{confirm,reject}` and `DELETE /settlements/:id`
  refuse (409) when the row's `chain_id IS NOT NULL`** — a chain can never be
  dismantled one link at a time; `DELETE /settlement-chains/:id` is the only
  undo path for a chained row.
- Same CAS discipline as the bilateral path throughout (CLAUDE.md §3): hoist
  every read, compute the whole write set in JS, one `batch()`, inspect
  `meta.changes` on every guard, compensate every survivor on any miss, 409.

### CSV transfer linking additions (migration `0008_absorbed_import_hashes.sql`, PR #61)

Supports "Link as transfer" (docs/archive/csv-transfer-linking-plan.md): merging two
imported rows into one transfer deletes the money-in row, so its `import_hash`
is preserved here to keep duplicate detection working across statement
re-imports. Deleting the merged transfer cascades the hash away, letting a
re-import bring both legs back.

```sql
CREATE TABLE IF NOT EXISTS absorbed_import_hashes (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hash           TEXT NOT NULL,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, hash)
);
CREATE INDEX IF NOT EXISTS idx_absorbed_hashes_txn ON absorbed_import_hashes(transaction_id);
```

- `POST /transactions/check-duplicates` matches hashes in **either** the
  `transactions` table or this side table.
- `POST /transactions/:id/link-transfer` `{twinId}` merges an expense and its
  matching income on another account into one transfer (write access on both
  accounts; opposite directions; amounts equal within 1 cent; no splits or
  settlement links; fee/FX legs rejected in v1).

### AI-assisted merchant name resolution (migration `0012_merchant_corrections.sql` / `0013_` on Workers, docs/archive/flow-plan.md)

Memoizes AI-derived merchant-name corrections per user, so Claude is only ever
asked about a given bank narrative template once.

```sql
CREATE TABLE IF NOT EXISTS merchant_corrections (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  regex_guess    TEXT NOT NULL,
  corrected_name TEXT NOT NULL,
  created_at     TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, regex_guess)
);
```

- Resolution ladder, shared by both callers below (`resolveMerchantLadder` in
  `worker/routes/wallet.ts`): **regex guess** (`canonicalizeMerchantForDisplay`)
  → **`merchant_corrections` cache hit** (keyed on `correctionKey(guess)`, a
  trim/collapse/lower-case normalisation) → **the caller's own transaction
  history hit**, case-insensitive → **AI on the raw narrative**
  (`resolveMerchantsWithAI`, `worker/lib/anthropic.ts`, `claude-haiku-4-5`) →
  memoize the AI answer so the next occurrence of the same guess resolves free.
- `POST /merchants/resolve` `{items: [{raw, guess}]}` — called by CSV import
  (`CsvImport.tsx`) for every row whose merchant was split out of a narrative
  column, **before** category suggestion (suggestion groups by the final
  name, so this ordering is load-bearing). Returns
  `{resolutions: [{guess, name, source}], failedGuesses, failureReason?}`;
  always 200 — an unresolved guess keeps its regex value and is reported, never
  silently dropped (rule 13). `CsvReviewTable.tsx` marks an unresolved row with
  an icon; a manual merchant edit clears the marker.
- `POST /merchants/canonicalize` (bulk cleanup) runs the **same** ladder over
  every distinct stored merchant — the stored value is the raw input, its
  regex form is the first-stage guess — and the preview response gains
  `source` per row (`CanonicalizeMerchantsPage.tsx` shows it as a badge).
- Separate rate-limit bucket (`ai_rate_limit_merchant`, same 20/hour shape as
  category suggestion's `ai_rate_limit_suggest_categories`) so a large CSV
  import cannot exhaust the bulk-categorisation budget and the two AI features
  fail independently.
- Never affects `import_hash` (G11, [`feature-specs.md` §Wallet](feature-specs.md)): duplicate detection stays keyed on
  the raw narrative text captured before any resolution step runs.

### Goal target date + note (migration `0026_goal_target_date.sql` / `0025_goal_target_date.sql` on the server, FEAT-067)

```sql
ALTER TABLE goals ADD COLUMN target_date TEXT;  -- nullable ISO date (YYYY-MM-DD), no default
ALTER TABLE goals ADD COLUMN note        TEXT;  -- nullable card subtitle, trimmed <= 80 chars
```

- A goal's "saved" figure stays the linked account's balance (clamped to
  `[0, target]`) — no new table for contributions; they are derived from
  that account's monthly net inflow (`GET /goals/flows`, below).
- `target_date` drives the On track / Behind / Ahead status chip and the
  "needs $X/mo" figure (`src/modules/wallet/goals/projection.ts`). Paused is
  **derived** from flow history, never stored.
- `note` is the goal card's subtitle; `''` is normalized to `null` on write.
- `GET /goals/flows` (`worker/routes/wallet.ts`) returns, per goal-linked
  account visible to the user, monthly net inflow `{ accountId, month:
  'YYYY-MM', net }` — the same income/expense/transfer-out/transfer-in arms
  and `is_non_cash = 0` filter as `GET /accounts/balances`, bucketed by
  `substr(date, 1, 7)`.

### Task reminders (migration `0029_task_remind_at.sql` / `0028_task_remind_at.sql` on the server, FEAT-055)

```sql
ALTER TABLE tasks ADD COLUMN remind_at TEXT DEFAULT NULL; -- 'YYYY-MM-DDTHH:MM' in business time (Asia/Kuala_Lumpur)
CREATE INDEX IF NOT EXISTS idx_tasks_remind_at ON tasks(remind_at);
```

- A nudge, not a deadline: a task with `remind_at` and no `due_date` is never
  overdue. `POST`/`PATCH /tasks` accept `remindAt` (strict
  `YYYY-MM-DDTHH:MM`, else 400; `null` clears) and `GET` returns `remind_at`.
  Client type: `Task.remindAt`.
- Stored as business-clock text so it compares lexically with
  `businessMinuteStr()` (`worker/lib.ts`). `view=today` also returns open,
  undated tasks whose `remind_at` date is today.
- Delivery (`*/15 * * * *` cron → `runReminders`, `worker/scheduled.ts`): an
  open task with `remind_at <= now` and a date no older than yesterday is
  claimed in `push_sent_log` (`kind = 'reminder:<task id>'`, `sent_on` = the
  reminder's date; recipient = `COALESCE(assignee_id, user_id)`) and pushed
  payload-less to that user's live subscriptions. `notificationsFor` lists due
  reminders first ("Reminder: <content>" / "<n> reminders").
- `GET /tasks/:id/children` returns a task's direct children (the detail
  modal's checklist); the flat `view=` queries still hide undated, unassigned
  subtasks.

### Recurring pause + price tracking (migration `0027_recurring_pause_price.sql` / `0026_recurring_pause_price.sql` on the server, FEAT-068)

```sql
ALTER TABLE recurring_transactions ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recurring_transactions ADD COLUMN previous_amount REAL;      -- nullable, the amount before the last edit that changed it
ALTER TABLE recurring_transactions ADD COLUMN amount_changed_at TEXT;    -- nullable ISO date (YYYY-MM-DD) of that edit
```

- `paused` rules post nothing (`POST /recurring-transactions/process` adds
  `AND paused = 0`), notify nothing (`worker/lib/notifications.ts` bills-due
  query does the same) and count in no dashboard total
  (`src/modules/wallet/dashboard/insights.ts`'s `committedSplitCore` and
  `safeToSpend`, `Dashboard.tsx`'s Upcoming bills,
  `useNotificationBadges.ts`'s bills-due badge). `POST
  /recurring-transactions/:id/post` ("Post now") returns 409 on a paused rule.
  Resume keeps `next_due_date` as stored; an overdue date is caught up by the
  next boot sweep like any other rule.
- `previous_amount`/`amount_changed_at` are **not client-writable**. `PATCH
  /recurring-transactions/:id` stamps them server-side only when the request
  actually changes `amount` (old value, today's date) — this is price-rise
  source (b); source (a) matches a real charge against the rule and never
  touches these columns.

### Split rejection counter-offer (migration `0032_split_proposed_amount.sql` / `0031_` on the server)

```sql
ALTER TABLE transaction_splits ADD COLUMN proposed_amount REAL DEFAULT NULL;
```

- The debtor's counter-offer, set only by `POST /transactions/splits/:id/reject`
  when the body includes `proposedAmount`: a finite number, rounded to 2dp,
  strictly greater than 0 and strictly less than **this split's own
  `share_amount`** (not the transaction's gross — a multi-way split's gross is
  shared with other, unrelated claims), else 400. NULL on every row rejected
  without one, and on every pre-existing row.
- `POST /transactions/splits/:id/accept-proposal` is the payer agreeing to it:
  caller must own the transaction (404 otherwise, the usual non-disclosure
  rule); the split must be `status='rejected'` with `proposed_amount` set and
  `settled_amount` ~0, else 409.
  **The payer usually does have a row of their own** — every split mode but
  `'none'` writes one (`POST /transactions/:id/split`'s `equal`/`custom`
  branches) — and accepting a smaller debtor share shrinks it in the same
  `batch()`, recomputed as `gross − SUM(other non-rejected, non-owner shares)`
  so the rows keep summing to the gross; only `'none'` mode (no payer row) gets
  one inserted instead. There is no route that "enforces" this as a rule the
  caller must satisfy beforehand — this route computes and writes the correct
  payer figure itself.
  The invariant actually checked (JS preflight for a clear 409, then folded
  into the debtor UPDATE's own `WHERE` as a live subquery so it is re-verified
  against current data at commit time, not the possibly-stale JS read) is: the
  sum of every other non-rejected, non-owner share plus this `proposed_amount`
  must stay below the gross, so the payer's remainder stays positive. The
  payer-row write is guarded on the debtor row having actually landed as
  `approved` (statements in one `batch()` run sequentially inside one atomic
  transaction, so it sees that write); a mismatch after the batch is
  compensated by reverting the debtor row, the same CAS-plus-compensation
  idiom `POST /settlements` uses for its own guarded batch.
  The debtor row's guarded write sets `share_amount = proposed_amount`,
  `status = 'approved'` (paying implies agreeing, applied here one step early —
  see the Paying implies agreeing note below), clears `rejected_reason`,
  `rejected_at` and `proposed_amount`.
- Exposed on `GET /transactions/splits/mine` and `GET /transactions/:id/splits`
  alongside the existing rejection fields.

### Tasks tracked time (migration `0031_task_tracked_time.sql` / `0030_` on the server)

```sql
ALTER TABLE tasks ADD COLUMN tracked_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN timer_started_at TEXT DEFAULT NULL; -- UTC datetime('now') form; NULL = not running
```

- `tracked_minutes` is PATCHable (`trackedMinutes`, integer 0..100000, else 400).
  `timer_started_at` is **not** client-writable: only `POST /tasks/:id/timer/start`
  sets it and `.../timer/stop` clears it, adding `max(1, round(elapsed minutes))`
  to `tracked_minutes`. Elapsed is computed in SQL (`julianday`) from the stored
  UTC string, never taken from the client.
- Starting a timer stops any other running timer on tasks the caller owns or is
  assigned (banking its time) and lists them in `stoppedTimers` in the response.
  Both endpoints use `canActOnTask`; 409 if already running / not running.
- `POST /tasks/:id/complete` (completing, not un-completing) banks and clears a
  running timer in the same UPDATE.
- Types: `Task.trackedMinutes`, `Task.timerStartedAt` (`src/types/tasks.types.ts`).

### Habit "every N days" interval (migration `0030_habit_interval.sql` / `0029_habit_interval.sql` on the server)

```sql
ALTER TABLE habits ADD COLUMN interval_days INTEGER DEFAULT NULL; -- every N days (N>=2); NULL = use schedule
```

- A fixed cycle anchored on the habit's `created_at` business date: day D is due
  iff `D >= anchor` and `daysBetween(anchor, D) % interval_days === 0`.
- Mutually exclusive with `schedule`: `POST`/`PATCH /habits` store `schedule`
  NULL whenever `interval_days` is set (and clear `interval_days` when a weekday
  schedule is set). Accepted range is an integer 2..365, else 400. A linked
  (`wallet:no-spend`) habit cannot have one.
- `target_per_week` is derived as `ceil(7 / interval_days)` when an interval is
  set, so the weekly ring has a sensible denominator.

### Account last4 + transaction rules (migration `0033_account_last4_rules.sql` / `0032_` on the server)

```sql
ALTER TABLE accounts ADD COLUMN last4 TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS transaction_rules (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  position          INTEGER NOT NULL DEFAULT 0,
  enabled           INTEGER NOT NULL DEFAULT 1,
  match_account_id  TEXT DEFAULT NULL,
  match_category_id TEXT DEFAULT NULL,
  match_merchant    TEXT NOT NULL DEFAULT '',
  match_description TEXT NOT NULL DEFAULT '',   -- 0035: case-insensitive "contains"
  match_tags        TEXT NOT NULL DEFAULT '[]', -- 0035: JSON array, matches ANY
  exclude_category_ids TEXT NOT NULL DEFAULT '[]', -- 0042: JSON array, skips ANY
  exclude_tags      TEXT NOT NULL DEFAULT '[]', -- 0042: JSON array, skips ANY
  set_category_id   TEXT DEFAULT NULL,
  add_tags          TEXT NOT NULL DEFAULT '[]',
  split_user_id     TEXT DEFAULT NULL,
  split_percent     REAL DEFAULT NULL,
  created_at        TEXT DEFAULT (datetime('now')),
  updated_at        TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_transaction_rules_user ON transaction_rules(user_id, position);
```

- `accounts.last4` disambiguates two cards on the same issuer in the UI, without
  storing a full card number. `''` means "not set". `POST`/`PATCH /accounts`
  (`worker/routes/wallet.ts`) reject anything else that isn't exactly 4 digits
  ("last 4 digits must be exactly 4 digits", 400), and reject a non-empty value
  that collides with another account **owned by the same caller**
  ("Another of your accounts already uses ••NNNN", 409) — a collision across
  different users is fine. `GET /accounts` returns it on both owned and
  shared-in rows via its existing `SELECT *`.
- `transaction_rules` is a caller's own ordered list of auto-categorise/
  auto-tag/auto-split rules (`worker/routes/rules.ts`; `GET`/`POST /rules`,
  `PATCH`/`DELETE /rules/:id`). **Deliberately no FK** from
  `match_account_id`/`match_category_id`/`set_category_id` to
  `accounts`/`categories`: those tables cascade-delete their own children, and
  a rule referencing one is not that row's child — an FK would silently
  delete the rule the moment the referenced account/category is removed.
  Instead the API treats a dangling reference as "this condition/action no
  longer applies", and the rule itself survives.
  - `GET /rules/split-suggestions` proposes split rules from the caller's last
    two years of split expenses (`worker/lib/split-suggestions.ts`). Read-only
    and derived: nothing is stored until one is accepted as an ordinary rule.
    A dismissal is a `settings` row, `split_suggestion_dismissed:<id>`.
  - `POST /rules` takes an optional `beforeRuleId` to insert ahead of one of the
    caller's own rules; without it a new rule goes last.
  - A rule needs **at least one condition** (`matchAccountId`,
    `matchCategoryId`, or a non-empty `matchMerchant`, `matchDescription` or
    `matchTags`) and **at least one
    action** (`setCategoryId`, a non-empty `addTags`, or a
    `splitUserId`+`splitPercent` pair) — checked against the MERGED row on a
    PATCH, so clearing a rule's only condition/action in an otherwise-valid
    partial update is still rejected.
  - `excludeCategoryIds` (1–50 of the caller's own categories) and
    `excludeTags` (same shape as `matchTags`) narrow a rule and never count as
    its condition; `null` clears them. An uncategorised transaction is not
    excluded by category. A rule that excludes its own `matchCategoryId`,
    `setCategoryId` or one of its `matchTags` is a 400.
  - `addTags` is 1–10 strings, each 1–40 characters, stored as a JSON array
    in `add_tags` (same convention as `transactions.tag` — see §6 above).
  - `matchAccountId` must be an account the caller can write to (own or a
    writable share); `matchCategoryId`/`setCategoryId` must be categories the
    caller can see (categories have no sharing, so this is ownership);
    `splitUserId` must be a co-group member other than the caller, paired
    with `splitPercent` strictly between 0 and 100 — both present or both
    absent.
  - `GET /rules` returns raw DB rows (snake_case, `enabled`/`split_percent`
    etc. as stored, `add_tags` as its JSON-array *text*, unparsed) ordered by
    `position, created_at` — the same convention `GET /budgets` and
    `GET /recurring-transactions` use. New rules append at `position =
    max(position) + 1`.
  - `POST /transactions/:id/split`'s `recipientId` check for "co-group member"
    (`coGroupUserIds`, `worker/lib/sharing.ts`) is the same helper
    `splitUserId` is validated against here.

### Import history (migration `0034_import_batches.sql` / `0033_` on the server)

```sql
CREATE TABLE IF NOT EXISTS import_batches (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id  TEXT NOT NULL,
  source_name TEXT NOT NULL DEFAULT '',
  kind        TEXT NOT NULL DEFAULT 'csv',   -- 'csv' | 'photo'
  moved_at    TEXT DEFAULT NULL,
  created_at  TEXT DEFAULT (datetime('now'))
);
ALTER TABLE transactions ADD COLUMN import_batch_id TEXT DEFAULT NULL;
```

One row per committed import, written by `POST /transactions/import` when the
body carries `batch`. Row count and totals are derived from
`transactions.import_batch_id`, never stored. `worker/routes/imports.ts` lists
batches (`GET /imports`), moves one (`POST /imports/:id/move` — only rows still
in the batch's account move) and undoes one (`DELETE /imports/:id`, refused
once any split on its rows is settled). `import_batch_id` has no FK: removing a
batch row must never cascade into deleting transactions. Imports made before
this migration have no batch.

### `push_sent_log` kinds (no DDL change)

`push_sent_log (user_id, kind, sent_on)` (PK on all three, migration
`0020_push_subscriptions.sql`) holds two kinds of rows:

- `morning` / `evening` — the scheduled digest's once-per-slot-per-day guard.
- `nudge:<taskId>` — a task nudge (`POST /api/tasks/:id/nudge`). `user_id` is the
  **assignee** (the person being pinged), `sent_on` is the business-timezone day.
  The PK is the one-nudge-per-task-per-day guard (`ON CONFLICT DO NOTHING`,
  `meta.changes === 0` → 409 "Already nudged today"). `notificationsFor()` reads
  today's `nudge:%` rows back, joined to tasks still open and still assigned to
  that user. `GET /api/tasks/nudged-today` returns the caller's own nudged task
  ids (joined through `tasks.user_id`) so the UI can show "Nudged" after a reload.

---

## 7. TypeScript Types

```typescript
// ── tasks.types.ts ──────────────────────────────────
export interface Task {
  id: string
  parentId: string | null
  content: string
  note: string
  isCompleted: boolean
  isCollapsed: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
  children?: Task[]           // populated in-memory, not in DB
}

// ── wallet.types.ts ─────────────────────────────────
export interface Account {
  id: string
  name: string
  description: string
  currency: string
  type: 'cash' | 'card' | 'e-wallet' | 'bank' | 'investment' | 'other'
  color: string
  icon: string
  openingBalance: number                 // starting balance; included in the computed balance
  last4: string                          // '' or exactly 4 digits; unique among the owner's OWN accounts
  createdAt: string
  // Sharing (Phase 5b) — populated only on accounts shared in from another user:
  isShared?: boolean
  sharedByUserId?: string | null
  sharedByUsername?: string | null
  canWrite?: number                      // 0 | 1; only present on shared-in accounts
}

export type TransactionType = 'income' | 'expense' | 'transfer'

export interface Transaction {
  id: string
  accountId: string
  destinationAccountId: string | null   // only set when type === 'transfer'
  date: string                           // YYYY-MM-DD
  merchant: string
  description: string
  amount: number                         // always positive
  type: TransactionType
  categoryId: string | null
  tags: string[]                         // multiple free-text tags; stored in the DB `tag` column as a JSON array
  importHash: string                     // '' for manual entries; hash for CSV imports
  createdAt: string
  updatedAt: string
  hasSplits?: boolean                    // true when this transaction has been split with a group member
}

export interface Category {
  id: string
  name: string
  icon: string
  color: string
  type: 'income' | 'expense' | 'both'
}

export interface DailyGroup {
  date: string
  transactions: Transaction[]
  totalIncome: number
  totalExpense: number
  // Note: transfer transactions are excluded from totalIncome and totalExpense
}

export type RecurrenceFrequency = 'weekly' | 'monthly'

// ── FEAT-068 ─────────────────────────────────────────
export interface RecurringTransaction {
  id: string
  accountId: string
  amount: number
  merchant: string
  type: TransactionType
  categoryId: string | null
  frequency: RecurrenceFrequency
  nextDueDate: string
  paused: boolean               // post/notify/count nothing while true
  previousAmount: number | null // amount before the last edit that changed it, server-set
  amountChangedAt: string | null // YYYY-MM-DD of that edit, server-set
  createdAt: string
  updatedAt: string
}

// ── FEAT-067 ─────────────────────────────────────────
export interface Goal {
  id: string
  name: string
  targetAmount: number
  accountId: string
  targetDate: string | null  // YYYY-MM-DD, nullable
  note: string | null        // trimmed, <= 80 chars, '' stored as null
  createdAt: string
  updatedAt: string
}

export interface GoalFlow {
  accountId: string
  month: string  // YYYY-MM
  net: number
}
```

---

## 8. Environment Variables

### `.env.example` (commit this file, not `.env.local`)
```
# Anthropic — get from console.anthropic.com
# Phase 1–3 (local): user enters key in the app UI; stored in the settings table.
# Phase 4 (cloud): move to a Vercel environment variable, called via Edge Function only.
VITE_ANTHROPIC_API_KEY=

# Supabase — Phase 4 only. Leave blank until Phase 4.
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

### `.env.local` (never commit — add to .gitignore)
```
VITE_ANTHROPIC_API_KEY=sk-ant-api03-...
```

**Security note:** In local phase, the API key lives in `.env.local` (Vite exposes it to the browser). This is acceptable for personal local use only. In Phase 4 (cloud hosting), the key moves to a Vercel environment variable and is called exclusively from a server-side Edge Function — it must never appear in the browser bundle. Enforce this before deploying.

---
