import { Hono } from 'hono'
import type { AppEnv } from '../types.ts'
import { businessDatePlus, normalizeBind, updateRow, userOwns } from '../lib.ts'
import { canWriteAccount, coGroupUserIds } from '../lib/sharing.ts'
import { suggestSplitRules, type SplitHistoryRow } from '../lib/split-suggestions.ts'

// Transaction rules — a caller's own ordered list of auto-categorise/
// auto-tag/auto-split rules (migration 0033_account_last4_rules.sql /
// 0032_ on the server). Evaluation against incoming/review-table rows is
// client-side (src/lib/rules.ts's matchRule) — this module is the CRUD
// surface. Mounted behind requireAuth like every other wallet-adjacent route
// module (worker/index.ts).
export const rules = new Hono<AppEnv>()

interface RuleRow {
  id: string
  user_id: string
  name: string
  position: number
  enabled: number
  match_account_id: string | null
  match_category_id: string | null
  match_merchant: string
  match_description: string
  match_tags: string
  exclude_category_ids: string
  exclude_tags: string
  set_category_id: string | null
  add_tags: string
  split_user_id: string | null
  split_percent: number | null
  created_at: string
  updated_at: string
}

const RULE_COLS: Record<string, string> = {
  name: 'name',
  enabled: 'enabled',
  matchAccountId: 'match_account_id',
  matchCategoryId: 'match_category_id',
  matchMerchant: 'match_merchant',
  matchDescription: 'match_description',
  matchTags: 'match_tags',
  excludeCategoryIds: 'exclude_category_ids',
  excludeTags: 'exclude_tags',
  setCategoryId: 'set_category_id',
  addTags: 'add_tags',
  splitUserId: 'split_user_id',
  splitPercent: 'split_percent',
}

/** Body reader shared by every write route here (mirrors wallet.ts's `body`). */
const body = async (c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> =>
  ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>

/** Normalise addTags: 1-10 strings, each 1-40 chars after trim. null = invalid
 *  shape (caller distinguishes "absent" from "invalid" itself via `has`). */
function cleanRuleTags(values: unknown): string[] | null {
  if (!Array.isArray(values) || values.length === 0 || values.length > 10) return null
  const out: string[] = []
  for (const v of values) {
    if (typeof v !== 'string') return null
    const t = v.trim()
    if (t.length === 0 || t.length > 40) return null
    out.push(t)
  }
  return out
}

/** excludeCategoryIds: 1-50 distinct ids. null = invalid shape. */
function cleanCategoryIds(values: unknown): string[] | null {
  if (!Array.isArray(values) || values.length === 0 || values.length > 50) return null
  const ids = values.filter((v): v is string => typeof v === 'string' && v !== '')
  return ids.length === values.length ? [...new Set(ids)] : null
}

/** Parses a stored JSON-array column (`match_tags`, `add_tags`, …) back into a string array. */
function parseRuleTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : []
  } catch {
    return []
  }
}

/**
 * Field-level validation only — shape and type of whatever is PRESENT in `b`.
 * `partial` (PATCH) skips a field entirely when absent; POST (`partial =
 * false`) still only checks fields that are given, since every field is
 * optional at the column level (the condition/action requirement is checked
 * separately, against the merged result — see `conditionsActionsError`).
 */
