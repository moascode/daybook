import { Hono } from 'hono'
import type { Context } from 'hono'
import type { AppEnv } from '../types.ts'
import { clearSessionCookie, currentSessionKey, readSession, sessionSecret } from '../session.ts'
import { requireRecentAuth } from '../lib/step-up.ts'
import { recordAuthEvent } from '../lib/auth-events.ts'

// FEAT-078 — the caller's own sessions. Every query is scoped by the session's
// user id, and a row is named by an opaque handle (HMAC of the stored hash under
// SESSION_SECRET, truncated), so neither the cookie id nor its hash ever leaves
// the server, and a handle means nothing to anyone but the server.
export const authSessions = new Hono<AppEnv>()

interface Row {
  sid: string
  device: string | null
  country: string | null
  created_at: number | null
  last_seen_at: number | null
}

async function handleOf(secret: string, key: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(key))
  return [...new Uint8Array(mac)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Live sessions of one user, newest activity first, each with its handle. */
async function liveSessions(c: Context<AppEnv>, userId: string) {
  const now = Date.now()
  const { results } = await c.env.DB.prepare(
    `SELECT sid, device, country, created_at, last_seen_at FROM sessions
     WHERE user_id = ? AND idle_expires_at >= ? AND absolute_expires_at >= ?
     ORDER BY last_seen_at DESC`,
  )
    .bind(userId, now, now)
    .all<Row>()
  const secret = sessionSecret(c)
  return Promise.all(results.map(async (r) => ({ ...r, handle: await handleOf(secret, r.sid) })))
}

authSessions.get('/auth/sessions', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const mine = await currentSessionKey(c)
  const rows = await liveSessions(c, userId)
  return c.json(
    rows.map((r) => ({
      handle: r.handle,
      device: r.device,
      country: r.country,
      created_at: r.created_at,
      last_seen_at: r.last_seen_at,
      current: r.sid === mine,
    })),
  )
})

authSessions.post('/auth/sessions/revoke-all', requireRecentAuth, async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run()
  await recordAuthEvent(c, userId, 'signed_out_everywhere')
  clearSessionCookie(c)
  return c.json({ ok: true })
})

authSessions.delete('/auth/sessions/:handle', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const target = (await liveSessions(c, userId)).find((r) => r.handle === c.req.param('handle'))
  // Same answer for "not yours" and "does not exist": no oracle.
  if (!target) return c.json({ error: 'session not found' }, 404)
  await c.env.DB.prepare('DELETE FROM sessions WHERE sid = ? AND user_id = ?').bind(target.sid, userId).run()
  await recordAuthEvent(c, userId, 'session_revoked')
  const wasCurrent = target.sid === (await currentSessionKey(c))
  if (wasCurrent) clearSessionCookie(c)
  return c.json({ ok: true, current: wasCurrent })
})
