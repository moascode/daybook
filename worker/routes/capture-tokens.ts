import { Hono } from 'hono'
import type { AppEnv } from '../types.ts'
import { recordAuthEvent, alertHighRisk } from '../lib/auth-events.ts'
import { requireRecentAuth } from '../lib/step-up.ts'
import { mintToken, hashToken, SCOPE_CAPTURE_WRITE } from '../lib/capture-token.ts'

// Management of capture tokens, by the *logged-in owner* — mounted on
// protectedApi, so these are cookie-authenticated like every other app route.
// The tokens themselves authenticate a different surface entirely
// (worker/routes/capture.ts); the two never overlap. Spec §4.3.
export const captureTokens = new Hono<AppEnv>()

const MAX_LABEL = 60
// Optional lifetime in whole days; absent/null = never expires (the old behaviour).
const MAX_EXPIRY_DAYS = 365

// The plaintext token is returned EXACTLY here, exactly once. It is not stored,
// so it can never be shown again — the UI says so, and a lost token is replaced
// by revoking and creating another.
captureTokens.post('/capture-tokens', requireRecentAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const label = String(body?.label ?? '').trim().slice(0, MAX_LABEL)
  if (!label) return c.json({ error: 'a device name is required' }, 400)

  let days: number | null = null
  if (body?.expiresInDays != null) {
    days = Number(body.expiresInDays)
    if (!Number.isInteger(days) || days < 1 || days > MAX_EXPIRY_DAYS) {
      return c.json({ error: `expiry must be a whole number of days from 1 to ${MAX_EXPIRY_DAYS}` }, 400)
    }
  }

  const token = mintToken()
  const row = await c.env.DB.prepare(
    `INSERT INTO capture_tokens (user_id, label, token_hash, scope, expires_at)
     VALUES (?, ?, ?, ?, CASE WHEN ?5 IS NULL THEN NULL ELSE datetime('now', '+' || ?5 || ' days') END)
     RETURNING id, label, scope, created_at, last_used_at, revoked_at, expires_at`,
  )
    .bind(c.get('userId'), label, await hashToken(token), SCOPE_CAPTURE_WRITE, days)
    .first()

  await recordAuthEvent(c, c.get('userId'), 'capture_token_minted')
  await alertHighRisk(c, c.get('userId'), body?.pushEndpoint)
  return c.json({ ...row, token }, 201)
})

captureTokens.get('/capture-tokens', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, label, scope, created_at, last_used_at, revoked_at, expires_at
       FROM capture_tokens WHERE user_id = ? ORDER BY created_at DESC`,
  )
    .bind(c.get('userId'))
    .all()
  return c.json(results)
})

// Revoke, not delete: the row is the audit trail of a credential that existed,
// and `revoked_at` is what the bearer guard checks. A deleted row would make a
// leaked token indistinguishable from one that never existed.
captureTokens.delete('/capture-tokens/:id', async (c) => {
  const result = await c.env.DB.prepare(
    `UPDATE capture_tokens SET revoked_at = datetime('now')
      WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
  )
    .bind(c.req.param('id'), c.get('userId'))
    .run()

  if (result.meta.changes === 0) return c.json({ error: 'token not found' }, 404)
  return c.json({ ok: true })
})