function ruleFieldsError(b: Record<string, unknown>, partial: boolean): string | null {
  const has = (k: string) => k in b && b[k] !== undefined

  if (!partial || has('name')) {
    const name = typeof b.name === 'string' ? b.name.trim() : ''
    if (!name || name.length > 80) return 'name must be 1-80 characters'
  }
  if (has('matchMerchant') && b.matchMerchant !== null) {
    if (typeof b.matchMerchant !== 'string' || b.matchMerchant.trim().length > 100) {
      return 'matchMerchant must be at most 100 characters'
    }
  }
  if (has('matchDescription') && b.matchDescription !== null) {
    if (typeof b.matchDescription !== 'string' || b.matchDescription.trim().length > 100) {
      return 'matchDescription must be at most 100 characters'
    }
  }
  if (has('matchTags') && b.matchTags !== null) {
    if (cleanRuleTags(b.matchTags) === null) {
      return 'matchTags must be an array of 1-10 strings, each 1-40 characters'
    }
  }
  if (has('excludeTags') && b.excludeTags !== null) {
    if (cleanRuleTags(b.excludeTags) === null) {
      return 'excludeTags must be an array of 1-10 strings, each 1-40 characters'
    }
  }
  if (has('excludeCategoryIds') && b.excludeCategoryIds !== null) {
    if (cleanCategoryIds(b.excludeCategoryIds) === null) {
      return 'excludeCategoryIds must be an array of 1-50 category ids'
    }
  }
  if (has('addTags') && b.addTags !== null) {
    if (cleanRuleTags(b.addTags) === null) {
      return 'addTags must be an array of 1-10 strings, each 1-40 characters'
    }
  }
  if (has('splitPercent') && b.splitPercent !== null) {
    const n = typeof b.splitPercent === 'number' || typeof b.splitPercent === 'string' ? Number(b.splitPercent) : NaN
    // 100 = the partner owes the whole amount (split mode 'none').
    if (!Number.isFinite(n) || n <= 0 || n > 100) {
      return 'splitPercent must be greater than 0 and at most 100'
    }
  }
  return null
}

/** Shape the condition/action/split-pair checks run against — always the
 *  MERGED result (existing row + this write), never just the fields being
 *  changed, so a PATCH that clears a rule's only condition is still caught. */
interface MergedRule {
  matchAccountId: string | null
  matchCategoryId: string | null
  matchMerchant: string
  matchDescription: string
  matchTags: string[]
  excludeCategoryIds: string[]
  excludeTags: string[]
  setCategoryId: string | null
  addTags: string[]
  splitUserId: string | null
  splitPercent: number | null
}

function conditionsActionsError(m: MergedRule): string | null {
  const hasCondition =
    !!m.matchAccountId ||
    !!m.matchCategoryId ||
    m.matchMerchant.trim().length > 0 ||
    m.matchDescription.trim().length > 0 ||
    m.matchTags.length > 0
  if (!hasCondition) {
    return m.excludeCategoryIds.length > 0 || m.excludeTags.length > 0
      ? 'a rule needs something to match before it can leave things out: add an account, category, merchant, description, or tags'
      : 'a rule needs at least one condition: account, category, merchant, description, or tags'
  }
  // Contradictions that would save fine and then never fire.
  if (m.matchCategoryId && m.excludeCategoryIds.includes(m.matchCategoryId)) {
    return 'this rule both matches and excludes the same category, so it would never apply'
  }
  const excludedTags = new Set(m.excludeTags.map((t) => t.toLowerCase()))
  const bothTag = m.matchTags.find((t) => excludedTags.has(t.toLowerCase()))
  if (bothTag) return `this rule both matches and excludes the tag "${bothTag}"`
  // Applying the rule would make it stop matching, and the import review then unticks it.
  if (m.setCategoryId && m.excludeCategoryIds.includes(m.setCategoryId)) {
    return 'this rule sets a category it also excludes'
  }
  const hasSplit = m.splitUserId != null && m.splitPercent != null
  const hasAction = !!m.setCategoryId || m.addTags.length > 0 || hasSplit
  if (!hasAction) {
    return 'a rule needs at least one action: set a category, add a tag, or split'
  }
  if ((m.splitUserId != null) !== (m.splitPercent != null)) {
    return 'splitUserId and splitPercent must be set together'
  }
  return null
}

/** Cross-row reference checks: account the caller can write to, categories
 *  the caller can see (categories have no sharing — "visible" = owned), and a
 *  split recipient who is a co-group member other than the caller. Reruns
 *  only for fields actually present in `b` (PATCH leaves an untouched,
 *  already-validated existing value alone). */
