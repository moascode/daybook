import { Hono } from 'hono'
import type { AppEnv, Env } from '../types.ts'
import {
  businessDatePlus,
  newId,
  normalizeBind,
  ownedIdSet,
  ownsAllRefs,
  splitEqually,
  todayStr,
  updateRow,
  updateRowStmt,
} from '../lib.ts'
import {
  canWriteAccount,
  coGroupUserIds,
  EFFECTIVE_AMOUNT_SQL, SPEND_ROWS_SQL, SPEND_SIGN_SQL,
  isGroupMember,
  visibleAccountIds,
  writableAccountIds,
} from '../lib/sharing.ts'
import { amountMatch, parseAmountQuery } from '../lib/amount-search.ts'
import { canonicalMerchant, canonicalizeMerchantForDisplay, correctionKey, buildDuplicateKey } from '../lib/merchant.ts'
import { builtinCategory } from '../lib/merchant-map.ts'
import { overRateLimit } from '../lib/rate-limit.ts'
import { isValidIsoDate } from '../lib/iso-date.ts'
import { insertTransactionStmt } from '../lib/insert-transaction.ts'
import { CAPTURE_DATE_WINDOW_DAYS } from '../lib/duplicate-window.ts'
import { requireRecentAuth } from '../lib/step-up.ts'
import {
  suggestCategoriesWithAI,
  resolveMerchantsWithAI,
  parseComposerWithAI,
  parsePhotoImportWithAI,
  type CategorySuggestion,
  type PhotoImportKind,
} from '../lib/anthropic.ts'

// Port of server/routes/wallet.ts. Being the largest route module by far
// (1,461 lines, 68 .prepare() sites), it lands in increments:
//
//   Part A (this)  accounts, account shares, categories, tags
//   Part B         transactions — list/export/import/CRUD/link-transfer/splits
//   Part C         budgets, recurring transactions, goals
//
// Split by concern rather than by line count: Part A has no db.transaction()
// sites at all, so it is a pure mechanical port and a safe place to prove the
// account-visibility helpers behave the same on D1.
export const wallet = new Hono<AppEnv>()

// ── Accounts ─────────────────────────────────────────

const ACCOUNT_COLS: Record<string, string> = {
  name: 'name',
  description: 'description',
  currency: 'currency',
  type: 'type',
  color: 'color',
  icon: 'icon',
  openingBalance: 'opening_balance',
  creditLimit: 'credit_limit',
  statementDay: 'statement_day',
  last4: 'last4',
}

const ACCOUNT_TYPES = new Set(['cash', 'card', 'e-wallet', 'bank', 'investment', 'other'])

// B-21/CD-11: validate account fields on both create and edit so the API can't
// store a blank name or a non-numeric opening balance (which SQLite would then
// silently coerce to 0 in the balance sum) the way the UI forms already prevent.
function accountInputError(b: Record<string, unknown>, partial: boolean): string | null {
  const has = (k: string) => k in b
  if (!partial || has('name')) {
    if (typeof b.name !== 'string' || !b.name.trim()) return 'name is required'
  }
  if (has('type') && (typeof b.type !== 'string' || !ACCOUNT_TYPES.has(b.type))) {
    return 'type must be one of: cash, card, e-wallet, bank, investment, other'
  }
  if (has('openingBalance')) {
    const n =
      typeof b.openingBalance === 'number' || typeof b.openingBalance === 'string'
        ? Number(b.openingBalance)
        : NaN
    if (!Number.isFinite(n)) return 'openingBalance must be a number'
  }
  if (has('creditLimit') && b.creditLimit !== null) {
    const n =
      typeof b.creditLimit === 'number' || typeof b.creditLimit === 'string'
        ? Number(b.creditLimit)
        : NaN
    if (!Number.isFinite(n) || n <= 0) return 'creditLimit must be a positive number, or null to clear it'
  }
  if (has('statementDay') && b.statementDay !== null) {
    const n = typeof b.statementDay === 'number' || typeof b.statementDay === 'string' ? Number(b.statementDay) : NaN
    if (!Number.isInteger(n) || n < 1 || n > 31) return 'statementDay must be an integer 1-31, or null to clear it'
  }
  if (has('last4') && b.last4 !== '' && !(typeof b.last4 === 'string' && /^\d{4}$/.test(b.last4))) {
    return 'last 4 digits must be exactly 4 digits'
  }
  return null
}

/**
 * True if another account OWNED by this user already carries this non-empty
 * last4. `excludeId` lets PATCH skip the row being edited. Cross-user
 * collisions are allowed — only the caller's own accounts must stay distinct,
 * since last4 exists purely to disambiguate the caller's own cards.
 */
async function last4TakenByAnother(
  db: D1Database,
  userId: string,
  last4: string,
  excludeId?: string,
): Promise<boolean> {
  if (!last4) return false
  const row = excludeId
    ? await db
        .prepare('SELECT 1 AS ok FROM accounts WHERE user_id = ? AND last4 = ? AND id != ?')
        .bind(userId, last4, excludeId)
        .first()
    : await db
        .prepare('SELECT 1 AS ok FROM accounts WHERE user_id = ? AND last4 = ?')
        .bind(userId, last4)
        .first()
  return !!row
}

