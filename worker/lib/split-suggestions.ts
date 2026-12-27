import { canonicalMerchant } from './merchant.ts'

/** Past expenses sharing one merchant string and one split outcome. */
export interface SplitHistoryRow {
  merchant: string
  /** The single person it was split with; null = not split, or split with several people. */
  partner_id: string | null
  /** The partner's share, whole percent; null whenever partner_id is. */
  percent: number | null
  /** 1 when it was split at all, including with several people. */
  is_split: number
  n: number
}

/** The parts of a transaction_rules row that decide whether it already covers a merchant. */
export interface ExistingRule {
  id: string
  enabled: number
  match_account_id: string | null
  match_category_id: string | null
  match_merchant: string
  match_description: string
  match_tags: string
  split_user_id: string | null
}

export interface SplitSuggestion {
  matchMerchant: string
  splitUserId: string
  splitPercent: number
  /** Past expenses split exactly this way… */
  matchCount: number
  /** …out of all the past expenses the rule would have matched. */
  totalCount: number
  /** Set when an existing rule already claims this merchant: add the split to it. */
  ruleId: string | null
}

const MIN_MATCHES = 3
const MAX_SUGGESTIONS = 5

// Same comparison as the client's matchRule (src/lib/rules.ts).
const contains = (haystack: string, needle: string) => haystack.toLowerCase().includes(needle.toLowerCase())

/** Expenses in `rows`, how many were split, and the most common single-partner split. */
function tally(rows: SplitHistoryRow[]) {
  let totalCount = 0
  let splitCount = 0
  const outcomes = new Map<string, { id: string; splitUserId: string; splitPercent: number; matchCount: number }>()
  for (const row of rows) {
    totalCount += row.n
    if (!row.is_split) continue
    splitCount += row.n
    if (!row.partner_id || !row.percent) continue
    const id = `${row.partner_id}|${row.percent}`
    const o = outcomes.get(id) ?? { id, splitUserId: row.partner_id, splitPercent: row.percent, matchCount: 0 }
    o.matchCount += row.n
    outcomes.set(id, o)
  }
  const best = [...outcomes.values()].sort((a, b) => b.matchCount - a.matchCount).at(0)
  return { totalCount, splitCount, best }
}

/**
 * Split rules worth offering, read from how the caller split past expenses.
 *
 * Counts are taken over every expense the finished rule would match, not just
 * the merchant it was derived from, so a needle that is too broad ("GRAB" also
 * matching GrabFood) has to win its majority across all of them.
 */
export function suggestSplitRules(
  history: SplitHistoryRow[],
  rules: ExistingRule[],
  partnerIds: Set<string>,
): SplitSuggestion[] {
  // Most frequently split spelling per canonical merchant.
  const spellings = new Map<string, Map<string, number>>()
  for (const row of history) {
    const key = row.is_split ? canonicalMerchant(row.merchant) : null
    if (!key) continue
    const counts = spellings.get(key) ?? new Map<string, number>()
    counts.set(row.merchant, (counts.get(row.merchant) ?? 0) + row.n)
    spellings.set(key, counts)
  }

  const out = new Map<string, SplitSuggestion>()
  for (const [key, counts] of spellings) {
    const [topSpelling] = [...counts].sort((a, b) => b[1] - a[1])[0]
    // The canonical key drops punctuation, so it is not always a substring of
    // the real text ("MCDONALDS" vs "McDonald's") and would then never match.
    // Cut from the real text either way, to keep the user's own capitalisation.
    const at = topSpelling.toUpperCase().indexOf(key)
    let needle = [...counts.keys()].every((m) => contains(m, key))
      ? topSpelling.slice(at, at + key.length)
      : topSpelling.trim()
    // matchMerchant's own limit in ruleFieldsError.
    if (needle.length > 100) continue

    const covering = rules.filter((r) => r.match_merchant && contains(needle, r.match_merchant))
    // A disabled split rule counts too: the user switched it off on purpose.
    if (covering.some((r) => r.split_user_id)) continue
    // Only the first matching rule ever applies, so a new rule behind an
    // existing merchant rule would never fire. Extend that rule instead.
    // shortcut: rules matching on account/category/tags can still win first; handle if it shows up in use.
    const extend = covering.find(
      (r) => r.enabled && !r.match_account_id && !r.match_category_id && !r.match_description && r.match_tags === '[]',
    )
    if (extend) needle = extend.match_merchant

    const own = tally(history.filter((r) => canonicalMerchant(r.merchant) === key))
    const all = tally(history.filter((r) => contains(r.merchant, needle)))
    const { best } = all
    if (!best || best.id !== own.best?.id) continue
    if (best.matchCount < MIN_MATCHES || best.matchCount * 2 <= all.splitCount) continue
    if (!partnerIds.has(best.splitUserId)) continue

    out.set(needle.toLowerCase(), {
      matchMerchant: needle,
      splitUserId: best.splitUserId,
      splitPercent: best.splitPercent,
      matchCount: best.matchCount,
      totalCount: all.totalCount,
      ruleId: extend?.id ?? null,
    })
  }
  const found = [...out.values()]
  return found
    // "GRAB" already matches GrabFood, so offering both would add a rule that never fires.
    .filter((s) => !found.some((o) => o !== s && contains(s.matchMerchant, o.matchMerchant)))
    .sort((a, b) => b.matchCount - a.matchCount)
    .slice(0, MAX_SUGGESTIONS)
}