async function ruleReferencesError(
  db: D1Database,
  userId: string,
  b: Record<string, unknown>,
): Promise<string | null> {
  const has = (k: string) => k in b && b[k] !== undefined

  if (has('matchAccountId') && b.matchAccountId != null) {
    if (!(await canWriteAccount(db, userId, String(b.matchAccountId)))) {
      return 'matchAccountId must be an account you can write to'
    }
  }
  if (has('matchCategoryId') && b.matchCategoryId != null) {
    if (!(await userOwns(db, 'categories', b.matchCategoryId, userId))) {
      return 'matchCategoryId must be a category you can see'
    }
  }
  if (has('excludeCategoryIds') && b.excludeCategoryIds != null) {
    const { results } = await db.prepare('SELECT id FROM categories WHERE user_id = ?').bind(userId).all<{ id: string }>()
    const own = new Set(results.map((r) => r.id))
    if (cleanCategoryIds(b.excludeCategoryIds)?.some((id) => !own.has(id))) {
      return 'excludeCategoryIds must be categories you can see'
    }
  }
  if (has('setCategoryId') && b.setCategoryId != null) {
    if (!(await userOwns(db, 'categories', b.setCategoryId, userId))) {
      return 'setCategoryId must be a category you can see'
    }
  }
  if (has('splitUserId') && b.splitUserId != null) {
    const allowed = new Set(await coGroupUserIds(db, userId))
    if (String(b.splitUserId) === userId || !allowed.has(String(b.splitUserId))) {
      return 'splitUserId must be a co-group member other than yourself'
    }
  }
  return null
}

rules.get('/rules', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM transaction_rules WHERE user_id = ? ORDER BY position ASC, created_at ASC',
  )
    .bind(c.get('userId'))
    .all<RuleRow>()
  return c.json(results)
})

const SPLIT_LOOKBACK_DAYS = 730
// Written by SplitRulesCard through PUT /settings/:key, one row per dismissed id.
const DISMISSED_PREFIX = 'split_suggestion_dismissed:'

// Split rules the caller could add, read from how they split past expenses
// (worker/lib/split-suggestions.ts). Read-only: accepting one is an ordinary
// POST or PATCH /rules. Rejected claims count as not split.
rules.get('/rules/split-suggestions', async (c) => {
  const userId = c.get('userId')
  const db = c.env.DB
  const [history, existing, partners, categories, dismissed] = await Promise.all([
    db
      .prepare(
        `SELECT t.merchant,
                t.category_id,
                CASE WHEN s.people = 1 THEN s.user_id END AS partner_id,
                CASE WHEN s.people = 1 THEN CAST(ROUND(s.share * 100.0 / ABS(t.amount)) AS INTEGER) END AS percent,
                s.people IS NOT NULL AS is_split,
                COUNT(*) AS n
           FROM transactions t
           LEFT JOIN (
             SELECT ts.transaction_id, COUNT(*) AS people, MIN(ts.user_id) AS user_id, SUM(ts.share_amount) AS share
               FROM transaction_splits ts
               JOIN transactions o ON o.id = ts.transaction_id
              WHERE o.user_id = ? AND ts.user_id != o.user_id AND ts.status != 'rejected'
              GROUP BY ts.transaction_id
           ) s ON s.transaction_id = t.id
          WHERE t.user_id = ? AND t.type = 'expense' AND t.merchant != '' AND t.amount != 0 AND t.date >= ?
          GROUP BY 1, 2, 3, 4, 5`,
      )
      .bind(userId, userId, businessDatePlus(-SPLIT_LOOKBACK_DAYS))
      .all<SplitHistoryRow>(),
    db
      .prepare('SELECT * FROM transaction_rules WHERE user_id = ? ORDER BY position ASC, created_at ASC')
      .bind(userId)
      .all<RuleRow>(),
    coGroupUserIds(db, userId),
    db.prepare('SELECT id, name FROM categories WHERE user_id = ?').bind(userId).all<{ id: string; name: string }>(),
    db
      .prepare("SELECT key FROM settings WHERE user_id = ? AND key LIKE ? AND value != ''")
      .bind(userId, `${DISMISSED_PREFIX}%`)
      .all<{ key: string }>(),
  ])
  return c.json(
    suggestSplitRules({
      history: history.results,
      rules: existing.results,
      partnerIds: new Set(partners.filter((id) => id !== userId)),
      categoryNames: new Map(categories.results.map((cat) => [cat.id, cat.name])),
      dismissedIds: new Set(dismissed.results.map((row) => row.key.slice(DISMISSED_PREFIX.length))),
    }),
  )
})