/** Body reader shared by every write route here. */
const body = async (c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> =>
  ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>

wallet.get('/accounts', async (c) => {
  const userId = c.get('userId')

  const own = await c.env.DB.prepare(
    `SELECT *, 0 AS is_shared, NULL AS shared_by_user_id, NULL AS shared_by_username
     FROM accounts WHERE user_id = ? ORDER BY created_at ASC`,
  )
    .bind(userId)
    .all()

  // Shared-in accounts (visible via a group the user belongs to).
  const shared = await c.env.DB.prepare(
    `SELECT a.*, 1 AS is_shared, a.user_id AS shared_by_user_id, u.username AS shared_by_username,
            MAX(acs.can_write) AS can_write
     FROM account_shares acs
     JOIN groups g ON g.id = acs.group_id
     JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
     JOIN accounts a ON a.id = acs.account_id
     JOIN users u ON u.id = a.user_id
     WHERE a.user_id != ?
     GROUP BY a.id
     ORDER BY a.created_at ASC`,
  )
    .bind(userId, userId)
    .all()

  return c.json([...own.results, ...shared.results])
})

wallet.post('/accounts', async (c) => {
  const b = await body(c)
  const err = accountInputError(b, false)
  if (err) return c.json({ error: err }, 400)

  const userId = c.get('userId')
  const last4 = typeof b.last4 === 'string' ? b.last4 : ''
  if (await last4TakenByAnother(c.env.DB, userId, last4)) {
    return c.json({ error: 'Another of your accounts already uses ••' + last4 }, 409)
  }

  const row = await c.env.DB.prepare(
    `INSERT INTO accounts
       (id, user_id, name, description, currency, type, color, icon, opening_balance, credit_limit, statement_day, last4, created_at)
     VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     RETURNING *`,
  )
    // userId, name, description, currency, type, color, icon, openingBalance, creditLimit, statementDay, last4
    .bind(
      userId,
      b.name,
      b.description ?? '',
      b.currency ?? 'MYR',
      b.type ?? 'cash',
      b.color ?? '#1D9E75',
      b.icon ?? 'wallet',
      normalizeBind(b.openingBalance ?? 0),
      normalizeBind(b.creditLimit ?? null),
      normalizeBind(b.statementDay ?? null),
      last4,
    )
    .first()

  return c.json(row, 201)
})

wallet.patch('/accounts/:id', async (c) => {
  const b = await body(c)
  const err = accountInputError(b, true)
  if (err) return c.json({ error: err }, 400)

  if ('last4' in b && typeof b.last4 === 'string' && b.last4) {
    if (await last4TakenByAnother(c.env.DB, c.get('userId'), b.last4, c.req.param('id'))) {
      return c.json({ error: 'Another of your accounts already uses ••' + b.last4 }, 409)
    }
  }

  // accounts has no updated_at column.
  const row = await updateRow(
    c.env.DB,
    'accounts',
    c.req.param('id'),
    c.get('userId'),
    ACCOUNT_COLS,
    b,
    { touchUpdatedAt: false },
  )
  if (!row) return c.json({ error: 'account not found' }, 404)
  return c.json(row)
})

wallet.delete('/accounts/:id', requireRecentAuth, async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')

  const acct = await c.env.DB.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first()
  if (!acct) return c.body(null, 204) // idempotent: nothing owned to delete

  // B-05: deleting an account cascades its transactions (and their splits) away.
  // Don't let that silently erase live household debts or other members' history.
  const outstandingSplit = await c.env.DB.prepare(
    `SELECT 1 AS ok FROM transaction_splits ts
     JOIN transactions t ON t.id = ts.transaction_id
     WHERE t.account_id = ? AND ts.settled_at IS NULL AND ts.user_id != t.user_id
     LIMIT 1`,
  )
    .bind(id)
    .first()
  if (outstandingSplit) {
    return c.json(
      { error: 'settle the outstanding splits on this account before deleting it' },
      409,
    )
  }

  const othersTxn = await c.env.DB.prepare(
    'SELECT 1 AS ok FROM transactions WHERE account_id = ? AND user_id != ? LIMIT 1',
  )
    .bind(id, userId)
    .first()
  if (othersTxn) {
    return c.json(
      { error: 'this shared account has transactions from other members; unshare it first' },
      409,
    )
  }

  await c.env.DB.prepare('DELETE FROM accounts WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .run()
  return c.body(null, 204)
})

// C1: All visible account balances in one query. The per-account math below
// (`/:id/balance`) is the reference — the CASE arms here must stay equivalent:
// balance = opening balance + income − expense − transfers out + transfers in.
//
// Registered before `/accounts/:id/balance`; the two do not collide (2 segments
// vs 3) but keeping the original order avoids relying on that.
wallet.get('/accounts/balances', async (c) => {
  const visible = await visibleAccountIds(c.env.DB, c.get('userId'))
  if (visible.length === 0) return c.json([])

  const placeholders = visible.map(() => '?').join(', ')
  const { results } = await c.env.DB.prepare(
    `SELECT a.id,
            COALESCE(a.opening_balance, 0)
            -- is_non_cash rows are excluded HERE and nowhere else: a netted
            -- settlement is real spending (it stays in the list, the dashboard,
            -- reports and budgets) but no money left the account, so counting it
            -- would walk the balance down by a debt that was paid in kind.
            + COALESCE((SELECT SUM(CASE t.type
                                     WHEN 'income' THEN t.amount
                                     WHEN 'expense' THEN -t.amount
                                     WHEN 'transfer' THEN -t.amount
                                     ELSE 0 END)
                        FROM transactions t
                        WHERE t.account_id = a.id AND t.is_non_cash = 0), 0)
            -- is_non_cash = 0 belongs on the incoming leg too. Nothing writes a
            -- non-cash transfer today (settlement legs are only income/expense),
            -- so this arm was equivalent by luck rather than by construction —
            -- and the per-account route below applies the filter to all four
            -- arms. Left as it was, the first non-cash transfer would make the
            -- two routes disagree about one account's balance.
            + COALESCE((SELECT SUM(t.amount)
                        FROM transactions t
                        WHERE t.destination_account_id = a.id AND t.type = 'transfer'
                          AND t.is_non_cash = 0), 0)
            AS balance
     FROM accounts a
     WHERE a.id IN (${placeholders})`,
  )
    .bind(...visible)
    .all()

  return c.json(results)
})

// Balance = opening balance + income − expense − transfers out + transfers in.
// Kept for per-card fetches (AccountCard) — see the batched route above.
wallet.get('/accounts/:id/balance', async (c) => {
  const id = c.req.param('id')

  // Allow both own accounts and shared-in accounts.
  const visible = await visibleAccountIds(c.env.DB, c.get('userId'))
  if (!visible.includes(id)) return c.json({ error: 'account not found' }, 404)

  const acct = await c.env.DB.prepare('SELECT opening_balance FROM accounts WHERE id = ?')
    .bind(id)
    .first<{ opening_balance: number }>()
  if (!acct) return c.json({ error: 'account not found' }, 404)

  // The server ran four separate queries through a helper bound with a named
  // @id. One query with four conditional sums replaces them: same arithmetic,
  // one round trip instead of four — which matters more on D1 than it did
  // in-process.
  //
  // `id` is bound six times rather than reusing `?1`, matching the decision in
  // lib/sharing.ts: the numbered-parameter form is not exercised anywhere in
  // this codebase, and this query decides an account balance.
  const totals = await c.env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN account_id = ? AND type = 'income'   THEN amount END), 0) AS income,
       COALESCE(SUM(CASE WHEN account_id = ? AND type = 'expense'  THEN amount END), 0) AS expense,
       COALESCE(SUM(CASE WHEN account_id = ? AND type = 'transfer' THEN amount END), 0) AS transfer_out,
       COALESCE(SUM(CASE WHEN destination_account_id = ? AND type = 'transfer' THEN amount END), 0) AS transfer_in
     FROM transactions
     -- is_non_cash excluded, exactly as in the batched route above: real
     -- spending, but no money moved, so it must not touch a balance.
     WHERE is_non_cash = 0 AND (account_id = ? OR destination_account_id = ?)`,
  )
    .bind(id, id, id, id, id, id)
    .first<{ income: number; expense: number; transfer_out: number; transfer_in: number }>()

  const opening = acct.opening_balance ?? 0
  return c.json({
    balance:
      opening +
      (totals?.income ?? 0) -
      (totals?.expense ?? 0) -
      (totals?.transfer_out ?? 0) +
      (totals?.transfer_in ?? 0),
  })
})

// ── Account shares ────────────────────────────────────

/** Every share route is owner-only: shares are granted by the account's owner. */
async function ownedAccount(
  db: D1Database,
  id: string,
  userId: string,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first()
  return !!row
}

wallet.get('/accounts/:id/shares', async (c) => {
  const id = c.req.param('id')
  if (!(await ownedAccount(c.env.DB, id, c.get('userId')))) {
    return c.json({ error: 'account not found' }, 404)
  }
  const { results } = await c.env.DB.prepare(
    `SELECT acs.account_id, acs.group_id, acs.can_write, acs.shared_at, g.name AS group_name
     FROM account_shares acs
     JOIN groups g ON g.id = acs.group_id
     WHERE acs.account_id = ?`,
  )
    .bind(id)
    .all()
  return c.json(results)
})

wallet.post('/accounts/:id/shares', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')
  if (!(await ownedAccount(c.env.DB, id, userId))) {
    return c.json({ error: 'account not found' }, 404)
  }

  const b = await body(c)
  const groupId = b.groupId
  if (!groupId) return c.json({ error: 'groupId is required' }, 400)

  if (!(await isGroupMember(c.env.DB, userId, String(groupId)))) {
    return c.json({ error: 'you must be a member of the group' }, 403)
  }

  const row = await c.env.DB.prepare(
    `INSERT OR REPLACE INTO account_shares (account_id, group_id, can_write, shared_at)
     VALUES (?, ?, ?, datetime('now'))
     RETURNING *`,
  )
    .bind(id, groupId, b.canWrite ? 1 : 0)
    .first()
  return c.json(row, 201)
})

wallet.patch('/accounts/:id/shares/:groupId', async (c) => {
  const id = c.req.param('id')
  if (!(await ownedAccount(c.env.DB, id, c.get('userId')))) {
    return c.json({ error: 'account not found' }, 404)
  }
  const b = await body(c)
  const row = await c.env.DB.prepare(
    'UPDATE account_shares SET can_write = ? WHERE account_id = ? AND group_id = ? RETURNING *',
  )
    .bind(b.canWrite ? 1 : 0, id, c.req.param('groupId'))
    .first()
  if (!row) return c.json({ error: 'share not found' }, 404)
  return c.json(row)
})

wallet.delete('/accounts/:id/shares/:groupId', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')
  const groupId = c.req.param('groupId')

  if (!(await ownedAccount(c.env.DB, id, userId))) {
    return c.json({ error: 'account not found' }, 404)
  }
  // C-10: verify the caller is a member of the group being unshared from.
  if (!(await isGroupMember(c.env.DB, userId, groupId))) {
    return c.json({ error: 'you are not a member of this group' }, 403)
  }

  await c.env.DB.prepare('DELETE FROM account_shares WHERE account_id = ? AND group_id = ?')
    .bind(id, groupId)
    .run()
  return c.body(null, 204)
})

// ── Categories ────────────────────────────────────────

wallet.get('/categories', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM categories WHERE user_id = ? ORDER BY type ASC, name ASC',
  )
    .bind(c.get('userId'))
    .all()
  return c.json(results)
})

wallet.post('/categories', async (c) => {
  const b = await body(c)
  if (!b.name || typeof b.name !== 'string' || !b.name.trim()) {
    return c.json({ error: 'name is required' }, 400)
  }
  const validTypes = new Set(['income', 'expense', 'both'])
  if (typeof b.type !== 'string' || !validTypes.has(b.type)) {
    return c.json({ error: 'type must be income, expense, or both' }, 400)
  }

  const row = await c.env.DB.prepare(
    `INSERT INTO categories (id, user_id, name, icon, color, type)
     VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?)
     RETURNING *`,
  )
    // userId, name, icon, color, type
    .bind(c.get('userId'), b.name.trim(), b.icon ?? 'tag', b.color ?? '#378ADD', b.type)
    .first()
  return c.json(row, 201)
})

wallet.get('/categories/:id/usage', async (c) => {
  const row = await c.env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM transactions WHERE category_id = ? AND user_id = ?',
  )
    .bind(c.req.param('id'), c.get('userId'))
    .first<{ cnt: number }>()
  return c.json({ count: row?.cnt ?? 0 })
})

wallet.delete('/categories/:id', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')
  const cat = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first()
  if (!cat) return c.json({ error: 'category not found' }, 404)

  await c.env.DB.prepare('DELETE FROM categories WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .run()
  return c.body(null, 204)
})

// ── Tags ──────────────────────────────────────────────

wallet.get('/tags', async (c) => {
  // `tag` holds a JSON array despite the singular column name (see CLAUDE.md §6).
  // json_each() throws on a non-array, hence the json_valid/json_type guards —
  // migrations 0002/0003 normalised the legacy rows that used to break this.
  const { results } = await c.env.DB.prepare(
    `SELECT DISTINCT je.value AS tag
     FROM transactions t, json_each(t.tag) je
     WHERE t.user_id = ? AND json_valid(t.tag) AND json_type(t.tag) = 'array' AND t.tag != '[]'
     ORDER BY je.value`,
  )
    .bind(c.get('userId'))
    .all<{ tag: string }>()
  return c.json(results.map((r) => r.tag))
})

// ── Shared transaction helpers ───────────────────────
// insertTransaction is used by the recurring-rule routes below and by the
// transaction routes in Part B.

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Non-empty string from a query param, else undefined. */
const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v : undefined

// ── Transactions ─────────────────────────────────────

const TRANSACTION_COLS: Record<string, string> = {
  accountId: 'account_id',
  destinationAccountId: 'destination_account_id',
  date: 'date',
  merchant: 'merchant',
  description: 'description',
  amount: 'amount',
  type: 'type',
  categoryId: 'category_id',
  tag: 'tag',
  // So a statement row that replaces an existing entry keeps re-import dedup.
  importHash: 'import_hash',
}

// C2: transaction payload validation. `partial` (PATCH) only checks fields
// present in the body; `existing` supplies the row's current values so the
// cross-field transfer rule still holds after a partial update.
const TXN_TYPES = new Set(['income', 'expense', 'transfer'])

function transactionInputError(
  b: Record<string, unknown>,
  opts: {
    partial?: boolean
    existing?: { type: string; account_id: string; destination_account_id: string | null }
  } = {},
): string | null {
  const partial = opts.partial ?? false
  const has = (k: string) => k in b && b[k] !== undefined

  if (!partial || has('type')) {
    if (typeof b.type !== 'string' || !TXN_TYPES.has(b.type)) {
      return 'type must be income, expense, or transfer'
    }
  }
  if (!partial || has('amount')) {
    const amt =
      typeof b.amount === 'number' || typeof b.amount === 'string' ? Number(b.amount) : NaN
    if (!Number.isFinite(amt) || amt <= 0) return 'amount must be a positive number'
  }
  if (!partial || has('date')) {
    if (!isValidIsoDate(b.date)) {
      return 'date must be an ISO date (YYYY-MM-DD)'
    }
  }
  if (!partial || has('accountId')) {
    if (typeof b.accountId !== 'string' || b.accountId.length === 0) {
      return 'accountId is required'
    }
  }

  // Transfers need a destination distinct from the source account.
  const type = has('type') ? b.type : opts.existing?.type
  const accountId = has('accountId') ? b.accountId : opts.existing?.account_id
  const dest = has('destinationAccountId')
    ? b.destinationAccountId
    : opts.existing?.destination_account_id
  if (type === 'transfer') {
    if (typeof dest !== 'string' || dest.length === 0) {
      return 'transfer requires a destinationAccountId'
    }
    if (dest === accountId) {
      return 'transfer destination must differ from the source account'
    }
  }
  return null
}

/**
 * view scoping ('mine' | 'shared-with-me' | 'shared-with-others' | 'all'),
 * shared by GET /transactions and GET /transactions/export so the exported rows
 * always match the on-screen selection (§1.2).
 *
 * The server built a named-parameter object here. D1 is positional, so this
 * **pushes its binds onto `binds` in exactly the order its placeholders appear
 * in the returned SQL** — and every caller must keep appending conditions and
 * binds in lockstep after it. Getting that order wrong silently filters by the
 * wrong value rather than erroring, which is why the filter builders below
 * always push the two together.
 */
async function viewConditionSingle(
  db: D1Database,
  userId: string,
  view: string,
  alias: string,
  binds: unknown[],
): Promise<string> {
  if (view === 'mine') {
    binds.push(userId)
    return `${alias}.user_id = ?`
  }
  if (view === 'shared-with-me') {
    // Transactions created by others where I have a split line.
    binds.push(userId, userId)
    return `${alias}.user_id != ? AND EXISTS (SELECT 1 FROM transaction_splits ts WHERE ts.transaction_id = ${alias}.id AND ts.user_id = ? AND ts.status != 'rejected')`
  }
  if (view === 'shared-with-others') {
    // My transactions that have been shared with others.
    binds.push(userId, userId)
    return `${alias}.user_id = ? AND EXISTS (SELECT 1 FROM transaction_splits ts WHERE ts.transaction_id = ${alias}.id AND ts.user_id != ? AND ts.status != 'rejected')`
  }
  // All visible: own transactions + transactions on shared accounts + anything
  // split with me.
  //
  // §5.1: the split branch is new. "All" previously covered own rows and rows on
  // accounts shared into a group, which sounds complete but is not — a split
  // grants no account-level visibility. With account_shares empty (the live
  // state) those two sets are disjoint from the recipient's splits, so "All"
  // showed a recipient nothing at any date range while "Shared with me" showed
  // the rows. The pills read as nested and were not.
  //
  // W3 will narrow this to non-rejected splits once transaction_splits.status
  // exists; until then every split row counts, which is the same thing.
  const visible = await visibleAccountIds(db, userId)
  // W3: a rejected claim stops existing for the recipient — that is the point of
  // rejecting. It also stops badging the payer's row as split (has_splits below).
  const splitClause = `EXISTS (SELECT 1 FROM transaction_splits ts WHERE ts.transaction_id = ${alias}.id AND ts.user_id = ? AND ts.status != 'rejected')`
  if (visible.length === 0) {
    binds.push(userId, userId)
    return `(${alias}.user_id = ? OR ${splitClause})`
  }
  const placeholders = visible.map(() => '?').join(', ')
  // Bind order tracks placeholder order: own, account_id, destination, split.
  binds.push(userId, ...visible, ...visible, userId)
  return `(${alias}.user_id = ? OR ${alias}.account_id IN (${placeholders}) OR ${alias}.destination_account_id IN (${placeholders}) OR ${splitClause})`
}

/**
 * Multi-select wrapper over {@link viewConditionSingle}. Every non-'all' view
 * OR-composes cleanly (each is its own membership test), so multiple selected
 * views become "matches any of these" — e.g. ['mine','shared-with-me'] shows
 * both without double-counting a row that happens to satisfy both. No
 * selection, or 'all' among the selection, falls back to the single 'all'
 * condition rather than OR-ing 'all' in literally (which would be correct but
 * wasteful — 'all' already subsumes every other branch).
 */
async function viewCondition(
  db: D1Database,
  userId: string,
  views: string[],
  alias: string,
  binds: unknown[],
): Promise<string> {
  const selected = [...new Set(views.filter((v) => v && v !== 'all'))]
  if (selected.length === 0) {
    return viewConditionSingle(db, userId, 'all', alias, binds)
  }
  if (selected.length === 1) {
    return viewConditionSingle(db, userId, selected[0], alias, binds)
  }
  const parts: string[] = []
  for (const v of selected) {
    parts.push(await viewConditionSingle(db, userId, v, alias, binds))
  }
  return `(${parts.join(' OR ')})`
}

/** Tag values from a repeatable `tags` query param. */
function tagsFrom(c: { req: { queries: (k: string) => string[] | undefined } }): string[] {
  return (c.req.queries('tags') ?? []).filter((t) => typeof t === 'string' && t.length > 0)
}

/** Values from any repeatable query param (type/categoryId/accountId/view). */
function multiFrom(c: { req: { queries: (k: string) => string[] | undefined } }, key: string): string[] {
  return (c.req.queries(key) ?? []).filter((t) => typeof t === 'string' && t.length > 0)
}

/**
 * Shared filter builder for the list and export routes. Appends to `conditions`
 * and `binds` together so their order can never drift apart.
 */
function applyFilters(
  c: { req: { query: (k: string) => string | undefined; queries: (k: string) => string[] | undefined } },
  userId: string,
  alias: string,
  conditions: string[],
  binds: unknown[],
): void {
  const col = (name: string) => `${alias}.${name}`

  const dateFrom = str(c.req.query('dateFrom'))
  if (dateFrom) { conditions.push(`${col('date')} >= ?`); binds.push(dateFrom) }

  const dateTo = str(c.req.query('dateTo'))
  if (dateTo) { conditions.push(`${col('date')} <= ?`); binds.push(dateTo) }

  // The Imports page's batch detail (worker/routes/imports.ts).
  const importBatchId = str(c.req.query('importBatchId'))
  if (importBatchId) { conditions.push(`${col('import_batch_id')} = ?`); binds.push(importBatchId) }

  // Multi-select: a transaction matching ANY selected type is returned.
  const types = multiFrom(c, 'type').filter((t) => t !== 'all')
  if (types.length > 0) {
    conditions.push(`${col('type')} IN (${types.map(() => '?').join(', ')})`)
    binds.push(...types)
  }

  // Multi-select. Sentinel '__uncategorised__' for "no category set" — must
  // match UNCATEGORISED in src/modules/wallet/dashboard/insights.ts.
  // category_id has no real row with this value, so `IN (...)` can't express
  // it; it gets its own OR'd clause alongside the real ids.
  const categoryIds = multiFrom(c, 'categoryId')
  if (categoryIds.length > 0) {
    const realIds = categoryIds.filter((id) => id !== '__uncategorised__')
    const clauses: string[] = []
    if (realIds.length > 0) {
      clauses.push(`${col('category_id')} IN (${realIds.map(() => '?').join(', ')})`)
      binds.push(...realIds)
    }
    // Transfers are never categorised, so they are not "uncategorised" money.
    if (categoryIds.includes('__uncategorised__')) clauses.push(`(${col('category_id')} IS NULL AND ${col('type')} != 'transfer')`)
    conditions.push(`(${clauses.join(' OR ')})`)
  }

  // Multi-select: matches if the transaction touches ANY selected account,
  // as either leg (mirrors the single-account OR-on-both-legs clause below).
  const accountIds = multiFrom(c, 'accountId')
  if (accountIds.length > 0) {
    const placeholders = accountIds.map(() => '?').join(', ')
    conditions.push(`(${col('account_id')} IN (${placeholders}) OR ${col('destination_account_id')} IN (${placeholders}))`)
    binds.push(...accountIds, ...accountIds)
  }

  // B1: free-text search on merchant/description/tags, or an exact amount.
  const q = str(c.req.query('q'))
  if (q) {
    const tagCol = col('tag')
    const safeTag = `CASE WHEN json_valid(${tagCol}) AND json_type(${tagCol})='array' THEN ${tagCol} ELSE '[]' END`
    const amount = parseAmountQuery(q)
    const byAmount = amount === null ? null : amountMatch(alias, userId, amount)
    conditions.push(
      `(${col('merchant')} LIKE ? OR ${col('description')} LIKE ? OR EXISTS (SELECT 1 FROM json_each(${safeTag}) WHERE value LIKE ?)${byAmount ? ` OR ${byAmount.sql}` : ''})`,
    )
    binds.push(`%${q}%`, `%${q}%`, `%${q}%`, ...(byAmount?.binds ?? []))
  }

  // Multiple tags use OR logic: a transaction matching ANY selected tag is
  // returned. The CASE guard keeps json_each away from invalid/empty JSON —
  // rows with tag='' or a non-array value would otherwise raise a SQLite
  // runtime error (the reason migrations 0002/0003 exist).
  const tags = tagsFrom(c)
  if (tags.length > 0) {
    const tagCol = col('tag')
    const safeTag = `CASE WHEN json_valid(${tagCol}) AND json_type(${tagCol})='array' THEN ${tagCol} ELSE '[]' END`
    const clauses = tags.map(() => `EXISTS (SELECT 1 FROM json_each(${safeTag}) WHERE value = ?)`)
    conditions.push(`(${clauses.join(' OR ')})`)
    binds.push(...tags)
  }
}

wallet.get('/transactions', async (c) => {
  const userId = c.get('userId')
  const view = multiFrom(c, 'view')

  const binds: unknown[] = []
  const conditions: string[] = [
    await viewCondition(c.env.DB, userId, view, 'transactions', binds),
  ]
  applyFilters(c, userId, 'transactions', conditions, binds)

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  // effective_amount is bound BEFORE the WHERE binds because its placeholder
  // appears first in the statement. Getting this order wrong silently attributes
  // one user's amounts to another rather than erroring.
  const { results } = await c.env.DB.prepare(
    `SELECT transactions.*,
       CASE WHEN EXISTS (
              SELECT 1 FROM transaction_splits ts
              WHERE ts.transaction_id = transactions.id
                AND ts.status != 'rejected'
                AND ts.user_id != transactions.user_id
            ) THEN 1 ELSE 0 END AS has_splits,
       ${EFFECTIVE_AMOUNT_SQL('transactions')} AS effective_amount,
       -- BUG-024: income filed under an expense category is a refund.
       CASE WHEN transactions.type = 'income' AND EXISTS (
              SELECT 1 FROM categories rc WHERE rc.id = transactions.category_id AND rc.type = 'expense'
            ) THEN 1 ELSE 0 END AS is_refund
     FROM transactions ${where} ORDER BY date DESC, created_at DESC`,
  )
    .bind(userId, ...binds)
    .all()

  return c.json(results)
})

// Joined rows for export. Accepts the same filter params as GET /transactions
// so the export respects the user's active filters.
wallet.get('/transactions/export', requireRecentAuth, async (c) => {
  const userId = c.get('userId')
  // §1.2: same view scoping as GET /transactions — the list view ("all") also
  // shows other members' transactions on shared-in accounts, so a hard
  // user_id-only scope silently dropped selected rows from the export.
  const view = multiFrom(c, 'view')

  const binds: unknown[] = []
  const conditions: string[] = [await viewCondition(c.env.DB, userId, view, 't', binds)]
  applyFilters(c, userId, 't', conditions, binds)

  // If the caller passes specific IDs, restrict to those (comma-separated).
  const ids = str(c.req.query('ids'))
  if (ids) {
    const idList = ids.split(',').filter(Boolean)
    if (idList.length > 0) {
      conditions.push(`t.id IN (${idList.map(() => '?').join(', ')})`)
      binds.push(...idList)
    }
  }

  // effective_amount's bind leads, matching its placeholder position (§5.3).
  const { results } = await c.env.DB.prepare(
    `SELECT t.date, t.merchant, t.description, t.amount, t.type,
            ${EFFECTIVE_AMOUNT_SQL('t')} AS effective_amount, t.is_balance_only,
            c.name AS category_name, a.name AS account_name, t.tag
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN accounts a ON a.id = t.account_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY t.date DESC, t.created_at DESC`,
  )
    .bind(userId, ...binds)
    .all()

  return c.json(results)
})

interface CheckDuplicatesItem {
  hash: string
  date: string
  amount: number
  merchant: string
  type: string
}

/** A capture still waiting in the inbox that matches an import row. Reported
 *  separately from `possibleDuplicates` so the review table can say the true
 *  thing — "a capture is waiting for this" — rather than "might already be in
 *  your ledger", which it is not. */
interface PendingCaptureMatch {
  id: string
  merchant: string
  date: string
  amount: number
}

interface PossibleDuplicateCandidate {
  id: string
  merchant: string
  date: string
  amount: number
  /** True when this existing row was created by accepting a capture. Only such
   *  rows are matched outside the exact-date window (R18 gap 2), and the review
   *  table words the hint differently for them. */
  fromCapture?: boolean
}

// Three layers, cheapest-and-safest first (docs/archive/design-adoption/duplicate-detection.md):
//
// 1. Exact import_hash match — catches re-importing the identical source
//    (same CSV row, same photo) again. Unchanged from the original design.
// 2. Exact duplicate_key match — a normalized (date, amount cents, type,
//    canonicalized merchant) fingerprint computed identically at write time
//    for every source (worker/lib/merchant.ts buildDuplicateKey). This is
//    what actually closes the CSV-vs-photo gap: "GRABFOOD MY SDN BHD 041225"
//    (raw bank narrative) and "Grab Food" (AI-extracted from a receipt photo)
//    canonicalize to the same key, so importing the same real transaction
//    from both sources is caught even though their raw merchant text never
//    matched.
// 3. Soft "possible duplicate" — same date + exact amount but a merchant that
//    canonicalizes differently (e.g. "Village Grocer" vs "VG RETAIL SDN
//    BHD" — no automatic transform bridges that). Deliberately NEVER
//    auto-excludes the row: two genuine same-day, same-amount transactions
//    (two RM12 Grab rides) must not be silently merged. Only surfaced as a
//    dismissible candidate for the human to judge.
//
// Batched to stay under D1's 100-bound-parameter-per-query cap (a Cloudflare
// D1 platform limit, not SQLite's own — see
// https://developers.cloudflare.com/d1/platform/limits/). Each chunk issues
// single-table statements (userId + chunk = chunk+1 params apiece) rather
// than one UNION query binding userId twice, matching the layer-1 approach
// this replaces (that shape hit the cap on any import over ~49 rows).

wallet.post('/transactions/check-duplicates', async (c) => {
  const b = await body(c)
  const rawItems = Array.isArray(b.items) ? b.items : []
  const items: CheckDuplicatesItem[] = rawItems
    .filter((r: Record<string, unknown>) => r && typeof r.hash === 'string')
    .map((r: Record<string, unknown>) => ({
      hash: String(r.hash),
      date: String(r.date ?? ''),
      amount: Number(r.amount ?? 0),
      merchant: String(r.merchant ?? ''),
      type: String(r.type ?? ''),
    }))
  if (items.length === 0) return c.json({ duplicateHashes: [], possibleDuplicates: {}, pendingCaptureMatches: {} })

  const userId = c.get('userId')
  const BATCH = 45 // two placeholder sets per chunk (hash + duplicateKey) stay under the 100-param cap

  const withKey = items.map((item) => ({
    ...item,
    duplicateKey: buildDuplicateKey(item.date, item.amount, item.type, item.merchant),
  }))
  const hashes = withKey.map((i) => i.hash)
  const duplicateKeys = withKey.map((i) => i.duplicateKey)

  // ── Layers 1 + 2: exact hash / exact canonical key ──
  const foundHashes = new Set<string>()
  const foundKeys = new Set<string>()
  const exactStmts = []
  for (let i = 0; i < items.length; i += BATCH) {
    const hashChunk = hashes.slice(i, i + BATCH)
    const keyChunk = duplicateKeys.slice(i, i + BATCH)
    const hashPlaceholders = hashChunk.map(() => '?').join(', ')
    const keyPlaceholders = keyChunk.map(() => '?').join(', ')
    exactStmts.push(
      c.env.DB
        .prepare(`SELECT import_hash AS hash FROM transactions WHERE user_id = ? AND import_hash IN (${hashPlaceholders})`)
        .bind(userId, ...hashChunk),
    )
    exactStmts.push(
      c.env.DB
        .prepare(`SELECT hash FROM absorbed_import_hashes WHERE user_id = ? AND hash IN (${hashPlaceholders})`)
        .bind(userId, ...hashChunk),
    )
    exactStmts.push(
      c.env.DB
        .prepare(`SELECT DISTINCT duplicate_key AS key FROM transactions WHERE user_id = ? AND duplicate_key IN (${keyPlaceholders})`)
        .bind(userId, ...keyChunk),
    )
    // R18 gap 1: a capture sitting UNACCEPTED in the inbox is not in
    // `transactions` yet, so without this read a CSV import running that
    // afternoon imports the same payment cleanly — and then the user accepts
    // the capture too. Double-counted, through the very inbox meant to prevent
    // it. Collected separately from `foundKeys` because it must NOT
    // auto-exclude: the ledger genuinely does not have this row, so excluding
    // it could lose the transaction entirely if the capture is never accepted.
    exactStmts.push(
      c.env.DB
        .prepare(
          `SELECT id, raw_merchant AS merchant, occurred_at AS date, amount, duplicate_key AS key
             FROM pending_captures
            WHERE user_id = ? AND status = 'pending' AND duplicate_key IN (${keyPlaceholders})`,
        )
        .bind(userId, ...keyChunk),
    )
  }
  const pendingByKey = new Map<string, PendingCaptureMatch[]>()
  const exactResults = await c.env.DB.batch<{
    hash?: string
    key?: string
    id?: string
    merchant?: string
    date?: string
    amount?: number
  }>(exactStmts)
  for (const r of exactResults) {
    for (const row of r.results) {
      if (row.hash) foundHashes.add(row.hash)
      // The pending-capture rows are the only ones carrying an `id` alongside a
      // `key`; a bare `key` is the transactions-table layer, which DOES
      // auto-exclude.
      if (row.key && row.id) {
        const list = pendingByKey.get(row.key) ?? []
        list.push({
          id: row.id,
          merchant: row.merchant ?? '',
          date: row.date ?? '',
          amount: Number(row.amount ?? 0),
        })
        pendingByKey.set(row.key, list)
      } else if (row.key) {
        foundKeys.add(row.key)
      }
    }
  }

  const duplicateHashes = withKey
    .filter((i) => foundHashes.has(i.hash) || foundKeys.has(i.duplicateKey))
    .map((i) => i.hash)
  const duplicateHashSet = new Set(duplicateHashes)

  // ── Layer 3: soft possible-duplicate candidates ──
  // Only for items layers 1-2 did not already flag. Grouped by distinct
  // (date, amount) pairs so a batch of N rows costs one round trip (db.batch),
  // not N sequential queries — matching the bulk-insert pattern this route's
  // sibling already uses for imports this size (50-500 rows typical).
  const candidateItems = withKey.filter((i) => !duplicateHashSet.has(i.hash))
  const pairKey = (date: string, amount: number) => `${date}|${amount}`
  const distinctPairs = new Map<string, { date: string; amount: number }>()
  for (const i of candidateItems) distinctPairs.set(pairKey(i.date, i.amount), { date: i.date, amount: i.amount })

  const possibleDuplicates: Record<string, PossibleDuplicateCandidate[]> = {}
  if (distinctPairs.size > 0) {
    const pairs = [...distinctPairs.values()]
    // R18 gap 2: the same-DATE window is right for CSV-vs-CSV, but a capture is
    // stamped at PAYMENT time while the bank statement carries the POSTING
    // date — often one to three days later, and a weekend charge routinely
    // posts on Monday. So the window widens to ±3 days, but ONLY for rows that
    // came from a capture (`from_capture` below). That restriction is what
    // keeps it quiet: two ordinary RM12 Grab rides on consecutive days are
    // still not flagged for anyone. No new column is needed — "was this
    // created from a capture" is a join through pending_captures.
    const pairStmts = pairs.map((p) =>
      c.env.DB
        .prepare(
          `SELECT t.id, t.merchant, t.date, t.amount, t.duplicate_key,
                  EXISTS (SELECT 1 FROM pending_captures pc WHERE pc.transaction_id = t.id) AS from_capture
             FROM transactions t
            WHERE t.user_id = ? AND t.amount = ?
              AND t.date BETWEEN date(?, '-${CAPTURE_DATE_WINDOW_DAYS} day') AND date(?, '+${CAPTURE_DATE_WINDOW_DAYS} day')`,
        )
        .bind(userId, p.amount, p.date, p.date),
    )
    const pairResults = await c.env.DB.batch<{ id: string; merchant: string; date: string; amount: number; duplicate_key: string; from_capture: number }>(pairStmts)
    const candidatesByPair = new Map<string, (PossibleDuplicateCandidate & { duplicateKey: string; fromCapture: boolean })[]>()
    pairs.forEach((p, idx) => {
      candidatesByPair.set(
        pairKey(p.date, p.amount),
        pairResults[idx].results
          // Same-date candidates behave exactly as before. A different date is
          // only a candidate when the existing row came from a capture — see
          // the query's comment.
          .filter((row) => row.date === p.date || Number(row.from_capture) === 1)
          .map((row) => ({
            id: row.id,
            merchant: row.merchant,
            date: row.date,
            amount: row.amount,
            duplicateKey: row.duplicate_key,
            fromCapture: Number(row.from_capture) === 1,
          })),
      )
    })

    // Defensive filter, not the primary mechanism: a candidate sharing this
    // item's exact duplicateKey should already have been caught by layer 2
    // above, so none are expected to reach here — comparing keys (not raw
    // merchant text) is what actually determines "is this the same merchant
    // identity", so this stays correct even if that invariant is ever wrong.
    for (const item of candidateItems) {
      const candidates = (candidatesByPair.get(pairKey(item.date, item.amount)) ?? [])
        .filter((cand) => cand.duplicateKey !== item.duplicateKey)
        .map(({ id, merchant, date, amount, fromCapture }) => ({ id, merchant, date, amount, fromCapture }))
      if (candidates.length > 0) possibleDuplicates[item.hash] = candidates
    }
  }

  const pendingCaptureMatches: Record<string, PendingCaptureMatch[]> = {}
  for (const item of withKey) {
    const hits = pendingByKey.get(item.duplicateKey)
    if (hits && hits.length > 0) pendingCaptureMatches[item.hash] = hits
  }

  // ── Soft waiting-capture match ──
  // The exact-key read above misses most real pairs: Apple's clean name ("ABC
  // Food Corner") and the bank's narrative ("ABC FOODS CORNER KUALA LUMPUR MY
  // 17/09/2026 …") rarely fold to one key. A waiting capture with the same
  // amount within the posting window is still worth a flag — the same posture
  // as layer 3: surfaced, never excluded. Every pending row IS a capture, so
  // the widened window always applies.
  const softItems = withKey.filter((i) => !duplicateHashSet.has(i.hash) && !pendingCaptureMatches[i.hash])
  const softPairs = new Map<string, { date: string; amount: number }>()
  for (const i of softItems) softPairs.set(pairKey(i.date, i.amount), { date: i.date, amount: i.amount })
  if (softPairs.size > 0) {
    const pairs = [...softPairs.values()]
    const softResults = await c.env.DB.batch<{ id: string; merchant: string; date: string; amount: number }>(
      pairs.map((p) =>
        c.env.DB
          .prepare(
            `SELECT id, raw_merchant AS merchant, occurred_at AS date, amount
               FROM pending_captures
              WHERE user_id = ? AND status = 'pending' AND amount = ?
                AND occurred_at BETWEEN date(?, '-${CAPTURE_DATE_WINDOW_DAYS} day') AND date(?, '+${CAPTURE_DATE_WINDOW_DAYS} day')`,
          )
          .bind(userId, p.amount, p.date, p.date),
      ),
    )
    const byPair = new Map<string, PendingCaptureMatch[]>()
    pairs.forEach((p, idx) => byPair.set(pairKey(p.date, p.amount), softResults[idx].results.map((r) => ({
      id: r.id, merchant: r.merchant ?? '', date: r.date ?? '', amount: Number(r.amount ?? 0),
    }))))
    for (const item of softItems) {
      const hits = byPair.get(pairKey(item.date, item.amount))
      if (hits && hits.length > 0) pendingCaptureMatches[item.hash] = hits
    }
  }

  return c.json({ duplicateHashes, possibleDuplicates, pendingCaptureMatches })
})

// docs/archive/auto-categorisation-plan.md. Nothing is persisted — the user's own
// transaction history *is* the rule table (principle 1). §3.5 constants.
// Lowered 2 -> 1 (2026-08-07): with only two users and a young history, almost
// every merchant sat at exactly one sighting and the whole feature stayed
// silent. The majority rule below is the real filter and still applies — a
// single sighting is only suggested because it is trivially a majority of one.
// Raise this back to 2 once there is enough history for it to bite.
const MIN_MATCHES = 1
const LOOKBACK_DAYS = 730
const MAX_MERCHANTS = 500

interface MerchantSuggestion {
  raw: string
  canonical: string
  categoryId: string
  categoryName: string
  // 'income' | 'expense' | 'both'. Returned so the caller can refuse to apply a
  // suggestion to a row of the opposite direction: history is read across both
  // directions and the builtin map is all expense categories, so a money-in row
  // (a refund from a shop, say) would otherwise be pre-filled with an expense
  // category that its own Category select does not even offer.
  categoryType: string
  matchCount: number // how many of the caller's own past rows; 0 = builtin map, not history
  totalCount: number // …out of how many categorised rows for this canonical name
}

// Suggests a category per requested merchant string: Stage 2 (§3.3) derives
// it from the caller's own categorised history with a single grouped read —
// two bound parameters regardless of how many merchants were asked about, so
// the D1 100-bound-parameter cap (G6) cannot be reached. Stage 3 (§3.4) is a
// builtin cold-start map, consulted only when history has nothing. Suggestions
// are shown, never applied — nothing here writes to the database.
wallet.post('/transactions/suggest-categories', async (c) => {
  const userId = c.get('userId')
  const b = await body(c)
  const input: unknown[] = Array.isArray(b.merchants) ? b.merchants : []
  if (input.length === 0) return c.json({ suggestions: [] })
  if (input.length > MAX_MERCHANTS) {
    return c.json({ error: `cannot request more than ${MAX_MERCHANTS} merchants at once` }, 400)
  }

  // Every raw string the caller asked about, resolved to its canonical key.
  // Kept as raw -> canonical (not deduped to one raw per canonical) so the
  // response can echo one entry per raw string sent — the client cannot
  // canonicalise merchant strings itself (G12: canonicalMerchant is
  // Worker-owned, and worker/ and src/ share no code).
  const rawToCanonical = new Map<string, string>()
  const wanted = new Set<string>()
  for (const raw of input) {
    if (typeof raw !== 'string') continue
    const key = canonicalMerchant(raw)
    if (!key) continue
    rawToCanonical.set(raw, key)
    wanted.add(key)
  }
  if (wanted.size === 0) return c.json({ suggestions: [] })

  const since = businessDatePlus(-LOOKBACK_DAYS)
  const [historyResult, categoriesResult] = await c.env.DB.batch<
    { merchant: string; category_id: string; n: number } | { id: string; name: string; type: string }
  >([
    c.env.DB
      .prepare(
        `SELECT merchant, category_id, COUNT(*) AS n FROM transactions
          WHERE user_id = ? AND type != 'transfer' AND category_id IS NOT NULL
            AND merchant != '' AND date >= ?
          GROUP BY merchant, category_id`,
      )
      .bind(userId, since),
    c.env.DB.prepare('SELECT id, name, type FROM categories WHERE user_id = ?').bind(userId),
  ])
  const history = historyResult.results as { merchant: string; category_id: string; n: number }[]
  const cats = categoriesResult.results as { id: string; name: string; type: string }[]

  // Fold raw history variants into canonical buckets, summing counts per
  // (canonical, category). This is what makes principle 2 work: existing rows
  // spelled "MCDONALDS-PAVILION" and "MCDONALDS-MY TOWN00368" already
  // contribute to one MCDONALDS bucket on day one, with no backfill.
  const buckets = new Map<string, { total: number; byCategory: Map<string, number> }>()
  for (const row of history) {
    const key = canonicalMerchant(row.merchant)
    if (!key || !wanted.has(key)) continue
    const bucket = buckets.get(key) ?? { total: 0, byCategory: new Map<string, number>() }
    bucket.total += row.n
    bucket.byCategory.set(row.category_id, (bucket.byCategory.get(row.category_id) ?? 0) + row.n)
    buckets.set(key, bucket)
  }

  const categoryById = new Map(cats.map((cat) => [cat.id, cat]))
  const categoryIdByName = new Map(cats.map((cat) => [cat.name, cat.id]))

  // Resolve one suggestion per canonical: history first (a real count), then
  // the builtin map when history has nothing usable.
  const resolved = new Map<
    string,
    {
      categoryId: string
      categoryName: string
      categoryType: string
      matchCount: number
      totalCount: number
    }
  >()
  for (const key of wanted) {
    const bucket = buckets.get(key)
    if (bucket) {
      let bestCategoryId: string | null = null
      let bestCount = 0
      for (const [categoryId, count] of bucket.byCategory) {
        if (count > bestCount) {
          bestCategoryId = categoryId
          bestCount = count
        }
      }
      // MIN_MATCHES is 1 today, so this clause only rejects a canonical with
      // no usable history at all; the majority rule is what does the filtering.
      // Majority rule: the top category must hold more than half of this
      // canonical's categorised history, or a genuine split (e.g. WATSONS
      // between Health and Personal Care) would confidently pick a side.
      if (bestCategoryId && bestCount >= MIN_MATCHES && bestCount * 2 > bucket.total) {
        const category = categoryById.get(bestCategoryId)
        // A category that has since been renamed or deleted resolves to
        // nothing here — falls through to the builtin map below rather than
        // showing a suggestion for a category the user can no longer see.
        if (category) {
          resolved.set(key, {
            categoryId: bestCategoryId,
            categoryName: category.name,
            categoryType: category.type,
            matchCount: bestCount,
            totalCount: bucket.total,
          })
          continue
        }
      }
    }
    const seedName = builtinCategory(key)
    const builtinCategoryId = seedName ? categoryIdByName.get(seedName) : undefined
    const builtin = builtinCategoryId ? categoryById.get(builtinCategoryId) : undefined
    if (builtin) {
      resolved.set(key, {
        categoryId: builtin.id,
        categoryName: builtin.name,
        categoryType: builtin.type,
        matchCount: 0,
        totalCount: 0,
      })
    }
  }

  const suggestions: MerchantSuggestion[] = []
  for (const [raw, canonical] of rawToCanonical) {
    const hit = resolved.get(canonical)
    if (hit) suggestions.push({ raw, canonical, ...hit })
  }

  return c.json({ suggestions })
})

// docs/archive/ai-bulk-categorize-feature.md. Fallback for whatever the rule pass
// above found NO suggestion for — never the whole selection, only the
// leftover the client already computed as noSuggestionCount. Reuses the
// MerchantSuggestion shape above so the client merges both result sets
// through the one suggestionGroups path; matchCount: -1 marks an AI-sourced
// entry (0 = builtin, >0 = history).
// Ceiling on DISTINCT CANONICAL merchants, checked after canonicalisation
// rather than on the raw input: raw strings carry per-transaction noise (dates,
// terminal ids), so `GRAB *ABC123` and `GRAB *DEF456` are two raws and one
// merchant. Counting raws would refuse selections that are nowhere near the
// real limit. High enough that no realistic selection reaches it; it exists so
// a select-all over years of history cannot turn one click into a hundred
// Claude calls. Over it, the caller gets a message naming the number — never a
// button that quietly does nothing.
const MAX_AI_MERCHANTS = 500
// One Claude call per chunk. Small batches keep each response well inside
// MAX_TOKENS, and cap what a single truncated response can lose.
const AI_CHUNK_SIZE = 50
// Chunks run in waves rather than all at once: 500 merchants is 10 calls, and
// firing them serially would leave the user watching a spinner for a minute.
const AI_CHUNK_CONCURRENCY = 4

const AI_RATE_LIMIT_KEY = 'ai_rate_limit_suggest_categories'
const AI_RATE_LIMIT_MAX = 20
const AI_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000

// Separate bucket for the merchant-name resolution ladder (POST /merchants/resolve
// and the AI step inside POST /merchants/canonicalize) — a 400-row CSV import must
// not consume the bulk-categorisation budget, and the two AI features should fail
// independently of each other.
const MERCHANT_AI_RATE_LIMIT_KEY = 'ai_rate_limit_merchant'

// Own bucket again for the composer's free-text parse — independent of both
// buckets above so a burst of composer entries never eats into the bulk-
// categorisation or merchant-cleanup budgets, and vice versa.
const COMPOSER_AI_RATE_LIMIT_KEY = 'ai_rate_limit_composer'

// Own bucket again for photo import — one unit per PHOTO (§3.1 of the spec:
// a batch of N photos is N independent calls and N rate-limit units, an
// accepted tradeoff rather than something engineered around), independent
// of the other three buckets so a large photo batch can't exhaust the CSV
// categorisation or composer budgets and vice versa.
const PHOTO_AI_RATE_LIMIT_KEY = 'ai_rate_limit_photo_import'
// image/jpeg, image/png, image/webp — the three formats a phone camera or a
// screenshot realistically produces and that the Anthropic API accepts
// directly (spec §3.2).
const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

// Thin wrapper over the shared limiter (worker/lib/rate-limit.ts), which this
// function used to be before R18 extracted it verbatim so the capture endpoint
// could reuse the mechanism with its own ceiling. Behaviour is unchanged.
async function overAiRateLimit(
  db: D1Database,
  userId: string,
  key: string = AI_RATE_LIMIT_KEY,
): Promise<boolean> {
  return overRateLimit(db, userId, key, AI_RATE_LIMIT_MAX, AI_RATE_LIMIT_WINDOW_MS)
}

wallet.post('/transactions/suggest-categories-ai', async (c) => {
  const userId = c.get('userId')
  const b = await body(c)
  const input: unknown[] = Array.isArray(b.merchants) ? b.merchants : []
  if (input.length === 0) return c.json({ suggestions: [], askedMerchants: 0, failedMerchants: 0 })

  // Dedupe to one representative raw string per canonical merchant before
  // spending tokens. This does NOT drop any caller row: the answer is echoed
  // back per raw string below, so all 400 selected transactions still get a
  // suggestion — Claude is just not asked the same question 40 times.
  const rawToCanonical = new Map<string, string>()
  const canonicalReps = new Map<string, string>()
  for (const raw of input) {
    if (typeof raw !== 'string') continue
    const key = canonicalMerchant(raw)
    if (!key) continue
    rawToCanonical.set(raw, key)
    if (!canonicalReps.has(key)) canonicalReps.set(key, raw)
  }
  if (canonicalReps.size === 0) {
    return c.json({ suggestions: [], askedMerchants: 0, failedMerchants: 0 })
  }
  if (canonicalReps.size > MAX_AI_MERCHANTS) {
    return c.json(
      {
        error: `too many merchants to categorise at once — the selection covers ${canonicalReps.size} distinct merchants and the limit is ${MAX_AI_MERCHANTS}. Narrow the selection and try again.`,
      },
      400,
    )
  }

  // Key is per user and read per request — the Worker has no module scope to
  // cache it in, and it is not the same key for both users.
  const keyRow = await c.env.DB.prepare(
    `SELECT value FROM settings WHERE user_id = ? AND key = 'anthropic_api_key'`,
  )
    .bind(userId)
    .first<{ value: string }>()
  const apiKey = keyRow?.value?.trim()
  if (!apiKey) return c.json({ error: 'no API key configured' }, 400)

  // The user's OWN categories, not the seed list — they can rename and add.
  const catsResult = await c.env.DB.prepare('SELECT id, name, type FROM categories WHERE user_id = ?')
    .bind(userId)
    .all<{ id: string; name: string; type: string }>()
  const categoryByName = new Map(catsResult.results.map((cat) => [cat.name, cat]))
  if (categoryByName.size === 0) {
    return c.json({ error: 'no categories to choose from — add a category first' }, 400)
  }

  // Last, so that a request rejected above for a reason that spends nothing
  // does not cost the caller a slot in their hourly budget.
  if (await overAiRateLimit(c.env.DB, userId)) {
    return c.json(
      { error: `AI suggestion limit reached (${AI_RATE_LIMIT_MAX} per hour) — try again later` },
      429,
    )
  }

  const categoryNames = [...categoryByName.keys()]
  const reps = [...canonicalReps.values()]
  const chunks: string[][] = []
  for (let i = 0; i < reps.length; i += AI_CHUNK_SIZE) chunks.push(reps.slice(i, i + AI_CHUNK_SIZE))

  // A failed chunk costs only its own merchants: the successful ones are kept
  // and returned, and failedMerchants tells the caller how much to say is
  // missing. Throwing the whole request away would discard answers already
  // paid for.
  const aiResults: CategorySuggestion[] = []
  let failedMerchants = 0
  let failureReason: string | undefined
  for (let i = 0; i < chunks.length; i += AI_CHUNK_CONCURRENCY) {
    const wave = chunks.slice(i, i + AI_CHUNK_CONCURRENCY)
    const settled = await Promise.allSettled(
      wave.map((chunk) => suggestCategoriesWithAI(c.env, userId, apiKey, categoryNames, chunk)),
    )
    settled.forEach((outcome, idx) => {
      if (outcome.status === 'fulfilled') {
        aiResults.push(...outcome.value)
      } else {
        failedMerchants += wave[idx].length
        console.error('AI category suggestion chunk failed', outcome.reason)
        // First reason only: every chunk of one bad request fails identically,
        // and repeating it N times tells the user nothing extra.
        failureReason ??=
          outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)
      }
    })
  }

  // Drop any category name Claude invented and any merchant it wasn't asked
  // about — exact match only, never fuzzy (a near-miss name resolving
  // fuzzily is how a wrong category lands).
  const sentReps = new Set(reps)
  const byRep = new Map<string, { categoryId: string; categoryName: string; categoryType: string }>()
  for (const item of aiResults) {
    if (!sentReps.has(item.merchant)) continue
    const cat = categoryByName.get(item.category)
    if (!cat) continue
    byRep.set(item.merchant, { categoryId: cat.id, categoryName: cat.name, categoryType: cat.type })
  }

  // Echo one entry per raw input string whose canonical resolved — same
  // contract as the rule-based route above; the client cannot canonicalise.
  const suggestions: MerchantSuggestion[] = []
  for (const [raw, canonical] of rawToCanonical) {
    const rep = canonicalReps.get(canonical)
    const hit = rep ? byRep.get(rep) : undefined
    if (hit) {
      suggestions.push({ raw, canonical, ...hit, matchCount: -1, totalCount: 0 })
    }
  }

  return c.json({ suggestions, askedMerchants: reps.length, failedMerchants, failureReason })
})

// R7 composer: parse ONE free-text entry the client's rules parser couldn't
// handle (no extractable amount). Fires once per submit, never per keystroke
// — see docs/roadmap/design-adoption/.flow/R7-composer/flow-plan.md criterion #7.
wallet.post('/transactions/parse-composer-ai', async (c) => {
  const userId = c.get('userId')
  const b = await body(c)
  const text = typeof b.text === 'string' ? b.text.trim() : ''
  if (!text) return c.json({ error: 'text is required' }, 400)
  // A composer entry is one line, not a paste target — bound it well above
  // any realistic input so a stray large paste can't inflate the prompt.
  // max_tokens only bounds the OUTPUT; this bounds what's sent.
  if (text.length > 300) return c.json({ error: 'text is too long (max 300 characters)' }, 400)

  // Key is per user and read per request, same as suggest-categories-ai above.
  const keyRow = await c.env.DB.prepare(
    `SELECT value FROM settings WHERE user_id = ? AND key = 'anthropic_api_key'`,
  )
    .bind(userId)
    .first<{ value: string }>()
  const apiKey = keyRow?.value?.trim()
  if (!apiKey) return c.json({ error: 'no API key configured' }, 400)

  // The user's OWN accounts and categories only — never a shared-in account
  // or another user's category, matching GET /accounts' own/shared split.
  // Fetched (and the no-accounts case rejected) BEFORE the rate-limit charge,
  // same free-reject-before-charging order suggest-categories-ai uses for its
  // own "nothing to choose from" case — a user with no accounts to attach a
  // transaction to shouldn't spend a rate-limit slot finding that out.
  const [accountsResult, categoriesResult] = await Promise.all([
    c.env.DB.prepare('SELECT id, name FROM accounts WHERE user_id = ?').bind(userId).all<{
      id: string
      name: string
    }>(),
    c.env.DB.prepare('SELECT id, name FROM categories WHERE user_id = ?').bind(userId).all<{
      id: string
      name: string
    }>(),
  ])
  if (accountsResult.results.length === 0) {
    return c.json({ error: 'no accounts to attach a transaction to — add an account first' }, 400)
  }
  const accountByName = new Map(accountsResult.results.map((a) => [a.name, a]))
  const categoryByName = new Map(categoriesResult.results.map((cat) => [cat.name, cat]))

  // Last, so a request rejected above for a reason that spends nothing does
  // not cost the caller a slot in their hourly budget.
  if (await overAiRateLimit(c.env.DB, userId, COMPOSER_AI_RATE_LIMIT_KEY)) {
    return c.json(
      { error: `AI parse limit reached (${AI_RATE_LIMIT_MAX} per hour) — try again later` },
      429,
    )
  }

  let parsed
  try {
    parsed = await parseComposerWithAI(
      c.env,
      userId,
      apiKey,
      text,
      [...accountByName.keys()],
      [...categoryByName.keys()],
    )
  } catch (err) {
    console.error('AI composer parse failed', err)
    return c.json({ error: err instanceof Error ? err.message : 'AI parse failed' }, 502)
  }

  // Drop any account/category name Claude invented — exact match only, never
  // fuzzy, same rule as suggest-categories-ai above.
  const account = parsed.account ? accountByName.get(parsed.account) : undefined
  const category = parsed.category ? categoryByName.get(parsed.category) : undefined

  const draft: Record<string, unknown> = {}
  if (parsed.merchant) draft.merchant = parsed.merchant
  if (typeof parsed.amount === 'number') draft.amount = parsed.amount
  if (parsed.type) draft.type = parsed.type
  if (account) draft.accountId = account.id
  if (category) draft.categoryId = category.id
  if (parsed.date) draft.date = parsed.date

  return c.json({ draft })
})

// docs/archive/design-adoption/feature-photo-import.md (P2, approved 2026-09-06). One
// photo per call, deliberately — the client fans a multi-select batch out
// into N independent calls to this same endpoint (Promise.allSettled),
// never one request carrying N images (spec §3.1: per-photo attribution and
// truncation blast radius).
//
// Always 200 on a reachable model response — even a hard failure (no key,
// rate limit, network, malformed reply) returns `{ rows: [], failureReason }`
// rather than an HTTP error status, because the client treats every call in
// the batch uniformly via Promise.allSettled and one bad photo must never
// look different from "this photo had nothing readable on it" (rule 13: a
// failure is reported, never silently dropped, but it also never blocks the
// rest of the batch).
wallet.post('/transactions/import-photo', async (c) => {
  const userId = c.get('userId')
  const b = await body(c)

  const image = typeof b.image === 'string' ? b.image : ''
  const imageType = typeof b.imageType === 'string' ? b.imageType : ''
  const kind = b.kind === 'receipt' || b.kind === 'statement' ? (b.kind as PhotoImportKind) : null

  if (!image) return c.json({ error: 'image is required' }, 400)
  if (!ALLOWED_PHOTO_TYPES.has(imageType)) {
    return c.json({ error: 'imageType must be image/jpeg, image/png, or image/webp' }, 400)
  }
  if (!kind) return c.json({ error: 'kind must be "receipt" or "statement"' }, 400)

  const keyRow = await c.env.DB.prepare(
    `SELECT value FROM settings WHERE user_id = ? AND key = 'anthropic_api_key'`,
  )
    .bind(userId)
    .first<{ value: string }>()
  const apiKey = keyRow?.value?.trim()
  if (!apiKey) return c.json({ rows: [], failureReason: 'no API key configured' })

  const catsResult = await c.env.DB.prepare('SELECT name FROM categories WHERE user_id = ?')
    .bind(userId)
    .all<{ name: string }>()
  const categoryNames = catsResult.results.map((cat) => cat.name)

  // Last, so a request rejected above for a reason that spends nothing does
  // not cost the caller a slot in their hourly budget.
  if (await overAiRateLimit(c.env.DB, userId, PHOTO_AI_RATE_LIMIT_KEY)) {
    return c.json({ rows: [], failureReason: `photo import limit reached (${AI_RATE_LIMIT_MAX} per hour) — try again later` })
  }

  try {
    const { rows, truncated } = await parsePhotoImportWithAI(c.env, userId, apiKey, image, imageType, kind, categoryNames)
    return c.json(truncated ? { rows, truncated } : { rows })
  } catch (err) {
    console.error('AI photo import failed', err)
    return c.json({ rows: [], failureReason: err instanceof Error ? err.message : 'AI photo extraction failed' })
  }
})

// Bulk insert (CSV import). Returns the created rows.
//
// Body is `{ rows, batch: { sourceName, kind } }` — the batch becomes an
// import_batches row (migration 0034) every inserted row points at, so the
// Imports page can list it and move it as one. A bare array is still
// accepted and records no batch.
wallet.post('/transactions/import', async (c) => {
  const parsed: unknown = await c.req.json().catch(() => [])
  const envelope = !Array.isArray(parsed) && parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  const raw = envelope ? envelope.rows : parsed
  const items: Record<string, unknown>[] = Array.isArray(raw) ? raw : []
  const batchMeta = envelope?.batch && typeof envelope.batch === 'object' ? (envelope.batch as Record<string, unknown>) : null
  const userId = c.get('userId')

  for (let i = 0; i < items.length; i++) {
    const err = transactionInputError(items[i])
    if (err) return c.json({ error: `row ${i + 1}: ${err}` }, 400)
  }

  // ── The S2 N+1 fix ──────────────────────────────────
  //
  // The server checks canWriteAccount() and ownsAllRefs() **per row**
  // (server/routes/wallet.ts:583-595). Each is 1-2 queries, so a 500-row import
  // issues 1,000-1,500 of them. In-process under better-sqlite3 that is free;
  // on D1 every one is a network round trip, and the import would time out long
  // before it finished. See docs/archive/option-2-spike-findings.md §S2.
  //
  // Both permission sets are bounded by the user's own accounts and categories,
  // not by the import size — so they are read ONCE and checked in memory.
  const [writable, ownedCategories] = await Promise.all([
    writableAccountIds(c.env.DB, userId),
    ownedIdSet(c.env.DB, 'categories', userId),
  ])

  // Match manual add (POST /transactions): importing into a writable shared-in
  // account is allowed, not just own accounts. Category must still be owned and
  // any transfer destination must be writable (B-07) — per-user scoping is
  // preserved exactly; only the number of queries changes.
  for (let i = 0; i < items.length; i++) {
    const b = items[i]
    const accountId = String(b.accountId ?? '')
    if (!accountId || !writable.has(accountId)) {
      return c.json({ error: `row ${i + 1}: no write permission on this account` }, 403)
    }
    if (b.categoryId != null && !ownedCategories.has(String(b.categoryId))) {
      return c.json({ error: `row ${i + 1}: invalid category reference` }, 400)
    }
    if (b.destinationAccountId && !writable.has(String(b.destinationAccountId))) {
      return c.json({ error: `row ${i + 1}: no write permission on the destination account` }, 400)
    }
  }

  if (items.length === 0) return c.json([], 201)

  // One batch per import needs one account; a mixed import (only possible
  // through the API) simply records no batch rather than a misleading one.
  const accountIds = new Set(items.map((b) => String(b.accountId)))
  const batchId = batchMeta && accountIds.size === 1 ? newId() : null
  const batchStmt = batchId
    ? [
        c.env.DB.prepare(
          'INSERT INTO import_batches (id, user_id, account_id, source_name, kind) VALUES (?, ?, ?, ?, ?)',
        ).bind(
          batchId,
          userId,
          [...accountIds][0],
          String(batchMeta?.sourceName ?? '').slice(0, 200),
          batchMeta?.kind === 'photo' ? 'photo' : 'csv',
        ),
      ]
    : []

  // S2 measured 5,000 rows in a single batch with ~10x headroom, and a real
  // statement is 50-500 rows — so one batch is enough.
  const results = await c.env.DB.batch([
    ...batchStmt,
    ...items.map((b) => insertTransactionStmt(c.env.DB, b, userId, undefined, batchId)),
  ])
  return c.json(results.slice(batchStmt.length).flatMap((r) => r.results), 201)
})

wallet.post('/transactions', async (c) => {
  const b = await body(c)
  const userId = c.get('userId')

  const inputErr = transactionInputError(b)
  if (inputErr) return c.json({ error: inputErr }, 400)

  // Allow writing to shared accounts with can_write permission.
  const accountId = String(b.accountId ?? '')
  if (accountId && !(await canWriteAccount(c.env.DB, userId, accountId))) {
    return c.json({ error: 'no write permission on this account' }, 403)
  }
  if (!(await ownsAllRefs(c.env.DB, userId, [['categories', b.categoryId]]))) {
    return c.json({ error: 'invalid category reference' }, 400)
  }
  // B-07: a transfer moves money INTO the destination, so it needs write
  // permission there — a read-only shared-in account must not be a target.
  if (
    b.destinationAccountId &&
    !(await canWriteAccount(c.env.DB, userId, String(b.destinationAccountId)))
  ) {
    return c.json({ error: 'no write permission on the destination account' }, 400)
  }

  // When posting to a shared account, the transaction user_id is the caller.
  const row = await insertTransactionStmt(c.env.DB, b, userId).first()
  return c.json(row, 201)
})

wallet.patch('/transactions/:id', async (c) => {
  const b = await body(c)
  const userId = c.get('userId')
  const id = c.req.param('id')

  // Caller must own the transaction or have write permission on its account.
  const existing = await c.env.DB.prepare(
    'SELECT user_id, account_id, type, destination_account_id, amount FROM transactions WHERE id = ?',
  )
    .bind(id)
    .first<{
      user_id: string
      account_id: string
      type: string
      destination_account_id: string | null
      amount: number
    }>()
  if (!existing) return c.json({ error: 'transaction not found' }, 404)

  const canEdit =
    existing.user_id === userId || (await canWriteAccount(c.env.DB, userId, existing.account_id))
  if (!canEdit) return c.json({ error: 'no permission to edit this transaction' }, 403)

  const inputErr = transactionInputError(b, { partial: true, existing })
  if (inputErr) return c.json({ error: inputErr }, 400)

  // B-03: a moved transaction must land on an account the caller can write —
  // otherwise a member could re-point their transaction at anyone's account
  // (draining that balance), since the edit check only covered the OLD account.
  if ('accountId' in b && String(b.accountId) !== existing.account_id) {
    if (!(await canWriteAccount(c.env.DB, userId, String(b.accountId)))) {
      return c.json({ error: 'no write permission on the destination account' }, 403)
    }
  }
  if (
    'destinationAccountId' in b &&
    b.destinationAccountId &&
    String(b.destinationAccountId) !== (existing.destination_account_id ?? '')
  ) {
    if (!(await canWriteAccount(c.env.DB, userId, String(b.destinationAccountId)))) {
      return c.json({ error: 'no write permission on the destination account' }, 400)
    }
  }

  const refs: Array<[string, unknown]> = []
  if ('categoryId' in b) refs.push(['categories', b.categoryId])
  if (!(await ownsAllRefs(c.env.DB, userId, refs))) {
    return c.json({ error: 'invalid category reference' }, 400)
  }

  // If the amount changed and splits exist, rescale the shares proportionally.
  // The rescale statements are collected rather than executed, so they commit in
  // the SAME batch as the transaction update below — the server relied on
  // db.transaction() for that, and a split set that no longer sums to the
  // transaction amount is a corrupt ledger.
  const extraWrites: D1PreparedStatement[] = []

  if ('amount' in b && b.amount !== undefined && existing.amount !== b.amount) {
    const { results: shareRows } = await c.env.DB.prepare(
      'SELECT id, share_amount FROM transaction_splits WHERE transaction_id = ? ORDER BY created_at ASC',
    )
      .bind(id)
      .all<{ id: string; share_amount: number }>()

    if (shareRows.length > 0) {
      // B-06: never rewrite a settled/partially-paid split — the recorded
      // settlement would no longer match the share it cleared.
      if (await hasSettledShare(c.env.DB, id)) {
        return c.json(
          {
            error:
              'cannot change the amount of a transaction with settled splits; undo the settlement first',
          },
          409,
        )
      }
      const newAmount = Number(b.amount)
      // B-06: reject an amount too small to keep every split positive.
      if (newAmount < shareRows.length * 0.01) {
        return c.json({ error: 'amount is too small to keep every split positive' }, 400)
      }

      let allocated = 0
      const scaled: Array<{ id: string; amount: number }> = []
      for (let i = 0; i < shareRows.length; i++) {
        const row = shareRows[i]
        if (i === shareRows.length - 1) {
          scaled.push({ id: row.id, amount: Math.round((newAmount - allocated) * 100) / 100 })
        } else {
          const v = Math.max(
            0.01,
            Math.round((row.share_amount / existing.amount) * newAmount * 100) / 100,
          )
          scaled.push({ id: row.id, amount: v })
          allocated += v
        }
      }
      // If rounding/clamping pushed the remainder non-positive, reject rather
      // than write a zero/negative share.
      if (scaled.some((s) => s.amount <= 0)) {
        return c.json({ error: 'amount is too small to keep every split positive' }, 400)
      }
      for (const s of scaled) {
        extraWrites.push(
          c.env.DB
            .prepare('UPDATE transaction_splits SET share_amount = ? WHERE id = ?')
            .bind(s.amount, s.id),
        )
      }
    }
  }

  // updateRow is scoped by the ORIGINAL owner's user_id, so a co-member editing
  // a shared-account transaction updates the right row without taking ownership.
  if (extraWrites.length === 0) {
    const row = await updateRow(c.env.DB, 'transactions', id, existing.user_id, TRANSACTION_COLS, b)
    if (!row) return c.json({ error: 'transaction not found' }, 404)
    return c.json(row)
  }

  const upd = updateRowStmt(c.env.DB, 'transactions', id, existing.user_id, TRANSACTION_COLS, b)
  await c.env.DB.batch([...extraWrites, upd])
  const row = await c.env.DB.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?')
    .bind(id, existing.user_id)
    .first()
  if (!row) return c.json({ error: 'transaction not found' }, 404)
  return c.json(row)
})

wallet.delete('/transactions/:id', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')

  const existing = await c.env.DB.prepare(
    'SELECT user_id, account_id FROM transactions WHERE id = ?',
  )
    .bind(id)
    .first<{ user_id: string; account_id: string }>()
  if (!existing) return c.body(null, 204)

  const canDel =
    existing.user_id === userId || (await canWriteAccount(c.env.DB, userId, existing.account_id))
  if (!canDel) return c.json({ error: 'no permission to delete this transaction' }, 403)

  await c.env.DB.prepare('DELETE FROM transactions WHERE id = ?').bind(id).run()
  return c.body(null, 204)
})

// ── Bulk categorise / tag ─────────────────────────────
//
// Re-filing a month of imported rows one dialog at a time is the single most
// tedious thing in the app. This applies a category and/or a tag change to a
// whole selection in ONE batch().
//
// Deliberately NOT built on PATCH /transactions/:id in a loop: that route is
// ~130 lines of split-rescaling and per-row permission lookups, and on D1 each
// call is a network round trip, so 300 rows would be 300 sequential requests
// (the N+1 shape spike S2 warned about). Category and tags cannot change an
// amount, so none of the rescale machinery applies here.

/** Normalise a tag list: trimmed, non-empty, de-duplicated, order preserved. */
function cleanTags(values: unknown): string[] | null {
  if (!Array.isArray(values)) return null
  const out: string[] = []
  for (const v of values) {
    if (typeof v !== 'string') return null
    const t = v.trim()
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

/** Parse the stored `tag` column, which holds a JSON array (see CLAUDE.md §6). */
function storedTags(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : []
  } catch {
    // Pre-0002 rows held a bare string. Migrations converted them, but a value
    // that survived is still a real tag — treat it as one rather than losing it.
    return raw ? [raw] : []
  }
}

wallet.post('/transactions/bulk-update', async (c) => {
  const userId = c.get('userId')
  const b = await body(c)

  const ids = Array.isArray(b.ids) ? b.ids : null
  if (!ids || ids.length === 0) return c.json({ error: 'ids array is required and must be non-empty' }, 400)
  if (ids.some((id) => typeof id !== 'string' || !id)) {
    return c.json({ error: 'each id must be a non-empty string' }, 400)
  }
  // Same ceiling as bulk splits — an unbounded IN clause is the hazard.
  if (ids.length > 500) return c.json({ error: 'cannot update more than 500 transactions at once' }, 400)

  const setsCategory = 'categoryId' in b
  const categoryId = setsCategory ? (b.categoryId === null || b.categoryId === '' ? null : String(b.categoryId)) : undefined

  const tagsInput = b.tags as { mode?: unknown; values?: unknown } | undefined
  let tagMode: 'add' | 'replace' | 'remove' | null = null
  let tagValues: string[] = []
  if (tagsInput !== undefined) {
    const mode = String(tagsInput?.mode ?? '')
    if (mode !== 'add' && mode !== 'replace' && mode !== 'remove') {
      return c.json({ error: 'tags.mode must be one of: add, replace, remove' }, 400)
    }
    const cleaned = cleanTags(tagsInput?.values)
    if (cleaned === null) return c.json({ error: 'tags.values must be an array of strings' }, 400)
    // 'replace' with an empty list is how you clear tags; add/remove of nothing
    // is a no-op the caller almost certainly did not mean.
    if (cleaned.length === 0 && mode !== 'replace') {
      return c.json({ error: `tags.values must be non-empty for mode "${mode}"` }, 400)
    }
    tagMode = mode
    tagValues = cleaned
  }

  if (!setsCategory && tagMode === null) {
    return c.json({ error: 'nothing to update: provide categoryId and/or tags' }, 400)
  }

  // One read for the whole selection.
  const uniqueIds = [...new Set(ids as string[])]
  const placeholders = uniqueIds.map(() => '?').join(',')
  const { results: rows } = await c.env.DB.prepare(
    `SELECT id, user_id, account_id, type, tag FROM transactions WHERE id IN (${placeholders})`,
  )
    .bind(...uniqueIds)
    .all<{ id: string; user_id: string; account_id: string; type: string; tag: string | null }>()

  if (rows.length !== uniqueIds.length) return c.json({ error: 'one or more transactions not found' }, 404)

  // Permission, resolved with ONE query rather than canWriteAccount() per row.
  const writable = await writableAccountIds(c.env.DB, userId)
  const writableSet = new Set(writable)
  for (const r of rows) {
    if (r.user_id !== userId && !writableSet.has(r.account_id)) {
      return c.json({ error: 'no permission to edit one or more of these transactions' }, 403)
    }
  }

  // A category must belong to the caller — same rule PATCH enforces.
  if (categoryId) {
    if (!(await ownsAllRefs(c.env.DB, userId, [['categories', categoryId]]))) {
      return c.json({ error: 'invalid category reference' }, 400)
    }
  }

  // Transfers carry neither a category nor tags (§9.2 — the single-transaction
  // form hides both fields for them). Skip rather than reject: a selection made
  // by dragging down a list will often contain one, and failing the whole
  // request over it would make the feature unusable.
  const targets = rows.filter((r) => r.type !== 'transfer')
  const skippedTransfers = rows.length - targets.length

  const writes = targets.map((r) => {
    const sets: string[] = []
    const binds: unknown[] = []

    if (setsCategory) {
      sets.push('category_id = ?')
      binds.push(categoryId)
    }
    if (tagMode) {
      const current = storedTags(r.tag)
      let next: string[]
      if (tagMode === 'replace') next = tagValues
      else if (tagMode === 'add') next = [...current, ...tagValues.filter((t) => !current.includes(t))]
      else next = current.filter((t) => !tagValues.includes(t))
      sets.push('tag = ?')
      binds.push(JSON.stringify(next))
    }

    sets.push("updated_at = datetime('now')")
    // Scoped by the ORIGINAL owner, so a co-member editing a shared-account
    // transaction updates the right row without taking ownership of it —
    // the same rule updateRow() applies on the single-transaction path.
    binds.push(r.id, r.user_id)
    return c.env.DB.prepare(
      `UPDATE transactions SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`,
    ).bind(...binds.map(normalizeBind))
  })

  if (writes.length > 0) await c.env.DB.batch(writes)

  return c.json({ updated: writes.length, skippedTransfers })
})

/** True when any split on this transaction is settled or partially paid. */
async function hasSettledShare(db: D1Database, transactionId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS ok FROM transaction_splits
       WHERE transaction_id = ? AND (settled_at IS NOT NULL OR settled_amount > 0)
       LIMIT 1`,
    )
    .bind(transactionId)
    .first()
  return !!row
}


