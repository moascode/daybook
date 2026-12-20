import { Hono } from 'hono'
import { generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server'
import type { AuthenticationResponseJSON } from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import type { AppEnv } from '../types.ts'
import { verifyPassword } from '../crypto.ts'
import { currentSessionKey, readSession } from '../session.ts'
import { recordAuthEvent } from '../lib/auth-events.ts'
import { issueChallenge, passkeyLimited, relyingParty, takeChallenge } from '../lib/passkey-ceremony.ts'

// FEAT-081 — prove who is holding this session, to refresh `sessions.step_up_at`
// (see worker/lib/step-up.ts). A user with a passkey must use it; the password
// path is only for users with none, and goes away with FEAT-086.
export const stepUp = new Hono<AppEnv>()

interface PasskeyRow {
  id: string
  public_key: string
  counter: number
  transports: string | null
}

const FAILED = { error: 'That passkey could not be verified. Try again.' }

stepUp.post('/auth/step-up/options', async (c) => {
  const limited = await passkeyLimited(c, 'step-up-options')
  if (limited) return limited
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const { results } = await c.env.DB.prepare('SELECT id, transports FROM passkeys WHERE user_id = ?')
    .bind(userId)
    .all<{ id: string; transports: string | null }>()
  if (results.length === 0) return c.json({ error: 'This account has no passkey. Confirm with your password.' }, 400)
  const options = await generateAuthenticationOptions({
    rpID: relyingParty(c).rpID,
    userVerification: 'required',
    allowCredentials: results.map((p) => ({ id: p.id, transports: p.transports ? (JSON.parse(p.transports) as string[]) : undefined })),
  })
  await issueChallenge(c, 'step-up', userId, options.challenge)
  return c.json(options)
})

stepUp.post('/auth/step-up/verify', async (c) => {
  const limited = await passkeyLimited(c, 'step-up')
  if (limited) return limited
  const userId = await readSession(c)
  const key = await currentSessionKey(c)
  if (!userId || !key) return c.json({ error: 'not authenticated' }, 401)

  const body = await c.req
    .json<{ response?: AuthenticationResponseJSON; password?: unknown }>()
    .catch(() => ({}) as { response?: AuthenticationResponseJSON; password?: unknown })
  const { results: keys } = await c.env.DB.prepare('SELECT id FROM passkeys WHERE user_id = ?').bind(userId).all<{ id: string }>()

  const fail = async (status: 400 | 401 | 403, error: string): Promise<Response> => {
    await recordAuthEvent(c, userId, 'step_up_failed')
    return c.json({ error }, status)
  }

  if (keys.length > 0) {
    // A passkey exists, so a password must never stand in for it.
    if (typeof body.password === 'string') return fail(403, 'This account has a passkey. Confirm with it instead.')
    const claims = await takeChallenge(c, 'step-up')
    if (!claims || claims.userId !== userId) return fail(400, 'That passkey request expired. Try again.')
    const response = body.response
    if (!response || typeof response.id !== 'string') return c.json({ error: 'response is required' }, 400)
    // Only THIS user's credentials count.
    const row = await c.env.DB.prepare('SELECT id, public_key, counter, transports FROM passkeys WHERE id = ? AND user_id = ?')
      .bind(response.id, userId)
      .first<PasskeyRow>()
    if (!row) return fail(401, FAILED.error)
    const { rpID, origin } = relyingParty(c)
    let newCounter: number
    try {
      const result = await verifyAuthenticationResponse({
        response,
        expectedChallenge: claims.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: {
          id: row.id,
          publicKey: isoBase64URL.toBuffer(row.public_key),
          counter: row.counter,
          transports: row.transports ? (JSON.parse(row.transports) as string[]) : undefined,
        },
      })
      if (!result.verified) return fail(401, FAILED.error)
      newCounter = result.authenticationInfo.newCounter
    } catch (err) {
      console.error('step-up rejected:', err instanceof Error ? err.message : err)
      return fail(401, FAILED.error)
    }
    const won = await c.env.DB.prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ? AND counter = ?')
      .bind(newCounter, Date.now(), row.id, row.counter)
      .run()
    if (won.meta.changes !== 1) return fail(401, FAILED.error)
  } else {
    const password = typeof body.password === 'string' ? body.password : ''
    if (!password) return c.json({ error: 'password is required' }, 400)
    const user = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(userId).first<{ password_hash: string }>()
    if (!user || !(await verifyPassword(password, user.password_hash))) return fail(403, 'That password is not correct.')
  }

  // Keep the session; only the marker moves.
  await c.env.DB.prepare('UPDATE sessions SET step_up_at = ? WHERE sid = ? AND user_id = ?').bind(Date.now(), key, userId).run()
  await recordAuthEvent(c, userId, 'step_up')
  return c.json({ ok: true })
})