rules.post('/rules', async (c) => {
  const userId = c.get('userId')
  const b = await body(c)

  const fieldErr = ruleFieldsError(b, false)
  if (fieldErr) return c.json({ error: fieldErr }, 400)
  const refErr = await ruleReferencesError(c.env.DB, userId, b)
  if (refErr) return c.json({ error: refErr }, 400)

  const addTags = b.addTags != null ? (cleanRuleTags(b.addTags) ?? []) : []
  const merged: MergedRule = {
    matchAccountId: b.matchAccountId != null ? String(b.matchAccountId) : null,
    matchCategoryId: b.matchCategoryId != null ? String(b.matchCategoryId) : null,
    matchMerchant: typeof b.matchMerchant === 'string' ? b.matchMerchant.trim() : '',
    matchDescription: typeof b.matchDescription === 'string' ? b.matchDescription.trim() : '',
    matchTags: b.matchTags != null ? (cleanRuleTags(b.matchTags) ?? []) : [],
    excludeCategoryIds: b.excludeCategoryIds != null ? (cleanCategoryIds(b.excludeCategoryIds) ?? []) : [],
    excludeTags: b.excludeTags != null ? (cleanRuleTags(b.excludeTags) ?? []) : [],
    setCategoryId: b.setCategoryId != null ? String(b.setCategoryId) : null,
    addTags,
    splitUserId: b.splitUserId != null ? String(b.splitUserId) : null,
    splitPercent: b.splitPercent != null ? Number(b.splitPercent) : null,
  }
  const mergeErr = conditionsActionsError(merged)
  if (mergeErr) return c.json({ error: mergeErr }, 400)

  // New rules go last, unless `beforeRuleId` names one of the caller's rules to
  // go ahead of: only the first matching rule applies.
  const before = b.beforeRuleId != null ? String(b.beforeRuleId) : null
  const slot = before
    ? await c.env.DB.prepare('SELECT position AS next FROM transaction_rules WHERE id = ? AND user_id = ?')
        .bind(before, userId)
        .first<{ next: number }>()
    : await c.env.DB.prepare(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM transaction_rules WHERE user_id = ?',
      )
        .bind(userId)
        .first<{ next: number }>()
  if (before && !slot) return c.json({ error: 'beforeRuleId must be one of your rules' }, 400)
  const position = slot?.next ?? 0

  const makeRoom = c.env.DB.prepare(
    'UPDATE transaction_rules SET position = position + 1 WHERE user_id = ? AND position >= ?',
  ).bind(userId, position)
  const insert = c.env.DB.prepare(
    `INSERT INTO transaction_rules
       (id, user_id, name, position, enabled, match_account_id, match_category_id, match_merchant,
        match_description, match_tags, exclude_category_ids, exclude_tags,
        set_category_id, add_tags, split_user_id, split_percent,
        created_at, updated_at)
     VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
     RETURNING *`,
  )
    // userId, name, position, enabled, matchAccountId, matchCategoryId, matchMerchant,
    // matchDescription, matchTags, excludeCategoryIds, excludeTags, setCategoryId, addTags, splitUserId, splitPercent
    .bind(
      userId,
      (b.name as string).trim(),
      position,
      normalizeBind(b.enabled ?? true),
      merged.matchAccountId,
      merged.matchCategoryId,
      merged.matchMerchant,
      merged.matchDescription,
      JSON.stringify(merged.matchTags),
      JSON.stringify(merged.excludeCategoryIds),
      JSON.stringify(merged.excludeTags),
      merged.setCategoryId,
      JSON.stringify(merged.addTags),
      merged.splitUserId,
      merged.splitPercent,
    )
  const [, inserted] = await c.env.DB.batch<RuleRow>([makeRoom, insert])

  return c.json(inserted.results[0], 201)
})

