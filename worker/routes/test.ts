import { Hono } from 'hono'
import type { AppEnv } from '../types.ts'
import { readSession } from '../session.ts'
import { runReminders } from '../scheduled.ts'
import { purgeAuthEvents } from '../lib/auth-events.ts'
import { isValidRemindAt } from '../lib.ts'
import { malaysiaDay } from '../lib/recovery-codes.ts'

// Test-only routes. Mounted only when DAYBOOK_TEST === '1' (set in
// wrangler.toml's [env.dev]). The e2e suite achieves per-test isolation by
// signing up a fresh user per page; this full wipe is available for a clean
// baseline between runs if needed.
export const test = new Hono<AppEnv>()

// Delete order is children → parents.
//
// The Node version wrapped this in `PRAGMA foreign_keys = OFF`. D1 does not
// expose that pragma, so the order has to be genuinely FK-safe rather than
// relying on enforcement being switched off. Deleting `users` last would
// cascade most of this anyway, but naming every table keeps the wipe explicit
// and independent of which cascades happen to be declared.
const WIPE_ORDER = [
  'settlement_split_lines',
  'settlement_chain_parties',
  'settlements',
  'settlement_chains',
  'transaction_splits',
  'absorbed_import_hashes',
  'account_shares',
  'group_invites',
  'group_members',
  'groups',
  'task_templates',
  'goals',
  'recurring_transactions',
  'budgets',
  'transactions',
  'categories',
  'accounts',
  'tasks',
  'settings',
  'sessions',
  'auth_events',
  'passkeys',
  'recovery_codes',
  'recovery_attempts',
  'users',
]

test.post('/test/reset', async (c) => {
  await c.env.DB.batch(WIPE_ORDER.map((t) => c.env.DB.prepare(`DELETE FROM ${t}`)))
  return c.json({ status: 'reset' })
})

// FEAT-076: the caller's session rows, and a way to age them. Expiry is wall-clock
// and Date.now() cannot be moved from a browser, so the spec ages the stored
// timestamps instead (same approach as backdate-settlement below).
test.get('/test/sessions', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const { results } = await c.env.DB.prepare(
    'SELECT sid, last_seen_at, idle_expires_at, absolute_expires_at FROM sessions WHERE user_id = ?',
  )
    .bind(userId)
    .all()
  return c.json(results)
})

test.post('/test/age-session', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const b = await c.req.json<{ field?: string }>().catch(() => ({}) as { field?: string })
  const col = { last_seen: 'last_seen_at', idle: 'idle_expires_at', absolute: 'absolute_expires_at', step_up: 'step_up_at' }[b.field ?? '']
  if (!col) return c.json({ error: 'field must be last_seen, idle, absolute or step_up' }, 400)
  // last_seen goes 2h back (past the hourly touch); expiries go 1s into the past.
  const ts = Date.now() - (col === 'last_seen_at' ? 2 * 3600_000 : col === 'step_up_at' ? 6 * 60_000 : 1000)
  await c.env.DB.prepare(`UPDATE sessions SET ${col} = ? WHERE user_id = ?`).bind(ts, userId).run()
  return c.json({ status: 'aged' })
})

// FEAT-077: insert an event back-dated by N days, and run the purge the cron runs.
test.post('/test/auth-event', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const b = await c.req.json<{ days?: number }>().catch(() => ({}) as { days?: number })
  const days = Number(b.days)
  if (!Number.isFinite(days)) return c.json({ error: 'days is required' }, 400)
  await c.env.DB.prepare(
    "INSERT INTO auth_events (user_id, type, device, country, created_at) VALUES (?, 'login', 'aged', NULL, ?)",
  )
    .bind(userId, Date.now() - days * 86_400_000)
    .run()
  return c.json({ status: 'inserted' })
})

// FEAT-084: expire one of the caller's capture tokens (1s ago) without sleeping.
test.post('/test/expire-capture-token', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const b = await c.req.json<{ id?: string }>().catch(() => ({}) as { id?: string })
  const r = await c.env.DB.prepare(
    "UPDATE capture_tokens SET expires_at = datetime('now', '-1 seconds') WHERE id = ? AND user_id = ?",
  )
    .bind(b.id ?? '', userId)
    .run()
  return c.json({ status: r.meta.changes ? 'expired' : 'not found' }, r.meta.changes ? 200 : 404)
})

// FEAT-079: the endpoints the last high-risk alert would have pushed to.
test.get('/test/push-log', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const row = await c.env.DB.prepare("SELECT value FROM settings WHERE user_id = ? AND key = '_test_push_log'")
    .bind(userId)
    .first<{ value: string }>()
  return c.json({ endpoints: row ? (JSON.parse(row.value) as string[]) : null })
})

test.post('/test/purge-auth-events', async (c) => {
  await purgeAuthEvents(c.env)
  return c.json({ status: 'purged' })
})