// ── Link as transfer ──────────────────────────────────
// Item 2 of docs/archive/csv-transfer-linking-plan.md: merge two existing rows — the
// two legs of one inter-account movement, typically imported from two bank
// statements — into a single transfer. The money-out (expense) row survives and
// becomes the transfer; the money-in (income) row is deleted after its
// import_hash is preserved in absorbed_import_hashes so re-imports still dedup.
// v1 deliberately rejects unequal amounts (fee/FX legs) rather than guessing how
// to book the difference.

interface LinkRow {
  id: string
  user_id: string
  account_id: string
  type: string
  amount: number
  import_hash: string
}

wallet.post('/transactions/:id/link-transfer', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')
  const b = await body(c)
  const twinId = String(b.twinId ?? '')

  if (!twinId) return c.json({ error: 'twinId is required' }, 400)
  if (twinId === id) return c.json({ error: 'cannot link a transaction to itself' }, 400)

  // Both legs in one query rather than two sequential reads.
  const { results: rows } = await c.env.DB.prepare(
    'SELECT id, user_id, account_id, type, amount, import_hash FROM transactions WHERE id IN (?, ?)',
  )
    .bind(id, twinId)
    .all<LinkRow>()

  const first = rows.find((r) => r.id === id)
  const second = rows.find((r) => r.id === twinId)
  if (!first || !second) return c.json({ error: 'transaction not found' }, 404)

  // The merge rewrites one account's ledger and deletes a row from the other,
  // so the caller needs write permission on BOTH accounts.
  for (const r of [first, second]) {
    if (!(await canWriteAccount(c.env.DB, userId, r.account_id))) {
      return c.json({ error: 'no write permission on both accounts' }, 403)
    }
  }

  if (first.type === 'transfer' || second.type === 'transfer') {
    return c.json({ error: 'one of the transactions is already a transfer' }, 400)
  }
  if (first.account_id === second.account_id) {
    return c.json(
      { error: 'both transactions are on the same account — a transfer needs two accounts' },
      400,
    )
  }
  if (first.type === second.type) {
    return c.json(
      { error: 'the two legs must be one money-out (expense) and one money-in (income)' },
      400,
    )
  }
  if (Math.abs(first.amount - second.amount) > 0.01) {
    return c.json(
      { error: 'amounts differ — only equal-amount legs can be linked as one transfer' },
      400,
    )
  }

  const hasSplits = await c.env.DB.prepare(
    'SELECT 1 AS ok FROM transaction_splits WHERE transaction_id IN (?, ?) LIMIT 1',
  )
    .bind(first.id, second.id)
    .first()
  if (hasSplits) {
    return c.json({ error: 'a split transaction cannot be linked as a transfer' }, 409)
  }

  const inSettlement = await c.env.DB.prepare(
    'SELECT 1 AS ok FROM settlements WHERE from_transaction_id IN (?, ?) OR to_transaction_id IN (?, ?) LIMIT 1',
  )
    .bind(first.id, second.id, first.id, second.id)
    .first()
  if (inSettlement) {
    return c.json({ error: 'a settlement transaction cannot be linked as a transfer' }, 409)
  }

  const moneyOut = first.type === 'expense' ? first : second
  const moneyIn = first.type === 'expense' ? second : first

  // All validation is above, so the writes are a straight batch() conversion of
  // the server's db.transaction(). They must stay atomic: converting the
  // surviving leg without deleting the absorbed one double-counts the movement,
  // and deleting without preserving the hash lets a statement re-import
  // resurrect the leg the merge just removed.
  await c.env.DB.batch([
    c.env.DB
      .prepare(
        `UPDATE transactions
            SET type = 'transfer', destination_account_id = ?,
                category_id = NULL, tag = '[]', updated_at = datetime('now')
          WHERE id = ?`,
      )
      .bind(moneyIn.account_id, moneyOut.id),
    // Remember the absorbed leg's hash under ITS owner — that is the user whose
    // re-import of the statement must still see it as a duplicate.
    ...(moneyIn.import_hash
      ? [
          c.env.DB
            .prepare(
              'INSERT OR REPLACE INTO absorbed_import_hashes (user_id, hash, transaction_id) VALUES (?, ?, ?)',
            )
            .bind(moneyIn.user_id, moneyIn.import_hash, moneyOut.id),
        ]
      : []),
    c.env.DB.prepare('DELETE FROM transactions WHERE id = ?').bind(moneyIn.id),
  ])

  const row = await c.env.DB.prepare(
    'SELECT transactions.*, 0 AS has_splits FROM transactions WHERE id = ?',
  )
    .bind(moneyOut.id)
    .first()
  return c.json(row)
})

