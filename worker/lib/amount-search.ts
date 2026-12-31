import { EFFECTIVE_AMOUNT_SQL } from './sharing.ts'

const AMOUNT_RE = /^[-+−]?\s*(?:rm|myr)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{0,2})?$/i

/** The amount a search box query names ("12.5", "RM 1,250.00", "-RM18"), or null when it isn't one. */
export function parseAmountQuery(q: string): number | null {
  const text = q.trim()
  if (!AMOUNT_RE.test(text)) return null
  const n = Number(text.replace(/[^\d.]/g, ''))
  // 0 would match every row the caller does not own: their effective amount is 0.
  return n > 0 ? n : null
}

/**
 * A transaction of exactly `amount`, to the cent: its full amount, what it
 * cost the caller after settlements (the "your share" figure on the row), or
 * the caller's agreed split share. Returned with its binds, in order.
 */
export function amountMatch(alias: string, userId: string, amount: number): { sql: string; binds: unknown[] } {
  return {
    sql: `(ABS(ABS(${alias}.amount) - ?) < 0.005
       OR ABS(ABS(${EFFECTIVE_AMOUNT_SQL(alias)}) - ?) < 0.005
       OR EXISTS (SELECT 1 FROM transaction_splits own
                   WHERE own.transaction_id = ${alias}.id AND own.user_id = ? AND own.status != 'rejected'
                     AND ABS(own.share_amount - ?) < 0.005))`,
    binds: [amount, userId, amount, userId, amount],
  }
}