// Age a settlement by N days so the undo window can be tested at both edges.
//
// The window is the only rule in the app whose input is wall-clock elapsed time,
// and `settled_at` is written server-side by datetime('now') — there is no
// request that can produce an old settlement. Without this the seven-day rule
// could only ever be exercised on its "still fresh" side, which is the side that
// cannot fail.
test.post('/test/backdate-settlement', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)

  const b: { id?: string; days?: number } =
    await c.req.json<{ id?: string; days?: number }>().catch(() => ({}))
  const days = Number(b.days)
  if (!b.id || !Number.isInteger(days) || days < 0) {
    return c.json({ error: 'id and a non-negative integer days are required' }, 400)
  }

  const res = await c.env.DB.prepare(
    `UPDATE settlements SET settled_at = datetime('now', ?)
      WHERE id = ? AND (from_user = ? OR to_user = ?)`,
  )
    .bind(`-${days} days`, b.id, userId, userId)
    .run()
  if (!res.meta.changes) return c.json({ error: 'settlement not found' }, 404)

  return c.json({ status: 'backdated', days })
})

// Age a recurring rule's created_at by N days, mirroring backdate-settlement
// above. FEAT-068's costliest-subscription nudge only considers a rule whose
// created_at is more than 6 months ago, and created_at is written server-side
// by datetime('now') on insert — there is no request that can produce an
// old rule, so the "older than 6 months" branch needs this to be testable.
test.post('/test/backdate-recurring', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)

  const b: { id?: string; days?: number } =
    await c.req.json<{ id?: string; days?: number }>().catch(() => ({}))
  const days = Number(b.days)
  if (!b.id || !Number.isInteger(days) || days < 0) {
    return c.json({ error: 'id and a non-negative integer days are required' }, 400)
  }

  const res = await c.env.DB.prepare(
    `UPDATE recurring_transactions SET created_at = datetime('now', ?)
      WHERE id = ? AND user_id = ?`,
  )
    .bind(`-${days} days`, b.id, userId)
    .run()
  if (!res.meta.changes) return c.json({ error: 'recurring transaction not found' }, 404)

  return c.json({ status: 'backdated', days })
})

// Inject a legacy transaction with tag='' for the requesting user's first
// account. Simulates rows created before multi-tag support, where the SQLite
// column default ('') was used — json_each() throws on those, which is what
// migrations 0002/0003 exist to repair and what the tag filter must survive.
test.post('/test/inject-legacy-tag-row', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)

  const account = await c.env.DB.prepare('SELECT id FROM accounts WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first<{ id: string }>()
  if (!account) return c.json({ error: 'no accounts found for user' }, 400)

  await c.env.DB.prepare(
    `INSERT INTO transactions (id, user_id, account_id, date, merchant, amount, type, tag)
     VALUES (lower(hex(randomblob(16))), ?, ?, date('now'), 'Legacy Row', 9.99, 'expense', '')`,
  )
    .bind(userId, account.id)
    .run()

  return c.json({ status: 'injected' })
})

// Simulates an independent settlement landing on a split "underneath" an
// in-flight settlement/chain, between its creation-time probe and its final
// confirm — fault injection for the CAS discipline (CLAUDE.md §3). The guard
// every confirming write uses is `status IN ('pending', 'approved') AND
// settled_amount = <the value read>`: a plain re-read of settled_amount alone
// cannot be defeated by a sequential (not truly concurrent) test, because the
// confirming request's own hoisted read would simply see whatever is there by
// then and guard against that. What the CAS structurally defends against is
// the split's status having moved to 'settled' (or `settled_at` having been
// set) by something else — exactly what finishing a real settlement does —
// so this hook does that: it fully settles the split as an unrelated party
// would, which is what makes the confirming request's guarded UPDATE match
// zero rows and forces it to compensate and return 409 with nothing moved.
// No other test route reaches into transaction_splits like this, so it is
// kept narrowly scoped to exactly this one simulated effect and gated the
// same way as every other /test/* route (DAYBOOK_TEST only, see worker/index.ts).
test.post('/test/force-settle-split', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)

  const b: { splitId?: string } = await c.req.json<{ splitId?: string }>().catch(() => ({}))
  if (!b.splitId) return c.json({ error: 'splitId is required' }, 400)

  const res = await c.env.DB.prepare(
    `UPDATE transaction_splits
        SET settled_amount = share_amount, status = 'settled', settled_at = datetime('now')
      WHERE id = ?`,
  )
    .bind(b.splitId)
    .run()
  if (!res.meta.changes) return c.json({ error: 'split not found' }, 404)

  return c.json({ status: 'forced' })
})