// ── Transaction splits ────────────────────────────────

wallet.get('/transactions/:id/splits', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')

  const txn = await c.env.DB.prepare('SELECT user_id FROM transactions WHERE id = ?')
    .bind(id)
    .first<{ user_id: string }>()
  if (!txn) return c.json({ error: 'transaction not found' }, 404)

  // Caller must be the owner or hold a share line.
  if (txn.user_id !== userId) {
    const mine = await c.env.DB.prepare(
      'SELECT 1 AS ok FROM transaction_splits WHERE transaction_id = ? AND user_id = ?',
    )
      .bind(id, userId)
      .first()
    if (!mine) {
      return c.json({ error: 'not authorised to view shares for this transaction' }, 403)
    }
  }

  const { results } = await c.env.DB.prepare(
    `SELECT ts.id, ts.transaction_id, ts.user_id, ts.share_amount, ts.note, ts.settled_at,
            ts.created_at, ts.status, ts.rejected_reason, ts.rejected_at, ts.proposed_amount,
            u.username
     FROM transaction_splits ts
     JOIN users u ON u.id = ts.user_id
     WHERE ts.transaction_id = ?
     ORDER BY ts.share_amount DESC`,
  )
    .bind(id)
    .all()
  return c.json(results)
})

/**
 * The settlement claim currently open against a split, or NULL.
 *
 * A debtor recording a payment writes settlement_split_lines rows and leaves the
 * split's own status alone — deliberately, see settlements.ts:262. So "someone
 * has paid this and is waiting on confirmation" lives here and nowhere else, and
 * the id is what lets a row name the payment it is waiting on.
 */
