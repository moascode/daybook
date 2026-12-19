import { todayStr, businessDatePlus, businessMinuteStr } from '../lib.ts'
import { EFFECTIVE_AMOUNT_SQL } from './sharing.ts'

// What Daybook is willing to interrupt you about (v3 P4).
//
// Every figure here is computed server-side and read live — the push itself
// carries no payload, so the service worker asks for this at the moment it
// shows the notification. A number can therefore never be stale by the time
// you read it.
//
// EFFECTIVE_AMOUNT_SQL is used for every money figure, never `amount`. A split
// transaction's effective cost is not its gross, and a notification saying you
// spent RM100 on something you split in half would be exactly the class of bug
// CLAUDE.md §9.2 documents.

export type Slot = 'morning' | 'evening'

export interface Notification {
  kind: string
  title: string
  body: string
  /** Where tapping it should land. */
  url: string
  /**
   * True when this is something to DO. The bell counts only these.
   *
   * The evening spend summary is informational and always true of any day with
   * spending, so counting it would leave a permanent badge — and a badge that
   * is always lit stops meaning anything.
   */
  attention: boolean
}

const SILENCE_DAYS = 5
const BUDGET_THRESHOLD = 0.9

function money(n: number): string {
  return `RM${n.toFixed(2)}`
}

/**
 * Task nudges received today (a nudge is a `push_sent_log` row of kind
 * `nudge:<taskId>` keyed on the assignee). Only nudges whose task is still open
 * and still assigned to this user count — completing or reassigning the task
 * retires its nudge without any cleanup. Today-only is by design: a nudge is a
 * "now" ping, not a standing reminder (tasksDue covers that).
 */
async function nudges(db: D1Database, userId: string): Promise<Notification | null> {
  const { results } = await db
    .prepare(
      `SELECT t.content AS content, u.username AS owner_name
         FROM push_sent_log l
         JOIN tasks t ON l.kind = 'nudge:' || t.id
         JOIN users u ON u.id = t.user_id
        WHERE l.user_id = ?1 AND l.sent_on = ?2 AND l.kind LIKE 'nudge:%'
          AND t.is_completed = 0 AND t.assignee_id = ?1
        ORDER BY l.rowid DESC`,
    )
    .bind(userId, todayStr())
    .all<{ content: string; owner_name: string }>()
  const n = results.length
  if (n === 0) return null
  if (n === 1) {
    return {
      kind: 'nudge',
      title: `${results[0].owner_name} nudged you`,
      body: results[0].content || 'Untitled task',
      url: '/tasks/assigned',
      attention: true,
    }
  }
  const from = Array.from(new Set(results.map((r) => r.owner_name)))
  return {
    kind: 'nudge',
    title: `${n} nudges`,
    body: `${from.length === 1 ? from[0] : `${from.length} people`} nudged you about ${results[0].content || 'a task'} and ${n - 1} more.`,
    url: '/tasks/assigned',
    attention: true,
  }
}

/** Tasks due today or already overdue, not completed. */
async function tasksDue(db: D1Database, userId: string): Promise<Notification | null> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM tasks
        WHERE user_id = ? AND is_completed = 0
          AND due_date IS NOT NULL AND due_date != '' AND due_date <= ?`,
    )
    .bind(userId, todayStr())
    .first<{ n: number }>()
  const n = Number(row?.n ?? 0)
  if (n === 0) return null
  return {
    kind: 'tasks',
    title: n === 1 ? '1 task due' : `${n} tasks due`,
    body: n === 1 ? 'One thing is due today or overdue.' : `${n} things are due today or overdue.`,
    url: '/tasks',
    attention: true,
  }
}

/**
 * Reminders whose time has come (FEAT-055): `remind_at` is in the past but on
 * today's date, task still open. Yesterday's missed ones are not re-announced —
 * a reminder is a nudge for a moment, not a debt. Goes to the owner, or the
 * assignee when the task was handed to someone (same rule runReminders uses).
 */
async function dueReminders(db: D1Database, userId: string): Promise<Notification | null> {
  const { results } = await db
    .prepare(
      `SELECT content FROM tasks
        WHERE COALESCE(assignee_id, user_id) = ? AND is_completed = 0
          AND remind_at IS NOT NULL AND remind_at <= ? AND substr(remind_at, 1, 10) = ?
        ORDER BY remind_at ASC`,
    )
    .bind(userId, businessMinuteStr(), todayStr())
    .all<{ content: string }>()
  const n = results.length
  if (n === 0) return null
  const first = results[0].content || 'Untitled task'
  return {
    kind: 'reminders',
    title: n === 1 ? `Reminder: ${first}` : `${n} reminders`,
    body: n === 1 ? 'A reminder you set has come up.' : `${n} reminders you set have come up.`,
    url: '/tasks',
    attention: true,
  }
}

async function capturesWaiting(db: D1Database, userId: string): Promise<Notification | null> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM pending_captures WHERE user_id = ? AND status = 'pending'`)
    .bind(userId)
    .first<{ n: number }>()
  const n = Number(row?.n ?? 0)
  if (n === 0) return null
  return {
    kind: 'captures',
    title: n === 1 ? '1 payment to review' : `${n} payments to review`,
    body: 'Captured from your phone and waiting to be accepted.',
    url: '/wallet/inbox',
    attention: true,
  }
}

