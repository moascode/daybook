// Async port of server/lib/sharing.ts. Used by the groups, settlements and
// (in the next increment) wallet routes.
//
// Every function here is one or two round trips on D1 where it was a free
// in-process call under better-sqlite3. That is fine for a single guard per
// request, but see the note on canWriteAccount — it is the one that must never
// be called in a loop.

/**
 * All account IDs the user can see: their own accounts plus any accounts shared
 * into a group they belong to.
 */
export async function visibleAccountIds(db: D1Database, userId: string): Promise<string[]> {
  const own = await db.prepare('SELECT id FROM accounts WHERE user_id = ?').bind(userId).all<{
    id: string
  }>()

  const shared = await db
    .prepare(
      `SELECT DISTINCT a.id
       FROM account_shares acs
       JOIN groups g ON g.id = acs.group_id
       JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
       JOIN accounts a ON a.id = acs.account_id`,
    )
    .bind(userId)
    .all<{ id: string }>()

  const seen = new Set<string>()
  const ids: string[] = []
  for (const r of [...own.results, ...shared.results]) {
    if (!seen.has(r.id)) {
      seen.add(r.id)
      ids.push(r.id)
    }
  }
  return ids
}

/**
 * True if the user can write transactions to this account — they own it, or they
 * are in a group holding `can_write = 1` on it.
 *
 * ⚠️ Up to two round trips per call. The CSV import route calls this **per row**
 * (server/routes/wallet.ts:583-595), which is free under better-sqlite3 and
 * 1,000+ sequential awaited queries for a 500-row import under D1 — the N+1
 * documented in docs/archive/option-2-spike-findings.md S2. Use writableAccountIds()
 * once and check a Set instead whenever the caller has a list.
 */
export async function canWriteAccount(
  db: D1Database,
  userId: string,
  accountId: string,
): Promise<boolean> {
  const owned = await db
    .prepare('SELECT 1 AS ok FROM accounts WHERE id = ? AND user_id = ?')
    .bind(accountId, userId)
    .first()
  if (owned) return true

  const shared = await db
    .prepare(
      `SELECT 1 AS ok
       FROM account_shares acs
       JOIN group_members gm ON gm.group_id = acs.group_id
       WHERE acs.account_id = ? AND gm.user_id = ? AND acs.can_write = 1`,
    )
    .bind(accountId, userId)
    .first()
  return !!shared
}

/**
 * Batched form of canWriteAccount: every account id the user may write to.
 *
 * This is the fix for the S2 N+1. One query instead of 2×N, and the result is a
 * Set the caller checks in memory. Introduced here so the wallet port has it
 * ready rather than discovering the problem at 500-row import time.
 */
export async function writableAccountIds(db: D1Database, userId: string): Promise<Set<string>> {
  // userId is bound twice rather than reusing `?1`. D1 documents ordered
  // parameters, but the numbered form is not exercised anywhere else in this
  // codebase and a silent mismatch here would hand back the wrong account set —
  // which is an authorisation answer. Two plain binds have no such ambiguity.
  const { results } = await db
    .prepare(
      `SELECT id FROM accounts WHERE user_id = ?
       UNION
       SELECT acs.account_id AS id
       FROM account_shares acs
       JOIN group_members gm ON gm.group_id = acs.group_id
       WHERE gm.user_id = ? AND acs.can_write = 1`,
    )
    .bind(userId, userId)
    .all<{ id: string }>()
  return new Set(results.map((r) => r.id))
}

/**
 * SQL fragment projecting the amount a transaction actually costs the viewer
 * (docs/archive/split-settlement-plan.md §3). Takes ONE bind — the viewer's user id —
 * whose placeholder appears wherever this fragment is interpolated, so callers
 * must bind it in that position.
 *
 *   owner:     amount − everything other people have actually settled on it
 *   non-owner: 0
 *
 * The owner's figure drops only as money comes back, which is the owner's rule:
 * the full amount sits on the payer until it is settled (decision §9.1), not
 * from the moment of the split.
 *
 * Non-owners get 0 rather than their share_amount on purpose. Their expense is
 * the settlement entry they book when they pay, not a slice of someone else's
 * row — counting both would put the same money in the household total twice.
 *
 * ⚠️ This is deliberately NOT effectiveAmount() below. That helper returns the
 * FULL amount for a transaction the caller neither owns nor has a split on,
 * which was harmless while `all` excluded such rows and became a real
 * mis-attribution the moment W1 widened it. Do not swap one for the other.
 */
export const EFFECTIVE_AMOUNT_SQL = (alias: string) => `
  CASE WHEN ${alias}.user_id = ?
       THEN ${alias}.amount - COALESCE((
              SELECT SUM(ts.settled_amount) FROM transaction_splits ts
              WHERE ts.transaction_id = ${alias}.id AND ts.user_id != ${alias}.user_id
            ), 0)
       ELSE 0 END`