const OPEN_CLAIM = `(SELECT l.settlement_id
                       FROM settlement_split_lines l
                       JOIN settlements sx ON sx.id = l.settlement_id
                      WHERE l.share_id = ts.id AND sx.status = 'awaiting_confirmation'
                      LIMIT 1)`

/**
 * The state a claim is actually in, as one value the UI can group by.
 *
 * `ts.status` alone cannot answer this: a claimed-but-unconfirmed split is still
 * 'pending' in the column (above), so a naive status filter shows it as untouched
 * and invites the debtor to pay it a second time. The awaiting test therefore has
 * to come before the pass-through.
 *
 * The ELSE is a pass-through rather than a literal so 'approved' needs no edit
 * here when it lands.
 */
const CLAIM_STATE_SQL = `CASE
    WHEN ts.status = 'rejected' THEN 'rejected'
    WHEN ts.status = 'settled' THEN 'settled'
    WHEN ${OPEN_CLAIM} IS NOT NULL THEN 'awaiting_confirmation'
    ELSE ts.status
  END`

// GET /transactions/splits/mine — every claim standing against the caller, with
// enough of the underlying transaction to judge it (§6 review queue).
//
// Deliberately not date-filtered: a claim is outstanding until resolved, and the
// original report in this whole workstream was a recipient who could not find
// splits because the transaction list defaulted to the current month.
wallet.get('/transactions/splits/mine', async (c) => {
  const userId = c.get('userId')
  // role=creditor flips the question from "what do I owe" to "what is owed to
  // me" — the same rows read from the other side, which is what the Shared
  // page needs to show the transactions behind each balance.
  const asCreditor = str(c.req.query('role')) === 'creditor'
  const conditions = asCreditor
    ? ['t.user_id = ?', 'ts.user_id != t.user_id']
    : ['ts.user_id = ?']
  const binds: unknown[] = [userId]

  // `state` is the derived claim state (see OPEN_CLAIM below), `status` the raw
  // column. Both are accepted: the Shared page tabs filter on the derived value,
  // while Sidebar.tsx and the e2e suite pass ?status=pending, and silently
  // changing what that means would move the nav badge's count.
  const state = str(c.req.query('state'))
  const status = str(c.req.query('status'))
  if (state) {
    const wanted = state.split(',').map((s) => s.trim()).filter(Boolean)
    if (wanted.length === 0) return c.json([])
    conditions.push(`${CLAIM_STATE_SQL} IN (${wanted.map(() => '?').join(', ')})`)
    binds.push(...wanted)
  } else if (status) {
    conditions.push('ts.status = ?')
    binds.push(status)
  } else {
    conditions.push("ts.status != 'rejected'")
  }

  // Narrow to one counterparty. The Shared page renders a section per (group,
  // person) pair and used to fetch every split for the role and filter in the
  // browser; the person is the other side of the row, whichever side we read from.
  const counterparty = str(c.req.query('counterparty'))
  if (counterparty) {
    conditions.push(asCreditor ? 'ts.user_id = ?' : 't.user_id = ?')
    binds.push(counterparty)
  }

  // Restrict to people who share a group with the caller. A split can only be
  // made between co-members, so this narrows rather than filters — it exists so
  // a section keyed on a group shows that group's claims and no others.
  const groupId = str(c.req.query('groupId'))
  if (groupId) {
    conditions.push(
      `EXISTS (SELECT 1 FROM group_members gm_d
                JOIN group_members gm_c ON gm_c.group_id = gm_d.group_id
               WHERE gm_d.group_id = ? AND gm_d.user_id = ts.user_id
                 AND gm_c.user_id = t.user_id)`,
    )
    binds.push(groupId)
  }

  // Optional date narrowing on the underlying transaction (owner asked for it
  // on the review queue). Absent by default — a claim is outstanding until it
  // is resolved, whatever month it came from.
  const dateFrom = str(c.req.query('dateFrom'))
  if (dateFrom) { conditions.push('t.date >= ?'); binds.push(dateFrom) }
  const dateTo = str(c.req.query('dateTo'))
  if (dateTo) { conditions.push('t.date <= ?'); binds.push(dateTo) }

  const { results } = await c.env.DB.prepare(
    `SELECT ts.id, ts.transaction_id, ts.share_amount, ts.settled_amount, ts.offset_amount,
            ts.note,
            ts.status, ts.rejected_reason, ts.rejected_at, ts.proposed_amount, ts.settled_at,
            ts.created_at,
            ${CLAIM_STATE_SQL} AS claim_state,
            ${OPEN_CLAIM} AS settlement_id,
            t.date, t.merchant, t.description, t.amount AS transaction_amount, t.type,
            t.category_id, cat.icon AS category_icon, cat.color AS category_color,
            cat.name AS category_name, t.tag,
            u.username AS owner_username, t.user_id AS owner_id,
            du.username AS debtor_username, ts.user_id AS debtor_id
     FROM transaction_splits ts
     JOIN transactions t ON t.id = ts.transaction_id
     JOIN users u ON u.id = t.user_id
     JOIN users du ON du.id = ts.user_id
     LEFT JOIN categories cat ON cat.id = t.category_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY t.date DESC, ts.created_at DESC`,
  )
    .bind(...binds)
    .all()
  return c.json(results)
})

/**
 * Bulk approve is capped at the same 500 as splits/status: an unbounded id list
 * becomes an unbounded IN clause.
 */
const MAX_BULK_SPLITS = 500

// POST /transactions/splits/approve — agree to several claims at once.
//
// No ordering hazard against /transactions/splits/:id/approve despite the shared
// prefix: that route needs a fourth segment, so the two cannot both match. The
// literal /transactions/splits/mine and /status alongside it are the same shape.
wallet.post('/transactions/splits/approve', async (c) => {
  const userId = c.get('userId')
  const b = await body(c)
  const ids = b.ids
  if (!Array.isArray(ids) || ids.length === 0) {
    return c.json({ error: 'ids array is required and must be non-empty' }, 400)
  }
  if (ids.length > MAX_BULK_SPLITS) {
    return c.json({ error: `cannot approve more than ${MAX_BULK_SPLITS} splits at once` }, 400)
  }
  const placeholders = ids.map(() => '?').join(', ')
  // user_id scoping in the WHERE, not a preflight: another user's id simply does
  // not match, so a mixed list approves the caller's own claims and silently
  // skips the rest rather than failing the whole batch or leaking which ids
  // exist. The returned count says how many actually moved.
  const res = await c.env.DB.prepare(
    `UPDATE transaction_splits
        SET status = 'approved', approved_at = datetime('now')
      WHERE id IN (${placeholders}) AND user_id = ? AND status = 'pending'`,
  )
    .bind(...ids.map(String), userId)
    .run()
  return c.json({ approved: res.meta?.changes ?? 0 })
})

/**
 * POST /transactions/splits/:id/approve — the recipient agrees they owe it.
 *
 * The review queue used to empty only when money moved, so the nav badge could
 * never be cleared by acknowledging a claim — and a badge that cannot be cleared
 * is one people stop reading, which is the failure this whole workstream exists
 * to fix.
 *
 * Approval deliberately does NOT gate the balance: an approved claim is owed
 * exactly as a pending one is (worker/routes/groups.ts:407). All it changes is
 * whether the recipient still has to look at it.
 */
wallet.post('/transactions/splits/:id/approve', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')

  const row = await c.env.DB.prepare(
    `UPDATE transaction_splits
        SET status = 'approved', approved_at = datetime('now')
      WHERE id = ? AND user_id = ? AND status = 'pending'
      RETURNING *`,
  )
    .bind(id, userId)
    .first()

  if (!row) {
    // 404 for someone else's split, the same non-disclosure rule the reject
    // route and the group routes use — an id must not be probeable.
    const split = await c.env.DB.prepare(
      'SELECT status, user_id FROM transaction_splits WHERE id = ?',
    )
      .bind(id)
      .first<{ status: string; user_id: string }>()
    if (!split || split.user_id !== userId) return c.json({ error: 'split not found' }, 404)
    return c.json({ error: `this split is already ${split.status}` }, 409)
  }
  return c.json(row)
})

// POST /transactions/splits/:id/unapprove — take the agreement back.
//
// Approval has to be reversible or it is a trap: it is one click, and a
// recipient who agrees and then spots the problem would otherwise be locked in.
// Only until money moves — after that the settlement is the thing to undo.
wallet.post('/transactions/splits/:id/unapprove', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')

  const split = await c.env.DB.prepare(
    'SELECT id, user_id, status, settled_amount FROM transaction_splits WHERE id = ?',
  )
    .bind(id)
    .first<{ id: string; user_id: string; status: string; settled_amount: number }>()
  if (!split || split.user_id !== userId) return c.json({ error: 'split not found' }, 404)
  if (split.settled_amount > 0.005) {
    return c.json(
      { error: 'this split has been (partly) settled; undo the settlement first' },
      409,
    )
  }
  // An open payment claim also blocks it: the split is spoken for, and dropping
  // it back into the review queue would invite rejecting something already paid.
  const claimed = await c.env.DB.prepare(
    `SELECT 1 AS ok FROM settlement_split_lines l
       JOIN settlements sx ON sx.id = l.settlement_id
      WHERE l.share_id = ? AND sx.status = 'awaiting_confirmation'`,
  )
    .bind(id)
    .first()
  if (claimed) {
    return c.json({ error: 'a payment is awaiting confirmation on this split' }, 409)
  }

  const row = await c.env.DB.prepare(
    `UPDATE transaction_splits SET status = 'pending', approved_at = NULL
      WHERE id = ? AND status = 'approved'
      RETURNING *`,
  )
    .bind(id)
    .first()
  if (!row) return c.json({ error: `this split is ${split.status}, not approved` }, 409)
  return c.json(row)
})

// POST /transactions/splits/:id/reject — the recipient declines a claim (§5.2).
//
// Rejection is the review step. It is the recipient's only lever, so it belongs
// to them alone: the payer cannot reject on their behalf, and rejecting is not
// the same as settling — no money moves, the claim simply stops existing. The
// payer's effective expense returns to the full amount because the split no
// longer counts anywhere, and they are free to re-split with a corrected figure.
wallet.post('/transactions/splits/:id/reject', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')
  const b = await body(c)
  const reason = typeof b.reason === 'string' ? b.reason.slice(0, 500) : ''

  const split = await c.env.DB.prepare(
    'SELECT id, user_id, status, settled_amount, share_amount FROM transaction_splits WHERE id = ?',
  )
    .bind(id)
    .first<{
      id: string
      user_id: string
      status: string
      settled_amount: number
      share_amount: number
    }>()
  // 404 rather than 403 for someone else's split — the same non-disclosure rule
  // the group routes use, so an id cannot be probed for existence.
  if (!split || split.user_id !== userId) {
    return c.json({ error: 'split not found' }, 404)
  }

  if (split.status === 'rejected') {
    return c.json({ error: 'this split has already been rejected' }, 409)
  }
  // Money has already changed hands against this claim, in whole or in part.
  // Rejecting now would erase a debt that was really paid, so the settlement has
  // to be undone first — the same guard B-04 puts on re-splitting.
  if (split.status === 'settled' || split.settled_amount > 0.005) {
    return c.json(
      { error: 'this split has been (partly) settled; undo the settlement before rejecting it' },
      409,
    )
  }
  if (split.status === 'awaiting_confirmation') {
    return c.json(
      { error: 'a payment is awaiting confirmation on this split; resolve that first' },
      409,
    )
  }

  // The debtor's counter-offer: "I don't owe my whole share, but I do owe this
  // much." Optional — a plain rejection still means "I owe nothing". Bounded by
  // THIS split's own share_amount, not the transaction's gross: a multi-way
  // split's gross is shared with other, unrelated claims, and a proposal over
  // this debtor's own share is not a counter-offer, it is the claim as billed.
  let proposedAmount: number | null = null
  if (b.proposedAmount !== undefined && b.proposedAmount !== null) {
    const raw = Number(b.proposedAmount)
    if (!Number.isFinite(raw)) {
      return c.json({ error: 'proposedAmount must be a finite number' }, 400)
    }
    proposedAmount = Math.round(raw * 100) / 100
    if (proposedAmount <= 0 || proposedAmount >= split.share_amount) {
      return c.json(
        {
          error:
            `proposed amount must be greater than 0 and less than your current share ` +
            `(RM ${split.share_amount.toFixed(2)})`,
        },
        400,
      )
    }
  }

  const row = await c.env.DB.prepare(
    // Rejecting stays reachable from 'approved': approval is reversible until
    // money moves, and a recipient who agreed to a claim and then found it wrong
    // must not be locked into it. The preflight above already refuses once
    // anything has been paid.
    `UPDATE transaction_splits
     SET status = 'rejected', rejected_reason = ?, rejected_at = datetime('now'),
         proposed_amount = ?
     WHERE id = ? AND status IN ('pending', 'approved')
     RETURNING *`,
  )
    .bind(reason, proposedAmount, id)
    .first()
  // The guard above and this WHERE can disagree only if another request moved
  // the row in between; report that rather than a misleading success.
  if (!row) return c.json({ error: 'split is no longer open' }, 409)

  return c.json(row)
})