/**
 * The silence detector: an automation that quietly stopped firing.
 *
 * Only ever warns a user who has a live capture token — someone who never set
 * capture up is not "silent", they simply do not use it, and telling them
 * otherwise is noise.
 */
async function captureSilence(db: D1Database, userId: string): Promise<Notification | null> {
  const row = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM capture_tokens WHERE user_id = ?1 AND revoked_at IS NULL) AS tokens,
         (SELECT MAX(created_at) FROM pending_captures WHERE user_id = ?1) AS last_at`,
    )
    .bind(userId)
    .first<{ tokens: number; last_at: string | null }>()

  if (!row || Number(row.tokens) === 0) return null

  const cutoff = businessDatePlus(-SILENCE_DAYS)
  const lastDate = (row.last_at ?? '').slice(0, 10)
  if (lastDate && lastDate > cutoff) return null

  return {
    kind: 'silence',
    title: 'No payments captured recently',
    body: lastDate
      ? `Nothing since ${lastDate}. Your phone's automation may have stopped — worth checking Shortcuts.`
      : 'Your device is set up but has never sent a payment. Worth checking the automation in Shortcuts.',
    url: '/settings',
    attention: true,
  }
}

/** Split claims standing against you and still open. */
async function openClaims(db: D1Database, userId: string): Promise<Notification | null> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n
         FROM transaction_splits ts
         JOIN transactions t ON t.id = ts.transaction_id
        WHERE ts.user_id = ? AND t.user_id != ts.user_id
          AND ts.status = 'pending' AND ts.settled_at IS NULL`,
    )
    .bind(userId)
    .first<{ n: number }>()
  const n = Number(row?.n ?? 0)
  if (n === 0) return null
  return {
    kind: 'claims',
    title: n === 1 ? '1 split to review' : `${n} splits to review`,
    body: 'Someone has split a transaction with you.',
    url: '/wallet/shared',
    attention: true,
  }
}

/** Any budget at or past 90% of its limit this month. */
async function budgetThreshold(db: D1Database, userId: string): Promise<Notification | null> {
  const monthStart = `${todayStr().slice(0, 7)}-01`
  const { results } = await db
    .prepare(
      `SELECT c.name AS name, b.limit_amount AS lim,
              COALESCE((
                SELECT SUM(${EFFECTIVE_AMOUNT_SQL('t')})
                  FROM transactions t
                 WHERE t.user_id = ? AND t.category_id = b.category_id
                   AND t.type = 'expense' AND t.date >= ?
              ), 0) AS spent
         FROM budgets b
         JOIN categories c ON c.id = b.category_id
        WHERE b.user_id = ? AND b.limit_amount > 0`,
    )
    .bind(userId, userId, monthStart, userId)
    .all<{ name: string; lim: number; spent: number }>()

  const over = results
    .map((r) => ({ ...r, pct: Number(r.spent) / Number(r.lim) }))
    .filter((r) => r.pct >= BUDGET_THRESHOLD)
    .sort((a, b) => b.pct - a.pct)

  if (over.length === 0) return null
  const top = over[0]
  const pct = Math.round(top.pct * 100)
  return {
    kind: 'budget',
    title: `${top.name} is at ${pct}%`,
    body:
      over.length === 1
        ? `${money(Number(top.spent))} of ${money(Number(top.lim))} this month.`
        : `${money(Number(top.spent))} of ${money(Number(top.lim))} this month, and ${over.length - 1} other budget${over.length > 2 ? 's' : ''} near the limit.`,
    url: '/wallet/budgets',
    attention: true,
  }
}

/** Group invitations waiting for an answer. */
async function pendingInvites(db: D1Database, userId: string): Promise<Notification | null> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM group_invites WHERE invitee_id = ? AND status = 'pending'`)
    .bind(userId)
    .first<{ n: number }>()
  const n = Number(row?.n ?? 0)
  if (n === 0) return null
  return {
    kind: 'invites',
    title: n === 1 ? '1 group invitation' : `${n} group invitations`,
    body: 'Someone wants to share accounts with you.',
    url: '/settings/sharing',
    attention: true,
  }
}