/**
 * BUG-024: a refund is income filed under an expense category. Spending sums
 * take it in, negated, so it lowers that category's spend instead of raising
 * income. `${alias}` is the transactions alias; use SPEND_SIGN_SQL as a
 * multiplier on the summed amount.
 */
export const SPEND_ROWS_SQL = (alias: string) =>
  `(${alias}.type = 'expense' OR (${alias}.type = 'income' AND EXISTS (
     SELECT 1 FROM categories rc WHERE rc.id = ${alias}.category_id AND rc.type = 'expense')))`
export const SPEND_SIGN_SQL = (alias: string) => `CASE WHEN ${alias}.type = 'income' THEN -1 ELSE 1 END`

/**
 * For a given transaction, the amount attributable to this user.
 * No split rows → the full transaction amount. Split rows exist → this user's
 * share_amount, or 0 if they are not a participant.
 *
 * ⚠️ Used only by the group-balance path, which depends on this exact shape.
 * For "what did this transaction cost me", use EFFECTIVE_AMOUNT_SQL above —
 * see the warning there.
 */
export async function effectiveAmount(
  db: D1Database,
  userId: string,
  transactionId: string,
): Promise<number> {
  const splitRow = await db
    .prepare('SELECT share_amount FROM transaction_splits WHERE transaction_id = ? AND user_id = ?')
    .bind(transactionId, userId)
    .first<{ share_amount: number }>()
  // NOTE: `.first()` returns null where better-sqlite3's `.get()` returned
  // undefined. The server compared `!== undefined`, which would be true for
  // null and silently return null as the amount — so this must test for null.
  if (splitRow !== null) return splitRow.share_amount

  const anyShare = await db
    .prepare('SELECT 1 AS ok FROM transaction_splits WHERE transaction_id = ? LIMIT 1')
    .bind(transactionId)
    .first()
  if (anyShare) return 0 // splits exist but this user has no share

  const txn = await db
    .prepare('SELECT amount FROM transactions WHERE id = ?')
    .bind(transactionId)
    .first<{ amount: number }>()
  return txn?.amount ?? 0
}

/**
 * All task_list IDs the user can see: their own lists plus any list shared
 * into a group they belong to. Mirrors visibleAccountIds (D-15).
 */
export async function visibleListIds(db: D1Database, userId: string): Promise<string[]> {
  const own = await db.prepare('SELECT id FROM task_lists WHERE user_id = ?').bind(userId).all<{
    id: string
  }>()

  const shared = await db
    .prepare(
      `SELECT DISTINCT tl.id
       FROM task_list_shares tls
       JOIN group_members gm ON gm.group_id = tls.group_id AND gm.user_id = ?
       JOIN task_lists tl ON tl.id = tls.list_id`,
    )
    .bind(userId)
    .all<{ id: string }>()

  const seen = new Set<string>()
  const ids: string[] = []
  for (const r of [...own.results, ...shared.results]) {
    if (!seen.has(r.id)) {
      seen.add(r.id)
      ids.push(r.id)
    }
  }
  return ids
}

/**
 * Every task_list ID the user may write tasks into: their own lists, plus any
 * list shared into a group they belong to with can_write=1. Mirrors
 * writableAccountIds (D-15) — one query, checked as a Set, rather than a
 * per-row round trip.
 */
export async function writableListIds(db: D1Database, userId: string): Promise<Set<string>> {
  const { results } = await db
    .prepare(
      `SELECT id FROM task_lists WHERE user_id = ?
       UNION
       SELECT tls.list_id AS id
       FROM task_list_shares tls
       JOIN group_members gm ON gm.group_id = tls.group_id
       WHERE gm.user_id = ? AND tls.can_write = 1`,
    )
    .bind(userId, userId)
    .all<{ id: string }>()
  return new Set(results.map((r) => r.id))
}

/** True if `userId` is an owner-role member of `groupId`. */
export async function isGroupOwner(
  db: D1Database,
  userId: string,
  groupId: string,
): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS ok FROM group_members WHERE group_id = ? AND user_id = ? AND role = 'owner'")
    .bind(groupId, userId)
    .first()
  return !!row
}

/** True if `userId` is any member of `groupId`. */
export async function isGroupMember(
  db: D1Database,
  userId: string,
  groupId: string,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS ok FROM group_members WHERE group_id = ? AND user_id = ?')
    .bind(groupId, userId)
    .first()
  return !!row
}

/** All user IDs in the same groups as `userId`, including `userId`. */
export async function coGroupUserIds(db: D1Database, userId: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT gm2.user_id
       FROM group_members gm1
       JOIN group_members gm2 ON gm2.group_id = gm1.group_id
       WHERE gm1.user_id = ?`,
    )
    .bind(userId)
    .all<{ user_id: string }>()
  return results.map((r) => r.user_id)
}