// POST /transactions/splits/:id/accept-proposal — the payer agrees to the
// debtor's counter-offer from a rejection.
//
// The debtor proposed the smaller amount when they rejected the claim;
// accepting it is the payer agreeing to be owed less, not the debtor agreeing
// to anything new, so the row rests at 'approved' straight away — the same
// "paying implies agreeing" rule the settlement path uses (CLAUDE.md §3),
// applied one step earlier because here it is the payer, not money, doing the
// agreeing.
wallet.post('/transactions/splits/:id/accept-proposal', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')

  const split = await c.env.DB.prepare(
    `SELECT ts.id, ts.transaction_id, ts.user_id, ts.status, ts.settled_amount,
            ts.proposed_amount, ts.rejected_reason, ts.rejected_at,
            t.user_id AS owner_id, t.amount AS transaction_amount
       FROM transaction_splits ts
       JOIN transactions t ON t.id = ts.transaction_id
      WHERE ts.id = ?`,
  )
    .bind(id)
    .first<{
      id: string
      transaction_id: string
      user_id: string
      status: string
      settled_amount: number
      proposed_amount: number | null
      rejected_reason: string
      rejected_at: string | null
      owner_id: string
      transaction_amount: number
    }>()
  // 404 for someone else's transaction, or an id that does not exist — the same
  // non-disclosure rule every other split route uses; the caller here is the
  // payer (the transaction owner), not the debtor who made the claim.
  if (!split || split.owner_id !== userId) return c.json({ error: 'split not found' }, 404)

  if (split.status !== 'rejected' || split.proposed_amount === null) {
    return c.json({ error: 'this split has no counter-offer to accept' }, 409)
  }
  if (split.settled_amount > 0.005) {
    return c.json(
      { error: 'this split has been (partly) settled; undo the settlement first' },
      409,
    )
  }

  // The payer DOES usually have a row of their own on this transaction — every
  // mode but 'none' writes one (POST /transactions/:id/split, "equal"/"custom"
  // branches) — and accepting a smaller debtor share has to shrink it, or the
  // rows stop summing to the transaction's gross the moment this commits. Only
  // when no payer row exists ('none' mode — a single recipient owing the whole
  // amount) is there nothing to adjust, and one is inserted instead.
  const gross = Math.abs(split.transaction_amount)
  const payerRow = await c.env.DB.prepare(
    'SELECT 1 AS ok FROM transaction_splits WHERE transaction_id = ? AND user_id = ?',
  )
    .bind(split.transaction_id, split.owner_id)
    .first()

  // Preflight only — a clear 409 in the common case. The actual guard that
  // decides whether anything is written lives in the UPDATE's WHERE below,
  // because this JS read can go stale between here and the batch committing
  // (two concurrent accepts on two different debtor rows of the same
  // multi-share transaction). Excludes the payer's own row: it is the
  // remainder, not one of the claims being summed against the gross.
  const others = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(share_amount), 0) AS total
       FROM transaction_splits
      WHERE transaction_id = ? AND id != ? AND user_id != ? AND status != 'rejected'`,
  )
    .bind(split.transaction_id, id, split.owner_id)
    .first<{ total: number }>()
  const othersTotal = others?.total ?? 0
  if (othersTotal + split.proposed_amount >= gross - 0.005) {
    return c.json(
      { error: 'accepting this proposal would leave the payer nothing left to keep' },
      409,
    )
  }

  // The debtor row. Guarded in the WHERE by the SAME invariant checked above,
  // but recomputed from live data at commit time rather than trusting the JS
  // read — the only way two concurrent accept-proposal calls against different
  // debtor rows of one multi-share transaction cannot jointly push the total
  // past the gross. If this matches 0 rows, nothing below in this batch is
  // allowed to apply either (see the payer-row write's own EXISTS guard).
  const debtorUpdate = c.env.DB.prepare(
    `UPDATE transaction_splits
        SET share_amount = proposed_amount, status = 'approved', approved_at = datetime('now'),
            rejected_reason = '', rejected_at = NULL, proposed_amount = NULL
      WHERE id = ? AND status = 'rejected' AND proposed_amount IS NOT NULL
        AND settled_amount < 0.005
        AND (
          SELECT COALESCE(SUM(share_amount), 0) FROM transaction_splits
           WHERE transaction_id = ? AND id != ? AND user_id != ? AND status != 'rejected'
        ) + proposed_amount < (SELECT ABS(amount) FROM transactions WHERE id = ?) - 0.005
      RETURNING *`,
  ).bind(id, split.transaction_id, id, split.owner_id, split.transaction_id)

  // The payer's row (or its absence). Guarded on the debtor row just above
  // having actually landed as 'approved' — statements in one batch() run
  // sequentially inside the same atomic transaction, so by the time this one
  // executes it sees whatever the debtor UPDATE just committed. If that UPDATE
  // matched 0 rows the debtor row is still 'rejected' and this EXISTS is
  // false, so neither the UPDATE nor the INSERT variant below writes anything
  // — the two legs succeed or fail together without a separate compensation
  // pass for the common case.
  const payerWrite = payerRow
    ? c.env.DB.prepare(
        `UPDATE transaction_splits
            SET share_amount = (SELECT ABS(amount) FROM transactions WHERE id = ?)
                                - (SELECT COALESCE(SUM(share_amount), 0) FROM transaction_splits
                                    WHERE transaction_id = ? AND user_id != ? AND status != 'rejected')
          WHERE transaction_id = ? AND user_id = ?
            AND EXISTS (SELECT 1 FROM transaction_splits WHERE id = ? AND status = 'approved')`,
      ).bind(
        split.transaction_id, split.transaction_id, split.owner_id,
        split.transaction_id, split.owner_id, id,
      )
    : // 'none' mode: no payer row exists yet. Insert one with the same shape
      // splitInsert() uses (id/transaction_id/user_id/share_amount/note/
      // created_at), only reachable when this debtor row is the transaction's
      // sole non-owner split (otherwise a payer row would already exist from
      // the 'equal'/'custom' re-split branch), so there is no concurrent
      // second insert to worry about.
      c.env.DB.prepare(
        `INSERT INTO transaction_splits (id, transaction_id, user_id, share_amount, note, created_at)
         SELECT lower(hex(randomblob(16))), ?, ?,
                (SELECT ABS(amount) FROM transactions WHERE id = ?)
                  - (SELECT COALESCE(SUM(share_amount), 0) FROM transaction_splits
                      WHERE transaction_id = ? AND user_id != ? AND status != 'rejected'),
                '', datetime('now')
          WHERE EXISTS (SELECT 1 FROM transaction_splits WHERE id = ? AND status = 'approved')
            AND NOT EXISTS (
              SELECT 1 FROM transaction_splits WHERE transaction_id = ? AND user_id = ?
            )`,
      ).bind(
        split.transaction_id, split.owner_id, split.transaction_id,
        split.transaction_id, split.owner_id, id,
        split.transaction_id, split.owner_id,
      )

  const [debtorResult, payerResult] = await c.env.DB.batch([debtorUpdate, payerWrite])
  const debtorChanges = debtorResult.meta?.changes ?? 0
  const payerChanges = payerResult.meta?.changes ?? 0

  // The preflight above and the WHERE can disagree only if another request
  // moved this row, or a sibling share on the same transaction, in between;
  // report that rather than a misleading success.
  if (debtorChanges !== 1) {
    return c.json({ error: 'this split is no longer open to a counter-offer' }, 409)
  }
  // Defensive only: the payer write's own guard means this should never fire
  // when the debtor update above succeeded. If it somehow does, undo the
  // debtor row rather than leave the two halves of this transaction
  // inconsistent — the same CAS-plus-compensation idiom POST /settlements uses
  // for its own guarded batch (settlements.ts).
  if (payerChanges !== 1) {
    await c.env.DB.prepare(
      `UPDATE transaction_splits
          SET status = 'rejected', proposed_amount = ?, rejected_reason = ?, rejected_at = ?,
              approved_at = NULL
        WHERE id = ?`,
    )
      .bind(split.proposed_amount, split.rejected_reason, split.rejected_at, id)
      .run()
    console.warn(`accept-proposal ${id} rolled back: payer-row write did not take effect`)
    return c.json({ error: 'could not update the payer’s share; please retry' }, 409)
  }

  const row = debtorResult.results?.[0]
  return c.json(row)
})

// DELETE /transactions/splits/:id — the payer withdraws a claim they made.
//
// The mirror of reject, from the other side. Rejecting was the recipient's only
// lever and the payer had none: a split made by mistake — wrong person, wrong
// amount, wrong transaction — could only be got rid of by asking the person it
// was aimed at to reject it, which is an odd thing to have to ask for.
//
// Allowed until money moves, exactly as reject is: 'pending' or 'approved', and
// nothing settled or awaiting confirmation against it. Past that point the claim
// has a payment attached and the settlement is the thing to undo first.
wallet.delete('/transactions/splits/:id', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')
  const db = c.env.DB

  const split = await db
    .prepare(
      `SELECT ts.id, ts.transaction_id, ts.user_id, ts.status, ts.settled_amount,
              t.user_id AS owner_id
         FROM transaction_splits ts
         JOIN transactions t ON t.id = ts.transaction_id
        WHERE ts.id = ?`,
    )
    .bind(id)
    .first<{
      id: string
      transaction_id: string
      user_id: string
      status: string
      settled_amount: number
      owner_id: string
    }>()
  // 404 rather than 403 for someone else's split — the same non-disclosure rule
  // reject and the group routes use, so an id cannot be probed for existence.
  if (!split || split.owner_id !== userId) return c.json({ error: 'split not found' }, 404)
  // The payer's own row records their half of the cost; it is not a claim on
  // anybody, so there is nothing to withdraw. Cancelling the recipient's row
  // takes this one with it (below).
  if (split.user_id === split.owner_id) {
    return c.json({ error: 'that is your own share, not a claim you can cancel' }, 400)
  }

  if (split.status === 'settled' || split.settled_amount > 0.005) {
    return c.json(
      { error: 'this split has been (partly) settled; undo the settlement before cancelling it' },
      409,
    )
  }
  const claimed = await db
    .prepare(
      `SELECT 1 AS ok FROM settlement_split_lines l
         JOIN settlements sx ON sx.id = l.settlement_id
        WHERE l.share_id = ? AND sx.status = 'awaiting_confirmation'`,
    )
    .bind(id)
    .first()
  if (claimed) {
    return c.json(
      { error: 'a payment is awaiting confirmation on this split; resolve that first' },
      409,
    )
  }

  // Guarded in the WHERE rather than on the row read above, so a concurrent
  // settle or reject loses the race cleanly instead of being overwritten. A
  // rejected claim is deliberately not cancellable: it is already inert, and the
  // recipient's rejection — and their reason — is a record, not clutter.
  const res = await db
    .prepare(
      `DELETE FROM transaction_splits
        WHERE id = ? AND status IN ('pending', 'approved') AND settled_amount <= 0.005`,
    )
    .bind(id)
    .run()
  if (!res.meta.changes) return c.json({ error: 'this split is no longer open' }, 409)

  // With the last claim gone the payer's own share row describes a split that no
  // longer exists, so it goes too and the transaction reads as unsplit again.
  //
  // Separate from the DELETE above rather than batched with it: the guard has to
  // be able to fail without taking the owner row with it. If this second step
  // never runs the leftover row is inert — has_splits (:685) and
  // EFFECTIVE_AMOUNT_SQL both ignore rows belonging to the transaction's owner —
  // and the next re-split clears it, since that path deletes every row first.
  const { results: rest } = await db
    .prepare('SELECT id, user_id FROM transaction_splits WHERE transaction_id = ?')
    .bind(split.transaction_id)
    .all<{ id: string; user_id: string }>()
  if (rest.length > 0 && rest.every((r) => r.user_id === split.owner_id)) {
    await db
      .prepare('DELETE FROM transaction_splits WHERE transaction_id = ? AND user_id = ?')
      .bind(split.transaction_id, split.owner_id)
      .run()
  }

  return c.body(null, 204)
})

/**
 * INSERT for one split row.
 *
 * The note is capped here rather than at each caller: both the single and the
 * bulk route write through this, and a cap that lives in one of them is a cap
 * the other silently lacks.
 */
const splitInsert = (db: D1Database, txnId: string, userId: string, amount: number, note: string) =>
  db
    .prepare(
      `INSERT INTO transaction_splits (id, transaction_id, user_id, share_amount, note, created_at)
       VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, datetime('now'))
       RETURNING *`,
    )
    .bind(txnId, userId, amount, note.slice(0, 500))

// Quick single-transaction split — split with one recipient (full amount or split).
wallet.post('/transactions/:id/split', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')
  const b = await body(c)
  const recipientId = b.recipientId
  const splitMode = b.splitMode
  const shareAmounts = b.shareAmounts
  // The payer's explanation of the claim, shown to the recipient in the review
  // queue. Stored only on the recipient's row — it is addressed to them, and
  // echoing it on the payer's own row would read as a note to self. Length is
  // capped in splitInsert.
  const note = typeof b.note === 'string' ? b.note : ''

  // 1. Transaction exists and the caller owns it.
  const txn = await c.env.DB.prepare('SELECT id, user_id, amount FROM transactions WHERE id = ?')
    .bind(id)
    .first<{ id: string; user_id: string; amount: number }>()
  if (!txn) return c.json({ error: 'transaction not found' }, 404)
  if (txn.user_id !== userId) {
    return c.json({ error: 'only the transaction owner can share' }, 403)
  }

  // B-04: re-splitting replaces every share row, which would erase settlement
  // history and resurrect an already-paid debt. Block it while any share on this
  // transaction has been settled or partially paid.
  if (await hasSettledShare(c.env.DB, id)) {
    return c.json(
      { error: 'this split has been (partly) settled; undo the settlement before changing it' },
      409,
    )
  }

  // 2. Recipient must be a co-group member.
  const allowed = new Set(await coGroupUserIds(c.env.DB, txn.user_id))
  if (!allowed.has(String(recipientId))) {
    return c.json({ error: 'recipient is not a group co-member' }, 400)
  }

  // 3. splitMode.
  const validModes = ['none', 'equal', 'custom']
  if (typeof splitMode !== 'string' || !validModes.includes(splitMode)) {
    return c.json({ error: 'splitMode must be "none", "equal", or "custom"' }, 400)
  }

  // 4. Share amounts per mode.
  // No initialiser: every branch below assigns, and eslint's no-useless-assignment
  // flags a dead `= []` that TypeScript's control-flow analysis already proves
  // unnecessary.
  let shares: Array<{ userId: string; shareAmount: number; note: string }>

  if (splitMode === 'none') {
    // Recipient owes 100% of the amount — no payer row (see CLAUDE.md §6).
    shares = [{ userId: String(recipientId), shareAmount: txn.amount, note }]
  } else if (splitMode === 'equal') {
    const [ownerShare, recipientShare] = splitEqually(txn.amount, 2)
    shares = [
      { userId, shareAmount: ownerShare, note: '' },
      { userId: String(recipientId), shareAmount: recipientShare, note },
    ]
  } else {
    if (!Array.isArray(shareAmounts) || shareAmounts.length !== 2) {
      return c.json({ error: 'shareAmounts must be array of 2 amounts' }, 400)
    }
    for (const amt of shareAmounts) {
      if (!Number.isFinite(amt) || amt <= 0) {
        return c.json({ error: 'each share amount must be a positive finite number' }, 400)
      }
    }
    const sum = shareAmounts.reduce((acc: number, a: number) => acc + a, 0)
    if (Math.abs(sum - txn.amount) > 0.015) {
      return c.json({ error: `amounts must sum to ${txn.amount}; got ${sum}` }, 400)
    }
    shares = [
      { userId, shareAmount: shareAmounts[0], note: '' },
      { userId: String(recipientId), shareAmount: shareAmounts[1], note },
    ]
  }

  // 5. Replace the share set atomically. The DELETE and the INSERTs must commit
  // together — a transaction left with its old shares deleted and the new ones
  // missing looks unsplit while the ledger still says otherwise.
  const results = await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM transaction_splits WHERE transaction_id = ?').bind(id),
    ...shares.map((s) => splitInsert(c.env.DB, id, s.userId, s.shareAmount, s.note)),
  ])

  return c.json(results.slice(1).flatMap((r) => r.results), 201)
})

// ── Bulk transaction splits ───────────────────────────
// POST /transactions/splits — split multiple transactions at once.
// Body: { transactions: Array<{ transactionId, shares: Array<{ userId, shareAmount, note? }> }> }
wallet.post('/transactions/splits', async (c) => {
  const userId = c.get('userId')
  const b = await body(c)

  type ShareEntry = { userId: string; shareAmount: number; note?: string }
  type TxnPayload = { transactionId: string; shares: ShareEntry[] }
  const transactions = b.transactions as TxnPayload[] | undefined

  // 1. Top-level shape check.
  if (!Array.isArray(transactions) || transactions.length === 0) {
    return c.json({ error: 'transactions array is required and must be non-empty' }, 400)
  }
  // 2. Unbounded IN clause guard.
  if (transactions.length > 500) {
    return c.json({ error: 'cannot share more than 500 transactions at once' }, 400)
  }
  // 3. Per-element structural validation.
  for (const tx of transactions) {
    if (typeof tx.transactionId !== 'string' || tx.transactionId.length === 0) {
      return c.json({ error: 'each transactionId must be a non-empty string' }, 400)
    }
    if (!Array.isArray(tx.shares) || tx.shares.length === 0) {
      return c.json({ error: `shares array is required for transaction ${tx.transactionId}` }, 400)
    }
  }
  // 4. Share amount positivity.
  for (const tx of transactions) {
    for (const s of tx.shares) {
      const amt = Number(s.shareAmount)
      if (!Number.isFinite(amt) || amt <= 0) {
        return c.json({ error: 'each share amount must be a positive number' }, 400)
      }
    }
  }

  // 5. Fetch all transactions in one query.
  const transactionIds = transactions.map((tx) => tx.transactionId)
  const placeholders = transactionIds.map(() => '?').join(',')
  const { results: txnRows } = await c.env.DB.prepare(
    `SELECT id, user_id, amount, account_id FROM transactions WHERE id IN (${placeholders})`,
  )
    .bind(...transactionIds)
    .all<{ id: string; user_id: string; amount: number; account_id: string }>()
  const txnMap = new Map(txnRows.map((t) => [t.id, t]))

  if (txnMap.size !== transactionIds.length) {
    return c.json({ error: 'one or more transactions not found' }, 400)
  }

  // 6. Owner-only auth check — only the transaction owner may set bulk splits.
  for (const tx of transactions) {
    if (txnMap.get(tx.transactionId)!.user_id !== userId) {
      return c.json({ error: `only the owner can share transaction ${tx.transactionId}` }, 403)
    }
  }

  // 7. Co-group membership (S-3).
  //
  // The server calls coGroupUserIds() once **per transaction** inside this loop.
  // Step 6 has just proved every transaction is owned by the caller, so the set
  // is identical every time — one query instead of N, which on D1 is N network
  // round trips for a 500-transaction bulk share.
  const allowed = new Set(await coGroupUserIds(c.env.DB, userId))
  for (const tx of transactions) {
    for (const s of tx.shares) {
      if (!allowed.has(String(s.userId))) {
        return c.json(
          {
            error: `user ${s.userId} is not a group co-member with transaction ${tx.transactionId}'s owner`,
          },
          400,
        )
      }
    }
  }

  // 8. Sum validation BEFORE any write.
  for (const tx of transactions) {
    const txn = txnMap.get(tx.transactionId)!
    const sum = tx.shares.reduce((acc, s) => acc + Number(s.shareAmount), 0)
    if (Math.abs(sum - txn.amount) > 0.015) {
      return c.json(
        {
          error: `share amounts for transaction ${tx.transactionId} must sum to ${txn.amount}; got ${sum}`,
        },
        400,
      )
    }
  }

  // 8b. B-04: refuse to replace shares that have been (partly) settled.
  // The server calls hasSettledShare() per transaction — again one query each.
  // One set-based query answers it for the whole batch.
  const { results: settledRows } = await c.env.DB.prepare(
    `SELECT DISTINCT transaction_id FROM transaction_splits
      WHERE transaction_id IN (${placeholders})
        AND (settled_at IS NOT NULL OR settled_amount > 0)`,
  )
    .bind(...transactionIds)
    .all<{ transaction_id: string }>()
  const settled = new Set(settledRows.map((r) => r.transaction_id))
  for (const tx of transactions) {
    if (settled.has(tx.transactionId)) {
      return c.json(
        {
          error: `transaction ${tx.transactionId} has a settled split; undo the settlement before re-sharing`,
        },
        409,
      )
    }
  }

  // 9. One atomic batch: every DELETE and INSERT commits together, as
  // db.transaction() did. A partial apply would leave some transactions
  // re-split and others stripped of their shares.
  const writes = []
  for (const tx of transactions) {
    writes.push(
      c.env.DB.prepare('DELETE FROM transaction_splits WHERE transaction_id = ?').bind(
        tx.transactionId,
      ),
    )
    for (const s of tx.shares) {
      writes.push(
        splitInsert(c.env.DB, tx.transactionId, String(s.userId), Number(s.shareAmount), s.note ?? ''),
      )
    }
  }
  await c.env.DB.batch(writes)

  return c.json({ message: 'transactions shared successfully', transactionIds }, 201)
})

// Batch split status check — returns { transactionId, hasSplits } for each ID.
wallet.post('/transactions/splits/status', async (c) => {
  const userId = c.get('userId')
  const b = await body(c)
  const transactionIds = b.transactionIds as string[] | undefined

  if (!Array.isArray(transactionIds) || transactionIds.length === 0) return c.json([])
  if (transactionIds.length > 500) {
    return c.json({ error: 'cannot check more than 500 transactions at once' }, 400)
  }

  const placeholders = transactionIds.map(() => '?').join(',')

  // Only return split status for transactions the caller owns.
  //
  // B-08: the second query deliberately does NOT filter by user_id — a
  // "Keep as-is" split writes only the recipient's row, so scoping by the
  // owner made the status report hasSplits:false while the transaction list
  // badged the same row as split. Owner scoping is enforced by ownedIds below.
  const [owned, shared] = await c.env.DB.batch<{ id: string } | { transaction_id: string }>([
    c.env.DB
      .prepare(`SELECT id FROM transactions WHERE id IN (${placeholders}) AND user_id = ?`)
      .bind(...transactionIds, userId),
    c.env.DB
      .prepare(
        // Must match the list query's has_splits exactly, or a row is badged in
        // one place and not the other — the drift this route's comment warns of.
        // Two conditions: rejected claims do not count, and neither does the
        // owner's own row. An equal split leaves the owner a row of their own;
        // once the only other participant rejects, the transaction is shared
        // with nobody and must stop claiming otherwise.
        `SELECT DISTINCT transaction_id FROM transaction_splits
         WHERE transaction_id IN (${placeholders}) AND status != 'rejected' AND user_id != ?`,
      )
      .bind(...transactionIds, userId),
  ])

  const ownedIds = new Set((owned.results as { id: string }[]).map((r) => r.id))
  const sharedIds = new Set(
    (shared.results as { transaction_id: string }[]).map((r) => r.transaction_id),
  )

  return c.json(
    transactionIds
      .filter((id) => ownedIds.has(id))
      .map((id) => ({ transactionId: id, hasSplits: sharedIds.has(id) })),
  )
})