/** Recurring bills falling due in the next week. */
async function billsDue(db: D1Database, userId: string): Promise<Notification | null> {
  const row = await db
    .prepare(
      // FEAT-068: a paused rule notifies nothing.
      `SELECT COUNT(*) AS n FROM recurring_transactions
        WHERE user_id = ? AND next_due_date >= ? AND next_due_date <= ? AND paused = 0`,
    )
    .bind(userId, todayStr(), businessDatePlus(7))
    .first<{ n: number }>()
  const n = Number(row?.n ?? 0)
  if (n === 0) return null
  return {
    kind: 'bills',
    title: n === 1 ? '1 bill due soon' : `${n} bills due soon`,
    body: 'Falling due in the next seven days.',
    url: '/wallet/recurring',
    attention: true,
  }
}

/** What you spent today. Evening only — it is a summary, not an alert. */
async function todaySpend(db: D1Database, userId: string): Promise<Notification | null> {
  const today = todayStr()
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(${EFFECTIVE_AMOUNT_SQL('t')}), 0) AS total, COUNT(*) AS n
         FROM transactions t
        WHERE t.user_id = ? AND t.type = 'expense' AND t.date = ?`,
    )
    .bind(userId, userId, today)
    .first<{ total: number; n: number }>()

  const total = Number(row?.total ?? 0)
  const n = Number(row?.n ?? 0)
  // Nothing spent is not news. Returning an item here would also mean the
  // notifications panel could never show its empty state, since this check
  // runs for every user on every open.
  if (n === 0) return null
  return {
    kind: 'spend',
    title: `${money(total)} spent today`,
    body: n === 1 ? 'Across 1 transaction.' : `Across ${n} transactions.`,
    url: '/wallet',
    attention: false,
  }
}

/**
 * FEAT-079: a high-risk auth event in the last 24h (capture token minted).
 * Read from auth_events, so the bell and the payload-less push agree. Device
 * label and country only, the same coarse fields the audit log keeps.
 */
async function securityAlert(db: D1Database, userId: string): Promise<Notification | null> {
  const row = await db
    .prepare(
      `SELECT device, country FROM auth_events
        WHERE user_id = ? AND type = 'capture_token_minted' AND created_at > ?
        ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .bind(userId, Date.now() - 86_400_000)
    .first<{ device: string | null; country: string | null }>()
  if (!row) return null
  const where = [row.device, row.country].filter(Boolean).join(', ')
  return {
    kind: 'security',
    title: 'New capture token created',
    body: `${where ? `On ${where}. ` : ''}Not you? Open Security and sign out everywhere.`,
    url: '/settings/security',
    attention: true,
  }
}

/**
 * Everything worth telling this user right now, most urgent first.
 *
 * `slot` selects the set: the morning digest is about what needs attention, the
 * evening one is a single summary of the day. Passing no slot returns
 * everything, which is what the service worker asks for when a push arrives.
 */
export async function notificationsFor(
  db: D1Database,
  userId: string,
  slot?: Slot,
): Promise<Notification[]> {
  const morning = [dueReminders, nudges, captureSilence, pendingInvites, openClaims, capturesWaiting, billsDue, budgetThreshold, tasksDue]
  const evening = [todaySpend]
  const checks = slot === 'morning' ? morning : slot === 'evening' ? evening : [securityAlert, ...morning, ...evening]

  const settled = await Promise.all(checks.map((fn) => fn(db, userId).catch(() => null)))
  return settled.filter((n): n is Notification => n !== null)
}