// Stashes a canned Claude response body for the requesting user, consumed by
// worker/lib/anthropic.ts in place of the real network call — see its
// comment for why e2e cannot intercept a Worker-to-Anthropic fetch the way
// Playwright intercepts browser requests. `text` is whatever the real
// response's text content would have been (typically the raw
// {"suggestions":[...]} JSON string, but deliberately unvalidated here so a
// spec can also stash malformed JSON to exercise the defensive parse).
test.post('/test/mock-ai-response', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)

  const b: { text?: unknown; feature?: unknown } = await c.req.json().catch(() => ({}))
  if (typeof b.text !== 'string') return c.json({ error: 'text is required' }, 400)
  // 'merchants' targets resolveMerchantsWithAI's own mock slot (worker/lib/anthropic.ts
  // TEST_MOCK_KEY_MERCHANTS), 'composer' targets parseComposerWithAI's
  // (TEST_MOCK_KEY_COMPOSER), and 'photo_import' targets parsePhotoImportWithAI's
  // (TEST_MOCK_KEY_PHOTO_IMPORT), so a spec exercising multiple AI features in
  // one run doesn't have one mock clobber another. Anything else keeps the original key.
  const settingsKey =
    b.feature === 'merchants'
      ? '_test_ai_mock_response_merchants'
      : b.feature === 'composer'
        ? '_test_ai_mock_response_composer'
        : b.feature === 'photo_import'
          ? '_test_ai_mock_response_photo_import'
          : '_test_ai_mock_response'

  await c.env.DB.prepare(
    `INSERT INTO settings (user_id, key, value) VALUES (?, ?, ?)
     ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value`,
  )
    .bind(userId, settingsKey, b.text)
    .run()

  return c.json({ status: 'mocked' })
})

// Runs the reminder cron's sweep on demand so e2e never waits for a real
// schedule. `now` ('YYYY-MM-DDTHH:MM', business time) overrides the clock.
// Sweeps EVERY user's due reminders, exactly as the cron does.
test.post('/test/run-reminders', async (c) => {
  const b = await c.req.json<{ now?: unknown }>().catch(() => ({}) as { now?: unknown })
  if (b.now !== undefined && !isValidRemindAt(b.now)) {
    return c.json({ error: 'now must be YYYY-MM-DDTHH:MM' }, 400)
  }
  return c.json(await runReminders(c.env, typeof b.now === 'string' ? b.now : undefined))
})

// FEAT-080: set the stored sign count of the caller's passkeys, to exercise
// clone detection (counter went backwards) and the synced case (stored 0).
test.post('/test/passkey-counter', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const b = await c.req.json<{ counter?: number }>().catch(() => ({}) as { counter?: number })
  if (!Number.isInteger(b.counter)) return c.json({ error: 'counter is required' }, 400)
  await c.env.DB.prepare('UPDATE passkeys SET counter = ? WHERE user_id = ?').bind(b.counter, userId).run()
  return c.json({ status: 'set' })
})

// FEAT-080: make the caller passwordless (empty hash never verifies), to
// exercise the "never remove the last way in" guard.
test.post('/test/clear-password', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  await c.env.DB.prepare("UPDATE users SET password_hash = '' WHERE id = ?").bind(userId).run()
  return c.json({ status: 'set' })
})

// FEAT-082: set today's global redemption-attempt count, to reach the daily cap
// without sending hundreds of requests.
test.post('/test/recovery-attempts', async (c) => {
  const b = await c.req.json<{ count?: number }>().catch(() => ({}) as { count?: number })
  if (!Number.isInteger(b.count)) return c.json({ error: 'count is required' }, 400)
  await c.env.DB.prepare(
    'INSERT INTO recovery_attempts (day, count) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET count = excluded.count',
  )
    .bind(malaysiaDay(), b.count)
    .run()
  return c.json({ status: 'set' })
})

// FEAT-082: an enrolment-only session can reach no /test route (that is the
// point), so inspect and age it by username. Returns its lifetime, and with
// `expire` pushes its expiry into the past. `pushLog` is the last alert's target list.
test.post('/test/recovery-session', async (c) => {
  const b = await c.req.json<{ username?: string; expire?: boolean }>().catch(() => ({}) as { username?: string; expire?: boolean })
  const row = await c.env.DB.prepare(
    `SELECT s.sid, s.created_at, s.absolute_expires_at, u.id AS user_id FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE u.username = ? AND s.auth_method = 'recovery'`,
  )
    .bind(b.username ?? '')
    .first<{ sid: string; created_at: number; absolute_expires_at: number; user_id: string }>()
  if (!row) return c.json({ error: 'no recovery session' }, 404)
  if (b.expire) await c.env.DB.prepare('UPDATE sessions SET absolute_expires_at = ? WHERE sid = ?').bind(Date.now() - 1000, row.sid).run()
  const log = await c.env.DB.prepare("SELECT value FROM settings WHERE user_id = ? AND key = '_test_push_log'")
    .bind(row.user_id)
    .first<{ value: string }>()
  return c.json({ ttlMs: row.absolute_expires_at - row.created_at, pushLog: log ? (JSON.parse(log.value) as string[]) : null })
})