// ── Budgets ──────────────────────────────────────────

wallet.get('/budgets', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM budgets WHERE user_id = ? ORDER BY created_at ASC',
  )
    .bind(c.get('userId'))
    .all()
  return c.json(results)
})

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

// B-15 residual: budgets must count only the caller's EFFECTIVE spend — when a
// transaction they own has been split, their own `share_amount` (0 if they have
// no share row), not the full transaction amount. Computed as one set-based
// aggregate (mirroring lib/sharing.ts effectiveAmount()) rather than a per-row
// loop over a month of transactions — which matters far more on D1, where a
// per-row loop is a per-row network round trip.
wallet.get('/budgets/spending', async (c) => {
  const userId = c.get('userId')
  const from = str(c.req.query('from'))
  const to = str(c.req.query('to'))

  // FEAT-066: Budgets' "Rolling 30d" toggle needs a trailing window, not a
  // calendar month — an explicit date range in place of `month`. Same
  // aggregate query, same effective-amount accounting, just a different WHERE.
  if (from !== undefined || to !== undefined) {
    if (!from || !to || !ISO_DATE_RE.test(from) || !ISO_DATE_RE.test(to)) {
      return c.json({ error: 'from and to must both be YYYY-MM-DD' }, 400)
    }
    // N8: 'YYYY-MM-DD' strings compare lexicographically the same as
    // chronologically, so a plain string comparison catches a reversed range.
    if (from > to) {
      return c.json({ error: 'from must not be after to' }, 400)
    }
    const { results } = await c.env.DB.prepare(
      `SELECT t.category_id AS categoryId,
              MAX(0, SUM((${EFFECTIVE_AMOUNT_SQL('t')}) * ${SPEND_SIGN_SQL('t')})) AS spent
       FROM transactions t
       WHERE t.user_id = ?
         AND ${SPEND_ROWS_SQL('t')}
         AND t.is_balance_only = 0
         AND t.category_id IS NOT NULL
         AND t.date >= ? AND t.date <= ?
       GROUP BY t.category_id`,
    )
      // EFFECTIVE_AMOUNT_SQL's bind leads — its placeholder is in the projection.
      .bind(userId, userId, from, to)
      .all()
    return c.json(results)
  }

  const month = str(c.req.query('month')) ?? todayStr().slice(0, 7)
  if (!MONTH_RE.test(month)) {
    return c.json({ error: 'month must be in YYYY-MM format' }, 400)
  }

  // §3: this used to charge the budget the caller's own share_amount as soon as
  // a split existed — pure accrual, which decision §9.1 rejects. The budget now
  // carries the full amount until money actually comes back, matching the
  // transaction list and the dashboard. Balance-only legs never count.
  const { results } = await c.env.DB.prepare(
    `SELECT t.category_id AS categoryId,
            MAX(0, SUM((${EFFECTIVE_AMOUNT_SQL('t')}) * ${SPEND_SIGN_SQL('t')})) AS spent
     FROM transactions t
     WHERE t.user_id = ?
       AND ${SPEND_ROWS_SQL('t')}
       AND t.is_balance_only = 0
       AND t.category_id IS NOT NULL
       AND t.date LIKE ?
     GROUP BY t.category_id`,
  )
    // EFFECTIVE_AMOUNT_SQL's bind leads — its placeholder is in the projection.
    .bind(userId, userId, `${month}-%`)
    .all()

  return c.json(results)
})

/** Shift a 'YYYY-MM' key by whole months. Mirrors the client's `shiftMonth` (dashboard/insights.ts) — day-1 local-Date arithmetic, so month-end overflow (2026-12 - 5 → 2026-07) normalises without a timezone-sensitive conversion. */
function shiftMonthStr(month: string, offset: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + offset, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

// FEAT-018: per-category spend for each of the last N months — the shared
// input for the suggestions engine (src/modules/wallet/budgets/insights.ts)
// and the 6-month budget-vs-actual chart. Same effective-amount accounting as
// /budgets/spending above, just grouped by month too instead of pinned to one.
wallet.get('/budgets/spending-history', async (c) => {
  const userId = c.get('userId')
  const monthsParam = Number(c.req.query('months') ?? '6')
  const months = Number.isInteger(monthsParam) && monthsParam >= 1 && monthsParam <= 24 ? monthsParam : 6
  const currentMonth = todayStr().slice(0, 7)
  const startMonth = shiftMonthStr(currentMonth, -(months - 1))
  // Upper-bounded too, not just >= startMonth — a future-dated transaction
  // (nothing in this route rejects one) would otherwise produce a month key
  // past the current one, and the suggestions engine's "last 3 months"
  // window (insights.ts) would silently shift into the future.
  const endExclusive = shiftMonthStr(currentMonth, 1)

  const { results } = await c.env.DB.prepare(
    `SELECT strftime('%Y-%m', t.date) AS month,
            t.category_id AS categoryId,
            MAX(0, SUM((${EFFECTIVE_AMOUNT_SQL('t')}) * ${SPEND_SIGN_SQL('t')})) AS spent
     FROM transactions t
     WHERE t.user_id = ?
       AND ${SPEND_ROWS_SQL('t')}
       AND t.is_balance_only = 0
       AND t.category_id IS NOT NULL
       AND t.date >= ? AND t.date < ?
     GROUP BY month, t.category_id
     ORDER BY month ASC`,
  )
    // EFFECTIVE_AMOUNT_SQL's bind leads — its placeholder is in the projection.
    .bind(userId, userId, `${startMonth}-01`, `${endExclusive}-01`)
    .all()

  return c.json(results)
})

// C2: shared minimal check for budget limits and goal targets.
function positiveAmountError(v: unknown, field: string): string | null {
  const amt = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN
  if (!Number.isFinite(amt) || amt <= 0) return `${field} must be a positive number`
  return null
}

// N7: `rolloverEnabled` reached updateRow()/normalizeBind() unvalidated —
// normalizeBind only special-cases a real `boolean`, so a string like "false"
// (truthy as a JS value, and not coerced by normalizeBind) would otherwise be
// bound as the literal string "false" and stored wrong. Reject anything that
// isn't a genuine boolean or its 0/1 numeric equivalent, same shape as
// positiveAmountError above.
function booleanFieldError(v: unknown, field: string): string | null {
  if (typeof v === 'boolean' || v === 0 || v === 1) return null
  return `${field} must be a boolean`
}

wallet.post('/budgets', async (c) => {
  const b = await body(c)
  const amtErr = positiveAmountError(b.limitAmount, 'limitAmount')
  if (amtErr) return c.json({ error: amtErr }, 400)

  if (!(await ownsAllRefs(c.env.DB, c.get('userId'), [['categories', b.categoryId]]))) {
    return c.json({ error: 'invalid category reference' }, 400)
  }

  const row = await c.env.DB.prepare(
    `INSERT INTO budgets (id, user_id, category_id, limit_amount, created_at, updated_at)
     VALUES (lower(hex(randomblob(16))), ?, ?, ?, datetime('now'), datetime('now'))
     RETURNING *`,
  )
    .bind(c.get('userId'), b.categoryId, normalizeBind(b.limitAmount))
    .first()
  return c.json(row, 201)
})

wallet.patch('/budgets/:id', async (c) => {
  const b = await body(c)
  if ('limitAmount' in b) {
    const amtErr = positiveAmountError(b.limitAmount, 'limitAmount')
    if (amtErr) return c.json({ error: amtErr }, 400)
  }
  if ('rolloverEnabled' in b) {
    const rollErr = booleanFieldError(b.rolloverEnabled, 'rolloverEnabled')
    if (rollErr) return c.json({ error: rollErr }, 400)
  }
  const row = await updateRow(c.env.DB, 'budgets', c.req.param('id'), c.get('userId'), {
    limitAmount: 'limit_amount',
    // FEAT-066: boolean → 0/1 is handled by updateRowStmt's normalizeBind(),
    // same as canWrite on account shares — never hand-convert here.
    rolloverEnabled: 'rollover_enabled',
  }, b)
  if (!row) return c.json({ error: 'budget not found' }, 404)
  return c.json(row)
})

wallet.delete('/budgets/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM budgets WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('userId'))
    .run()
  return c.body(null, 204)
})

// ── Recurring transactions ───────────────────────────

const RECURRING_COLS: Record<string, string> = {
  accountId: 'account_id',
  amount: 'amount',
  merchant: 'merchant',
  type: 'type',
  categoryId: 'category_id',
  frequency: 'frequency',
  nextDueDate: 'next_due_date',
  // FEAT-068: client sends a boolean; normalizeBind() in updateRowStmt
  // coerces it to 0/1. `previous_amount`/`amount_changed_at` are NOT here —
  // they are server-computed in the PATCH handler below, never client-writable.
  paused: 'paused',
}

wallet.get('/recurring-transactions', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM recurring_transactions WHERE user_id = ? ORDER BY next_due_date ASC',
  )
    .bind(c.get('userId'))
    .all()
  return c.json(results)
})

// Recurring rules only post income or expense (never transfers — a transfer
// needs a destination account these rules don't carry) and repeat monthly or
// weekly. Guard both so a malformed rule can't post corrupt transactions.
const RECURRING_TYPES = new Set(['income', 'expense'])
const RECURRING_FREQS = new Set(['monthly', 'weekly'])

// §1.3: a rule with a bad amount or due date would auto-post corrupt
// transactions on every boot via /recurring-transactions/process, so both are
// validated like transactions (C2) — not left to the client-side form guard.
function isoDateError(v: unknown, field: string): string | null {
  if (!isValidIsoDate(v)) {
    return `${field} must be an ISO date (YYYY-MM-DD)`
  }
  return null
}

// B-20: a next-due-date far in the past would catch-up-post a burst of
// back-dated transactions (capped at 120) on the next boot — almost always a
// fat-finger. Reject anything more than a year before today.
function farPastDueError(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const oneYearAgo = new Date()
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1)
  if (v < oneYearAgo.toISOString().slice(0, 10)) {
    return 'next due date is too far in the past (more than a year ago)'
  }
  return null
}

wallet.post('/recurring-transactions', async (c) => {
  const b = await body(c)
  if (
    !(await ownsAllRefs(c.env.DB, c.get('userId'), [
      ['accounts', b.accountId],
      ['categories', b.categoryId],
    ]))
  ) {
    return c.json({ error: 'invalid account or category reference' }, 400)
  }
  if (b.type != null && !RECURRING_TYPES.has(String(b.type))) {
    return c.json({ error: 'recurring type must be income or expense' }, 400)
  }
  if (!RECURRING_FREQS.has(String(b.frequency))) {
    return c.json({ error: 'recurring frequency must be monthly or weekly' }, 400)
  }
  const amtErr = positiveAmountError(b.amount, 'amount')
  if (amtErr) return c.json({ error: amtErr }, 400)
  const dateErr = isoDateError(b.nextDueDate, 'nextDueDate') ?? farPastDueError(b.nextDueDate)
  if (dateErr) return c.json({ error: dateErr }, 400)

  const row = await c.env.DB.prepare(
    `INSERT INTO recurring_transactions
       (id, user_id, account_id, amount, merchant, type, category_id, frequency, next_due_date,
        created_at, updated_at)
     VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
     RETURNING *`,
  )
    // userId, accountId, amount, merchant, type, categoryId, frequency, nextDueDate
    .bind(
      c.get('userId'),
      b.accountId,
      normalizeBind(b.amount),
      b.merchant ?? '',
      b.type ?? 'expense',
      b.categoryId ?? null,
      b.frequency,
      b.nextDueDate,
    )
    .first()
  return c.json(row, 201)
})

// Advance an ISO date (YYYY-MM-DD) by one recurrence period. Monthly clamps to
// the last valid day of the target month (e.g. 31 Jan → 28/29 Feb).
//
// Pure UTC arithmetic on the date components, so it is unaffected by the
// runtime's timezone — it ports unchanged.
function advanceDate(dateStr: string, frequency: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  if (frequency === 'weekly') {
    const dt = new Date(Date.UTC(y, m - 1, d))
    dt.setUTCDate(dt.getUTCDate() + 7)
    return dt.toISOString().slice(0, 10)
  }
  let ny = y
  let nm = m + 1
  if (nm > 12) {
    nm = 1
    ny += 1
  }
  const lastDayThis = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const lastDayNext = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  // B-10: keep an end-of-month rule anchored to month-end (31 Jan → 28/29 Feb →
  // 31 Mar → 30 Apr …) instead of drifting to the 28th forever after the first
  // short month. A mid-month day just clamps to the next month's length.
  const nd = d >= lastDayThis ? lastDayNext : Math.min(d, lastDayNext)
  return `${ny}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`
}

interface RecurringRecord {
  id: string
  account_id: string
  amount: number
  merchant: string
  type: string
  category_id: string | null
  frequency: string
  next_due_date: string
  paused: number
}

// Process every rule that is due on/before today, posting a real transaction for
// each missed occurrence (catch-up) and advancing next_due_date past today.
//
// This is the plan's "medium" atomicity site (§5.5, wallet.ts:1313). It is safe
// to convert to a single batch() precisely because the loop performs **no reads**
// — every posted transaction is computed from the rule row already in hand and
// from advanceDate(), which is pure. So the whole write set can be built up
// front and committed at once, exactly as db.transaction() did.
wallet.post('/recurring-transactions/process', async (c) => {
  const userId = c.get('userId')
  const today = todayStr()

  const { results: due } = await c.env.DB.prepare(
    // FEAT-068: a paused rule posts nothing — skip it in the sweep entirely.
    'SELECT * FROM recurring_transactions WHERE user_id = ? AND next_due_date <= ? AND paused = 0',
  )
    .bind(userId, today)
    .all<RecurringRecord>()

  const writes = []
  let posted = 0

  for (const rule of due) {
    let next = rule.next_due_date
    let guard = 0
    while (next <= today && guard < 120) {
      writes.push(
        insertTransactionStmt(
          c.env.DB,
          {
            accountId: rule.account_id,
            date: next,
            merchant: rule.merchant,
            description: '',
            amount: rule.amount,
            type: rule.type,
            categoryId: rule.category_id,
          },
          userId,
        ),
      )
      next = advanceDate(next, rule.frequency)
      posted++
      guard++
    }
    writes.push(
      c.env.DB
        .prepare(
          `UPDATE recurring_transactions SET next_due_date = ?, updated_at = datetime('now')
           WHERE id = ? AND user_id = ?`,
        )
        .bind(next, rule.id, userId),
    )
  }

  if (writes.length > 0) await c.env.DB.batch(writes)
  return c.json({ posted })
})

// Post a single rule immediately (dated today) and push its schedule forward one
// period. Used by the "Post now" action.
wallet.post('/recurring-transactions/:id/post', async (c) => {
  const userId = c.get('userId')
  const rule = await c.env.DB.prepare(
    'SELECT * FROM recurring_transactions WHERE id = ? AND user_id = ?',
  )
    .bind(c.req.param('id'), userId)
    .first<RecurringRecord>()
  if (!rule) return c.json({ error: 'recurring transaction not found' }, 404)
  // FEAT-068: paused rules refuse "Post now" — resume first.
  if (rule.paused) {
    return c.json({ error: 'This rule is paused — resume it before posting.' }, 409)
  }

  const today = todayStr()

  // BUG-029: a bill imported from the bank is the same payment. Refuse a second
  // copy within a week of today unless the caller confirms (`force`).
  const b = await body(c)
  if (b.force !== true) {
    const twin = await c.env.DB.prepare(
      `SELECT date, merchant FROM transactions
        WHERE user_id = ? AND account_id = ? AND type = ? AND ABS(amount - ?) < 0.005
          AND date BETWEEN ? AND ?
          AND (? = '' OR INSTR(LOWER(merchant), LOWER(?)) > 0
               OR (merchant <> '' AND INSTR(LOWER(?), LOWER(merchant)) > 0))
        LIMIT 1`,
    )
      // ±3 days: wide enough for a bank posting lag, narrow enough that last
      // week's posting of a weekly rule isn't mistaken for this one.
      .bind(userId, rule.account_id, rule.type, rule.amount, businessDatePlus(-3), businessDatePlus(3),
        rule.merchant, rule.merchant, rule.merchant)
      .first<{ date: string; merchant: string }>()
    if (twin) {
      return c.json({
        error: `${twin.merchant || 'A transaction'} for this amount is already in your ledger on ${twin.date}.`,
        duplicate: true,
      }, 409)
    }
  }

  // Only advance the schedule when the rule was actually due. Posting an early,
  // ad-hoc occurrence must not consume (skip) the upcoming scheduled one.
  const next =
    rule.next_due_date <= today ? advanceDate(rule.next_due_date, rule.frequency) : rule.next_due_date

  // Posting the transaction without advancing the schedule (or vice versa)
  // leaves a duplicate or a skipped occurrence, so the pair is batched.
  await c.env.DB.batch([
    insertTransactionStmt(
      c.env.DB,
      {
        accountId: rule.account_id,
        date: today,
        merchant: rule.merchant,
        description: '',
        amount: rule.amount,
        type: rule.type,
        categoryId: rule.category_id,
      },
      userId,
    ),
    c.env.DB
      .prepare(
        `UPDATE recurring_transactions SET next_due_date = ?, updated_at = datetime('now')
         WHERE id = ? AND user_id = ?`,
      )
      .bind(next, rule.id, userId),
  ])

  const row = await c.env.DB.prepare(
    'SELECT * FROM recurring_transactions WHERE id = ? AND user_id = ?',
  )
    .bind(rule.id, userId)
    .first()
  return c.json(row)
})

wallet.patch('/recurring-transactions/:id', async (c) => {
  const b = await body(c)
  if ('type' in b && !RECURRING_TYPES.has(String(b.type))) {
    return c.json({ error: 'recurring type must be income or expense' }, 400)
  }
  if ('frequency' in b && !RECURRING_FREQS.has(String(b.frequency))) {
    return c.json({ error: 'recurring frequency must be monthly or weekly' }, 400)
  }
  if ('amount' in b) {
    const amtErr = positiveAmountError(b.amount, 'amount')
    if (amtErr) return c.json({ error: amtErr }, 400)
  }
  if ('nextDueDate' in b) {
    const dateErr = isoDateError(b.nextDueDate, 'nextDueDate') ?? farPastDueError(b.nextDueDate)
    if (dateErr) return c.json({ error: dateErr }, 400)
  }
  // FEAT-068: paused is boolean-only — a truthy/falsy string or number would
  // silently coerce via normalizeBind() instead of failing loudly.
  if ('paused' in b && typeof b.paused !== 'boolean') {
    return c.json({ error: 'paused must be a boolean' }, 400)
  }

  const refs: Array<[string, unknown]> = []
  if ('accountId' in b) refs.push(['accounts', b.accountId])
  if ('categoryId' in b) refs.push(['categories', b.categoryId])
  if (!(await ownsAllRefs(c.env.DB, c.get('userId'), refs))) {
    return c.json({ error: 'invalid account or category reference' }, 400)
  }

  const userId = c.get('userId')
  const id = c.req.param('id')

  // FEAT-068 price-rise source (b): when `amount` actually changes, stamp the
  // old figure and today's date server-side so "{merchant} went up" can be
  // computed later without a transaction-to-rule link. Neither field is
  // client-writable: `patch` starts as a COPY of the body with
  // previousAmount/amountChangedAt (camelCase and snake_case) stripped, so a
  // client-supplied value for either key is discarded up front rather than
  // merely shadowed — `patch = b` by reference would let a client-supplied
  // key survive untouched whenever `amount` wasn't itself part of the
  // request. Whether the extended column map is used is driven by a local
  // `amountChanged` boolean, never by `'previousAmount' in patch`, since
  // that key is only ever present once we add it ourselves below.
  const cols = RECURRING_COLS
  const patch: Record<string, unknown> = { ...b }
  delete patch.previousAmount
  delete patch.amountChangedAt
  delete patch.previous_amount
  delete patch.amount_changed_at

  // BUG-029: resuming starts from the next date that hasn't passed. Without
  // this the sweep backfilled every occurrence missed while paused (seven
  // weekly charges on one resume). An explicit nextDueDate wins.
  if (b.paused === false && !('nextDueDate' in b)) {
    const current = await c.env.DB.prepare(
      'SELECT paused, next_due_date, frequency FROM recurring_transactions WHERE id = ? AND user_id = ?',
    )
      .bind(id, userId)
      .first<{ paused: number; next_due_date: string; frequency: string }>()
    if (current?.paused) {
      const today = todayStr()
      let next = current.next_due_date
      for (let guard = 0; next < today && guard < 600; guard++) next = advanceDate(next, current.frequency)
      if (next !== current.next_due_date) patch.nextDueDate = next
    }
  }

  let amountChanged = false
  if ('amount' in b) {
    const existing = await c.env.DB.prepare(
      'SELECT amount FROM recurring_transactions WHERE id = ? AND user_id = ?',
    )
      .bind(id, userId)
      .first<{ amount: number }>()
    if (!existing) return c.json({ error: 'recurring transaction not found' }, 404)
    if (Number(existing.amount) !== Number(b.amount)) {
      amountChanged = true
      patch.previousAmount = existing.amount
      patch.amountChangedAt = todayStr()
    }
  }

  const row = await updateRow(
    c.env.DB,
    'recurring_transactions',
    id,
    userId,
    amountChanged
      ? { ...cols, previousAmount: 'previous_amount', amountChangedAt: 'amount_changed_at' }
      : cols,
    patch,
  )
  if (!row) return c.json({ error: 'recurring transaction not found' }, 404)
  return c.json(row)
})

