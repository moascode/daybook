import { Hono } from 'hono'
import type { AppEnv } from '../types.ts'
import { createSession, readSession } from '../session.ts'
import { alertHighRisk, recordAuthEvent } from '../lib/auth-events.ts'
import { requireRecentAuth } from '../lib/step-up.ts'
import { passkeyLimited } from '../lib/passkey-ceremony.ts'
import { CODE_COUNT, generateCode, hashCode, malaysiaDay, normaliseCode } from '../lib/recovery-codes.ts'

// FEAT-082 — recovery codes (design 3.2, 4). Generating or regenerating needs
// step-up; redeeming one needs nothing but the code, and yields a ten-minute
// ENROLMENT-ONLY session (worker/lib/enrolment-scope.ts) after revoking every
// other session of that user (owner decision 2).
export const recoveryCodes = new Hono<AppEnv>()

/** Global redemption attempts per Malaysian day, across every IP. Hitting it alerts both users. */
const DAILY_CAP = 50

// One answer for every way a redemption can fail, so it is no oracle for which
// codes exist, are spent, or whose they are.
const FAILED = { error: 'That recovery code did not work. Check it and try again.' }

// Status only: the codes themselves are unrecoverable, as only hashes are stored.
recoveryCodes.get('/auth/recovery-codes', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const row = await c.env.DB.prepare(
    'SELECT COUNT(*) AS total, COUNT(used_at) AS used, MAX(created_at) AS generated_at FROM recovery_codes WHERE user_id = ?',
  )
    .bind(userId)
    .first<{ total: number; used: number; generated_at: number | null }>()
  const total = row?.total ?? 0
  return c.json({ total, remaining: total - (row?.used ?? 0), generated_at: row?.generated_at ?? null })
})

recoveryCodes.post('/auth/recovery-codes', requireRecentAuth, async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const body = await c.req.json<{ pushEndpoint?: unknown }>().catch(() => ({}) as { pushEndpoint?: unknown })

  const codes = Array.from({ length: CODE_COUNT }, generateCode)
  const now = Date.now()
  const hashes = await Promise.all(codes.map((code) => hashCode(normaliseCode(code)!)))
  // One atomic batch: the old set is gone exactly when the new one exists.
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(userId),
    ...hashes.map((h) =>
      c.env.DB.prepare('INSERT INTO recovery_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)').bind(userId, h, now),
    ),
  ])

  await recordAuthEvent(c, userId, 'recovery_codes_generated')
  await alertHighRisk(c, userId, body.pushEndpoint)
  // Shown once. Never cached by the browser or an intermediary.
  c.header('Cache-Control', 'no-store')
  return c.json({ codes }, 201)
})

recoveryCodes.post('/auth/recovery-codes/redeem', async (c) => {
  const limited = await passkeyLimited(c, 'recovery')
  if (limited) return limited

  // Global daily cap. Counts every attempt, so a spray from many IPs still stops.
  const attempts = await c.env.DB.prepare(
    `INSERT INTO recovery_attempts (day, count) VALUES (?, 1)
     ON CONFLICT (day) DO UPDATE SET count = count + 1 RETURNING count`,
  )
    .bind(malaysiaDay())
    .first<{ count: number }>()
  const count = attempts?.count ?? 1
  if (count > DAILY_CAP) {
    if (count === DAILY_CAP + 1) await alertCapHit(c)
    c.header('Retry-After', '3600')
    return c.json({ error: 'Recovery is paused for today after too many attempts. Try again tomorrow, or ask the owner.' }, 429)
  }

  const body = await c.req.json<{ code?: unknown }>().catch(() => ({}) as { code?: unknown })
  const normalised = normaliseCode(body.code)
  if (!normalised) return c.json(FAILED, 401)

  // Compare-and-swap: the code is spent by the statement that finds it unspent,
  // so two simultaneous redemptions cannot both succeed.
  const spent = await c.env.DB.prepare(
    'UPDATE recovery_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL RETURNING user_id',
  )
    .bind(Date.now(), await hashCode(normalised))
    .first<{ user_id: string }>()
  if (!spent) return c.json(FAILED, 401)

  const userId = spent.user_id
  // Owner decision 2: using a code ends every other session of that user.
  await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run()
  await createSession(c, userId, { method: 'recovery' })
  await recordAuthEvent(c, userId, 'recovery_code_used')
  await alertHighRisk(c, userId)

  const user = await c.env.DB.prepare('SELECT id, username FROM users WHERE id = ?')
    .bind(userId)
    .first<{ id: string; username: string }>()
  return c.json({ user, enrolmentOnly: true })
})

async function alertCapHit(c: import('hono').Context<AppEnv>): Promise<void> {
  try {
    const { results } = await c.env.DB.prepare('SELECT id FROM users').all<{ id: string }>()
    for (const u of results) {
      await recordAuthEvent(c, u.id, 'recovery_cap_hit')
      await alertHighRisk(c, u.id)
    }
  } catch (err) {
    console.error('recovery cap alert failed', err)
  }
}