rules.patch('/rules/:id', async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')
  const b = await body(c)

  const existing = await c.env.DB.prepare('SELECT * FROM transaction_rules WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first<RuleRow>()
  if (!existing) return c.json({ error: 'rule not found' }, 404)

  const fieldErr = ruleFieldsError(b, true)
  if (fieldErr) return c.json({ error: fieldErr }, 400)
  const refErr = await ruleReferencesError(c.env.DB, userId, b)
  if (refErr) return c.json({ error: refErr }, 400)

  const has = (k: string) => k in b && b[k] !== undefined
  const merged: MergedRule = {
    matchAccountId: has('matchAccountId')
      ? b.matchAccountId != null ? String(b.matchAccountId) : null
      : existing.match_account_id,
    matchCategoryId: has('matchCategoryId')
      ? b.matchCategoryId != null ? String(b.matchCategoryId) : null
      : existing.match_category_id,
    matchMerchant: has('matchMerchant')
      ? typeof b.matchMerchant === 'string' ? b.matchMerchant.trim() : ''
      : existing.match_merchant,
    matchDescription: has('matchDescription')
      ? typeof b.matchDescription === 'string' ? b.matchDescription.trim() : ''
      : existing.match_description,
    matchTags: has('matchTags')
      ? b.matchTags != null ? cleanRuleTags(b.matchTags) ?? [] : []
      : parseRuleTags(existing.match_tags),
    excludeCategoryIds: has('excludeCategoryIds')
      ? b.excludeCategoryIds != null ? cleanCategoryIds(b.excludeCategoryIds) ?? [] : []
      : parseRuleTags(existing.exclude_category_ids),
    excludeTags: has('excludeTags')
      ? b.excludeTags != null ? cleanRuleTags(b.excludeTags) ?? [] : []
      : parseRuleTags(existing.exclude_tags),
    setCategoryId: has('setCategoryId')
      ? b.setCategoryId != null ? String(b.setCategoryId) : null
      : existing.set_category_id,
    addTags: has('addTags') ? (b.addTags != null ? cleanRuleTags(b.addTags) ?? [] : []) : parseRuleTags(existing.add_tags),
    splitUserId: has('splitUserId')
      ? b.splitUserId != null ? String(b.splitUserId) : null
      : existing.split_user_id,
    splitPercent: has('splitPercent')
      ? b.splitPercent != null ? Number(b.splitPercent) : null
      : existing.split_percent,
  }
  const mergeErr = conditionsActionsError(merged)
  if (mergeErr) return c.json({ error: mergeErr }, 400)

  // `enabled` has no dedicated shape check above — normalizeBind only coerces
  // an actual boolean to 0/1, so any other truthy value (a string, a number)
  // would otherwise bind as-is into the INTEGER column.
  if (has('enabled') && typeof b.enabled !== 'boolean') {
    return c.json({ error: 'enabled must be a boolean' }, 400)
  }

  // updateRow() binds whatever is in `b` directly, one column per key in
  // RULE_COLS — it never sees `merged`. Without writing the validated/merged
  // values back here, a caller sending `matchMerchant: null` to mean "clear
  // the condition" (rather than '') bound NULL straight into match_merchant's
  // NOT NULL column and 500'd on every such edit. Every field that needed
  // trimming/merging goes back into `b` now, not just addTags.
  if (has('name')) b.name = (b.name as string).trim()
  if (has('matchAccountId')) b.matchAccountId = merged.matchAccountId
  if (has('matchCategoryId')) b.matchCategoryId = merged.matchCategoryId
  if (has('matchMerchant')) b.matchMerchant = merged.matchMerchant
  if (has('matchDescription')) b.matchDescription = merged.matchDescription
  if (has('matchTags')) b.matchTags = JSON.stringify(merged.matchTags)
  if (has('excludeCategoryIds')) b.excludeCategoryIds = JSON.stringify(merged.excludeCategoryIds)
  if (has('excludeTags')) b.excludeTags = JSON.stringify(merged.excludeTags)
  if (has('setCategoryId')) b.setCategoryId = merged.setCategoryId
  if (has('addTags')) b.addTags = JSON.stringify(merged.addTags)
  if (has('splitUserId')) b.splitUserId = merged.splitUserId
  if (has('splitPercent')) b.splitPercent = merged.splitPercent
  if (has('enabled')) b.enabled = normalizeBind(b.enabled)

  const row = await updateRow<RuleRow>(c.env.DB, 'transaction_rules', id, userId, RULE_COLS, b)
  if (!row) return c.json({ error: 'rule not found' }, 404)
  return c.json(row)
})

rules.delete('/rules/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM transaction_rules WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('userId'))
    .run()
  return c.body(null, 204)
})
