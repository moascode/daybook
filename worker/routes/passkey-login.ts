import { Hono } from 'hono'
import { generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server'
import type { AuthenticationResponseJSON } from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import type { AppEnv } from '../types.ts'
import { createSession } from '../session.ts'
import { recordAuthEvent } from '../lib/auth-events.ts'
import { passkeyLimited, issueChallenge, relyingParty, takeChallenge } from '../lib/passkey-ceremony.ts'

// FEAT-080 — sign in with a passkey, no username. Both routes are
// unauthenticated and never write to D1 until an assertion has fully verified.
export const passkeyLogin = new Hono<AppEnv>()

interface PasskeyRow {
  id: string
  user_id: string
  public_key: string
  counter: number
  transports: string | null
}

const FAILED = { error: 'That passkey could not be verified. Try again, or sign in with your password.' }

passkeyLogin.post('/auth/passkey/login/options', async (c) => {
  const limited = await passkeyLimited(c, 'options')
  if (limited) return limited
  const options = await generateAuthenticationOptions({ rpID: relyingParty(c).rpID, userVerification: 'required' })
  await issueChallenge(c, 'login', null, options.challenge)
  return c.json(options)
})

passkeyLogin.post('/auth/passkey/login/verify', async (c) => {
  const limited = await passkeyLimited(c, 'verify')
  if (limited) return limited

  const claims = await takeChallenge(c, 'login')
  if (!claims) return c.json({ error: 'That passkey request expired. Try again.' }, 400)

  const body = await c.req.json<{ response?: AuthenticationResponseJSON }>().catch(() => ({}) as { response?: AuthenticationResponseJSON })
  const response = body.response
  if (!response || typeof response.id !== 'string') return c.json({ error: 'response is required' }, 400)

  const row = await c.env.DB.prepare('SELECT id, user_id, public_key, counter, transports FROM passkeys WHERE id = ?')
    .bind(response.id)
    .first<PasskeyRow>()
  if (!row) return c.json(FAILED, 401)

  // A discoverable credential names its owner. If it names someone else, refuse.
  if (response.response.userHandle && response.response.userHandle !== isoBase64URL.fromUTF8String(row.user_id)) {
    return c.json(FAILED, 401)
  }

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
    if (!result.verified) return c.json(FAILED, 401)
    newCounter = result.authenticationInfo.newCounter
  } catch (err) {
    // Wrong origin, rpID, UV/UP flags, signature, or a counter that went
    // backwards (a cloned authenticator). The reason stays in the log.
    console.error('passkey login rejected:', err instanceof Error ? err.message : err)
    return c.json(FAILED, 401)
  }

  // Compare-and-swap on the counter we verified against, and refuse a challenge
  // this credential already consumed: that is what makes a replay fail, and what
  // makes two racing verifies of one assertion yield one session.
  const won = await c.env.DB.prepare(
    `UPDATE passkeys SET counter = ?, last_used_at = ?, last_challenge = ?
     WHERE id = ? AND counter = ? AND (last_challenge IS NULL OR last_challenge <> ?)`,
  )
    .bind(newCounter, Date.now(), claims.challenge, row.id, row.counter, claims.challenge)
    .run()
  if (won.meta.changes !== 1) {
    console.error('passkey login rejected: replay or concurrent use', row.id)
    return c.json(FAILED, 401)
  }

  await createSession(c, row.user_id, { method: 'passkey', credentialId: row.id })
  await recordAuthEvent(c, row.user_id, 'login')
  const user = await c.env.DB.prepare('SELECT id, username FROM users WHERE id = ?')
    .bind(row.user_id)
    .first<{ id: string; username: string }>()
  return c.json({ user })
})