wallet.delete('/recurring-transactions/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM recurring_transactions WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('userId'))
    .run()
  return c.body(null, 204)
})

// ── Goals ────────────────────────────────────────────

const GOAL_COLS: Record<string, string> = {
  name: 'name',
  targetAmount: 'target_amount',
  accountId: 'account_id',
  targetDate: 'target_date',
  note: 'note',
}

wallet.get('/goals', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM goals WHERE user_id = ? ORDER BY created_at ASC',
  )
    .bind(c.get('userId'))
    .all()
  return c.json(results)
})

// FEAT-067: targetDate is a nullable ISO date (On track / Behind / Ahead
// status + "needs $X/mo"); note is a nullable, trimmed, <= 80 char card
// subtitle. Both optional on create, both clearable to null on edit.
function goalTargetDateError(b: Record<string, unknown>): string | null {
  if (!('targetDate' in b) || b.targetDate === null) return null
  return isoDateError(b.targetDate, 'targetDate')
}

/** Trims `note`, caps at 80 chars, and turns '' into null. Mutates nothing — returns the normalised value. */
function normalizeGoalNote(v: unknown): string | null {
  if (v === null || v === undefined) return null
  const trimmed = String(v).trim()
  return trimmed === '' ? null : trimmed.slice(0, 80)
}

function goalNoteError(b: Record<string, unknown>): string | null {
  if (!('note' in b) || b.note === null) return null
  if (typeof b.note !== 'string') return 'note must be a string or null'
  if (b.note.trim().length > 80) return 'note must be 80 characters or fewer'
  return null
}

// FEAT-067 — registered BEFORE /goals/:id so it is never swallowed by that
// param route. Returns, per goal-linked account visible to the user, the
// monthly net inflow (income − expense − transfer-out + transfer-in,
// is_non_cash = 0 excluded — the same arms GET /accounts/balances sums) for
// every month with activity. Drives the funding rate, paused state, "Added
// this month," and the Total saved trajectory chart on the client.
wallet.get('/goals/flows', async (c) => {
  const userId = c.get('userId')
  const visible = await visibleAccountIds(c.env.DB, userId)
  if (visible.length === 0) return c.json([])

  const { results: goalRows } = await c.env.DB.prepare(
    'SELECT DISTINCT account_id FROM goals WHERE user_id = ?',
  )
    .bind(userId)
    .all<{ account_id: string }>()

  const linked = goalRows
    .map((r) => r.account_id)
    .filter((id) => visible.includes(id))
  if (linked.length === 0) return c.json([])

  const placeholders = linked.map(() => '?').join(', ')
  // D1's low SQLITE_MAX_COMPOUND_SELECT rejects many UNION ALL terms — this
  // stays at two (out-legs, in-legs), wrapped in an outer GROUP BY so the two
  // arms merge into one row per (account, month) instead of leaving the
  // caller to sum duplicates.
  const { results } = await c.env.DB.prepare(
    `SELECT accountId, month, SUM(net) AS net FROM (
       SELECT account_id AS accountId, substr(date, 1, 7) AS month,
              SUM(CASE type
                    WHEN 'income' THEN amount
                    WHEN 'expense' THEN -amount
                    WHEN 'transfer' THEN -amount
                    ELSE 0 END) AS net
       FROM transactions
       WHERE is_non_cash = 0 AND account_id IN (${placeholders})
       GROUP BY account_id, substr(date, 1, 7)

       UNION ALL

       SELECT destination_account_id AS accountId, substr(date, 1, 7) AS month,
              SUM(amount) AS net
       FROM transactions
       WHERE is_non_cash = 0 AND type = 'transfer' AND destination_account_id IN (${placeholders})
       GROUP BY destination_account_id, substr(date, 1, 7)
     )
     GROUP BY accountId, month
     ORDER BY accountId, month`,
  )
    .bind(...linked, ...linked)
    .all()

  return c.json(results)
})

wallet.post('/goals', async (c) => {
  const b = await body(c)
  if (!b.name || typeof b.name !== 'string' || !b.name.trim()) {
    return c.json({ error: 'name is required' }, 400)
  }
  const amtErr = positiveAmountError(b.targetAmount, 'targetAmount')
  if (amtErr) return c.json({ error: amtErr }, 400)
  const dateErr = goalTargetDateError(b)
  if (dateErr) return c.json({ error: dateErr }, 400)
  const noteErr = goalNoteError(b)
  if (noteErr) return c.json({ error: noteErr }, 400)
  if (!(await ownsAllRefs(c.env.DB, c.get('userId'), [['accounts', b.accountId]]))) {
    return c.json({ error: 'invalid account reference' }, 400)
  }

  const row = await c.env.DB.prepare(
    `INSERT INTO goals (id, user_id, name, target_amount, account_id, target_date, note, created_at, updated_at)
     VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
     RETURNING *`,
  )
    .bind(
      c.get('userId'),
      b.name,
      normalizeBind(b.targetAmount),
      b.accountId,
      normalizeBind(b.targetDate ?? null),
      normalizeGoalNote(b.note),
    )
    .first()
  return c.json(row, 201)
})

wallet.patch('/goals/:id', async (c) => {
  const b = await body(c)
  if ('targetAmount' in b) {
    const amtErr = positiveAmountError(b.targetAmount, 'targetAmount')
    if (amtErr) return c.json({ error: amtErr }, 400)
  }
  const dateErr = goalTargetDateError(b)
  if (dateErr) return c.json({ error: dateErr }, 400)
  const noteErr = goalNoteError(b)
  if (noteErr) return c.json({ error: noteErr }, 400)
  if ('note' in b) b.note = normalizeGoalNote(b.note)
  if (
    'accountId' in b &&
    !(await ownsAllRefs(c.env.DB, c.get('userId'), [['accounts', b.accountId]]))
  ) {
    return c.json({ error: 'invalid account reference' }, 400)
  }

  const row = await updateRow(c.env.DB, 'goals', c.req.param('id'), c.get('userId'), GOAL_COLS, b)
  if (!row) return c.json({ error: 'goal not found' }, 404)
  return c.json(row)
})

wallet.delete('/goals/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM goals WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('userId'))
    .run()
  return c.body(null, 204)
})

// ── Merchant name resolution ladder ─────────────────────
//
// docs/archive/flow-plan.md ("AI-assisted merchant name resolution for CSV
// import"). Shared by POST /merchants/resolve (CSV import) and POST
// /merchants/canonicalize (bulk cleanup) so the ladder logic exists exactly
// once. Per guess (normalised via correctionKey): merchant_corrections table
// hit -> the caller's own transaction history hit (case-insensitive) -> AI on
// the raw narrative -> memoize the AI answer so every future occurrence of
// the same regex guess resolves for free.

type MerchantResolutionSource = 'correction' | 'history' | 'builtin' | 'ai'

interface MerchantLadderResult {
  // Keyed by correctionKey(guess) — one entry per distinct guess resolved.
  resolutions: Map<string, { name: string; source: MerchantResolutionSource }>
  // correctionKey(guess) values that reached AI (key configured or not) and
  // came back with no usable answer.
  failedKeys: string[]
  failureReason?: string
}

async function resolveMerchantLadder(
  env: Env,
  userId: string,
  items: Array<{ raw: string; guess: string }>,
  // `useAI` gates Stage 3 only — Stages 1-2 (corrections cache + own history)
  // are free/deterministic and always run. Mirrors A4's category-suggestion
  // split (docs/reference/ai-usage.md): the rules pass runs
  // automatically on import, AI is reached only via an explicit "Ask AI"
  // action. Defaults true so /merchants/canonicalize's direct call (an
  // already-explicit, user-navigated bulk-cleanup action) is unaffected.
  { useAI = true }: { useAI?: boolean } = {},
): Promise<MerchantLadderResult> {
  // Dedupe by normalised guess before any lookup or AI call — keep one
  // representative raw narrative per key.
  const repByKey = new Map<string, { raw: string; guess: string }>()
  // Distinct raw narratives that collapsed onto one key. When several do, one
  // representative's AI answer would be spread over all of them (and memoised
  // for good) — the bug that renamed every "TRANSFER FR A/C <anyone>" alike.
  const rawsByKey = new Map<string, Set<string>>()
  for (const item of items) {
    const key = correctionKey(item.guess)
    if (!repByKey.has(key)) repByKey.set(key, item)
    const raws = rawsByKey.get(key) ?? new Set<string>()
    raws.add(item.raw)
    rawsByKey.set(key, raws)
  }
  const keys = [...repByKey.keys()]
  const resolutions: MerchantLadderResult['resolutions'] = new Map()
  if (keys.length === 0) return { resolutions, failedKeys: [] }

  const db = env.DB

  // Stage 1 — corrections cache.
  const placeholders = keys.map(() => '?').join(',')
  const { results: correctionRows } = await db
    .prepare(
      `SELECT regex_guess, corrected_name FROM merchant_corrections
       WHERE user_id = ? AND regex_guess IN (${placeholders})`,
    )
    .bind(userId, ...keys)
    .all<{ regex_guess: string; corrected_name: string }>()
  for (const row of correctionRows) {
    resolutions.set(row.regex_guess, { name: row.corrected_name, source: 'correction' })
  }

  let remaining = keys.filter((key) => !resolutions.has(key))
  if (remaining.length === 0) return { resolutions, failedKeys: [] }

  // Stage 2 — the caller's own transaction history, case-insensitive. Own
  // rows only, never shared-in accounts.
  const { results: historyRows } = await db
    .prepare(`SELECT DISTINCT merchant FROM transactions WHERE user_id = ? AND merchant != ''`)
    .bind(userId)
    .all<{ merchant: string }>()
  const historyKeys = new Set(historyRows.map((row) => correctionKey(row.merchant)))
  for (const key of remaining) {
    if (historyKeys.has(key)) {
      resolutions.set(key, { name: repByKey.get(key)!.guess, source: 'history' })
    }
  }

  remaining = remaining.filter((key) => !resolutions.has(key))
  if (remaining.length === 0) return { resolutions, failedKeys: [] }

  // Stage 2.5 — the builtin category map (worker/lib/merchant-map.ts). If the
  // regex guess is recognised there, category suggestion will confidently tag
  // it "common merchant" regardless of what this ladder decides — which used
  // to leave the exact same guess simultaneously marked "couldn't be cleaned
  // up automatically" in the review table. A map hit is independent
  // confirmation the guess already IS a real name (the map is curated by
  // developers, not guessed at runtime), so no AI call is needed just to
  // agree with what the app already recognises.
  for (const key of remaining) {
    const guess = repByKey.get(key)!.guess
    const canonical = canonicalMerchant(guess)
    if (canonical && builtinCategory(canonical)) {
      resolutions.set(key, { name: guess, source: 'builtin' })
    }
  }

  remaining = remaining.filter((key) => !resolutions.has(key))
  if (remaining.length === 0) return { resolutions, failedKeys: [] }

  // The automatic on-import pass stops here (rules only, zero AI spend) —
  // not a failure, just "rules didn't resolve it"; no failureReason, so the
  // caller doesn't render this as an error the way an actual AI failure is.
  if (!useAI) return { resolutions, failedKeys: remaining }

  // Stage 3 — AI on the raw narrative. No key configured -> ladder stops
  // here; every remaining guess is reported as failed with a reason.
  const keyRow = await db
    .prepare(`SELECT value FROM settings WHERE user_id = ? AND key = 'anthropic_api_key'`)
    .bind(userId)
    .first<{ value: string }>()
  const apiKey = keyRow?.value?.trim()
  if (!apiKey) {
    return {
      resolutions,
      failedKeys: remaining,
      failureReason: 'no API key configured — add one in Settings to enable AI merchant cleanup',
    }
  }

  if (await overAiRateLimit(db, userId, MERCHANT_AI_RATE_LIMIT_KEY)) {
    return {
      resolutions,
      failedKeys: remaining,
      failureReason: `AI merchant cleanup limit reached (${AI_RATE_LIMIT_MAX} per hour) — try again later`,
    }
  }

  const aiItems = remaining.map((key) => repByKey.get(key)!)
  const chunks: Array<typeof aiItems> = []
  for (let i = 0; i < aiItems.length; i += AI_CHUNK_SIZE) chunks.push(aiItems.slice(i, i + AI_CHUNK_SIZE))

  const failedKeys: string[] = []
  let failureReason: string | undefined
  const toPersist: Array<{ key: string; name: string }> = []

  for (let i = 0; i < chunks.length; i += AI_CHUNK_CONCURRENCY) {
    const wave = chunks.slice(i, i + AI_CHUNK_CONCURRENCY)
    const settled = await Promise.allSettled(
      wave.map((chunk) => resolveMerchantsWithAI(env, userId, apiKey, chunk)),
    )
    settled.forEach((outcome, idx) => {
      const chunk = wave[idx]
      if (outcome.status === 'fulfilled') {
        const byGuessKey = new Map(outcome.value.map((r) => [correctionKey(r.guess), r.name]))
        for (const item of chunk) {
          const key = correctionKey(item.guess)
          const name = byGuessKey.get(key)
          if (name) {
            resolutions.set(key, { name, source: 'ai' })
            // Memoise only an answer that is safe to reuse: not one that
            // renamed a key shared by several different narratives.
            const shared = (rawsByKey.get(key)?.size ?? 0) > 1
            if (!shared || correctionKey(name) === key) toPersist.push({ key, name })
          } else {
            failedKeys.push(key)
          }
        }
      } else {
        failedKeys.push(...chunk.map((item) => correctionKey(item.guess)))
        console.error('AI merchant resolution chunk failed', outcome.reason)
        failureReason ??=
          outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)
      }
    })
  }

  // Memoize: every future occurrence of the same regex guess resolves for
  // free from Stage 1. INSERT OR IGNORE — a race with another request for the
  // same guess just keeps whichever answer landed first.
  if (toPersist.length > 0) {
    const batch = toPersist.map(({ key, name }) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO merchant_corrections (user_id, regex_guess, corrected_name) VALUES (?, ?, ?)`,
        )
        .bind(userId, key, name),
    )
    await db.batch(batch)
  }

  return { resolutions, failedKeys, failureReason }
}

wallet.post('/merchants/resolve', async (c) => {
  const userId = c.get('userId')
  const b = await body(c)
  const input: unknown[] = Array.isArray(b.items) ? b.items : []
  const items: Array<{ raw: string; guess: string }> = []
  for (const it of input) {
    if (
      typeof it === 'object' &&
      it !== null &&
      typeof (it as { raw?: unknown }).raw === 'string' &&
      typeof (it as { guess?: unknown }).guess === 'string'
    ) {
      items.push({ raw: (it as { raw: string }).raw, guess: (it as { guess: string }).guess })
    }
  }
  if (items.length === 0) return c.json({ resolutions: [], failedGuesses: [] })
  if (items.length > MAX_MERCHANTS) {
    return c.json({ error: `cannot request more than ${MAX_MERCHANTS} merchants at once` }, 400)
  }

  // Opt-in only: the automatic on-import call omits this (rules-only), and
  // the review page's explicit "Ask AI to resolve merchant names" button
  // sets it true. Defaulting false here (unlike the ladder function's own
  // default) means a caller must ask for AI, not merely forget to say no.
  const useAI = b.useAI === true
  const ladder = await resolveMerchantLadder(c.env, userId, items, { useAI })

  const resolutions: Array<{ guess: string; name: string; source: MerchantResolutionSource }> = []
  for (const item of items) {
    const hit = ladder.resolutions.get(correctionKey(item.guess))
    if (hit) resolutions.push({ guess: item.guess, name: hit.name, source: hit.source })
  }

  const failedKeySet = new Set(ladder.failedKeys)
  const failedGuesses = [
    ...new Set(items.filter((item) => failedKeySet.has(correctionKey(item.guess))).map((item) => item.guess)),
  ]

  return c.json({ resolutions, failedGuesses, failureReason: ladder.failureReason })
})

// ── Merchant canonicalisation (bulk cleanup) ────────────

wallet.post('/merchants/canonicalize', async (c) => {
  const userId = c.get('userId')
  const preview = c.req.query('preview') !== 'false'
  const confirm = c.req.query('confirm') === 'true'

  const { results: merchantRows } = await c.env.DB.prepare(
    `SELECT merchant, COUNT(*) as count FROM transactions
     WHERE user_id = ? AND merchant != '' GROUP BY merchant ORDER BY merchant`,
  )
    .bind(userId)
    .all<{ merchant: string; count: number }>()

  // The stored merchant is treated as the raw input; the regex canonical form
  // is the first-stage guess. The ladder then runs corrections -> history ->
  // AI on top of that guess exactly as CSV import does (docs/archive/flow-plan.md
  // Q3) — a messy merchant with no direct regex win can still resolve via a
  // prior correction, the user's own history, or AI.
  const ladderItems = merchantRows.map((row) => ({
    raw: row.merchant,
    guess: canonicalizeMerchantForDisplay(row.merchant) ?? row.merchant,
  }))
  const ladder =
    ladderItems.length > 0
      ? await resolveMerchantLadder(c.env, userId, ladderItems)
      : { resolutions: new Map<string, { name: string; source: MerchantResolutionSource }>(), failedKeys: [] }

  const changes = merchantRows
    .map((row) => {
      const guess = canonicalizeMerchantForDisplay(row.merchant) ?? row.merchant
      const hit = ladder.resolutions.get(correctionKey(guess))
      const canonical = hit?.name ?? canonicalizeMerchantForDisplay(row.merchant)
      const source: 'regex' | MerchantResolutionSource = hit?.source ?? 'regex'
      return { current: row.merchant, canonical, transactionCount: row.count, source }
    })
    .filter(
      (
        row,
      ): row is {
        current: string
        canonical: string
        transactionCount: number
        source: 'regex' | MerchantResolutionSource
      } => !!row.canonical && row.canonical !== row.current,
    )

  if (!preview && !confirm) {
    return c.json({ error: 'confirm=true is required to apply changes' }, 400)
  }

  if (preview || !confirm) {
    changes.sort((a, b) => b.transactionCount - a.transactionCount)
    return c.json({ merchants: changes, totalAffected: changes.length })
  }

  const batch = changes.map(({ current, canonical }) =>
    c.env.DB.prepare(
      'UPDATE transactions SET merchant = ?, updated_at = datetime(\'now\') WHERE user_id = ? AND merchant = ?',
    ).bind(canonical, userId, current),
  )
  const batchResults = batch.length > 0 ? await c.env.DB.batch<{ changes?: number }>(batch) : []

  let updated = 0
  let skipped = 0
  for (const result of batchResults) {
    const changesCount = result.meta.changes ?? 0
    if (changesCount > 0) {
      updated += changesCount
    } else {
      skipped += 1
    }
  }

  return c.json({ updated, skipped })
})
