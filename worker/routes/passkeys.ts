import { Hono } from 'hono'
import { generateRegistrationOptions, verifyRegistrationResponse } from '@simplewebauthn/server'
import type { RegistrationResponseJSON } from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import type { AppEnv } from '../types.ts'
import { createSession, currentAuthMethod, deviceOf, readSession } from '../session.ts'
import { alertHighRisk, recordAuthEvent } from '../lib/auth-events.ts'
import { requireRecentAuth } from '../lib/step-up.ts'
import { issueChallenge, relyingParty, takeChallenge } from '../lib/passkey-ceremony.ts'

// FEAT-080 — the caller's own passkeys: register, list, remove. Every query is
// scoped by the session's user id; there is no way to name another user's row.
export const passkeys = new Hono<AppEnv>()

const MAX_PASSKEYS = 10
const MAX_NAME = 40

interface Row {
  id: string
  name: string
  device_type: string
  backed_up: number
  created_at: number
  last_used_at: number | null
}

passkeys.get('/auth/passkeys', async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const { results } = await c.env.DB.prepare(
    'SELECT id, name, device_type, backed_up, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at',
  )
    .bind(userId)
    .all<Row>()
  return c.json(
    results.map((r) => ({
      id: r.id,
      name: r.name,
      // Synced (multi-device) passkeys live in the user's password manager or
      // cloud account; device-bound ones never leave their authenticator.
      synced: r.device_type === 'multiDevice',
      created_at: r.created_at,
      last_used_at: r.last_used_at,
    })),
  )
})

passkeys.post('/auth/passkeys/register/options', requireRecentAuth, async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const user = await c.env.DB.prepare('SELECT id, username FROM users WHERE id = ?')
    .bind(userId)
    .first<{ id: string; username: string }>()
  if (!user) return c.json({ error: 'not authenticated' }, 401)

  const { results: existing } = await c.env.DB.prepare('SELECT id, transports FROM passkeys WHERE user_id = ?')
    .bind(userId)
    .all<{ id: string; transports: string | null }>()
  if (existing.length >= MAX_PASSKEYS) {
    return c.json({ error: `You can keep at most ${MAX_PASSKEYS} passkeys. Remove one first.` }, 400)
  }

  const options = await generateRegistrationOptions({
    rpName: 'Daybook',
    rpID: relyingParty(c).rpID,
    userName: user.username,
    userID: Uint8Array.from(new TextEncoder().encode(user.id)),
    attestationType: 'none',
    // Discoverable, so sign-in needs no username; UV required, so a stolen
    // device alone is not enough. No authenticatorAttachment: a hardware key is
    // welcome as the second passkey.
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    excludeCredentials: existing.map((p) => ({
      id: p.id,
      transports: p.transports ? (JSON.parse(p.transports) as string[]) : undefined,
    })),
  })
  await issueChallenge(c, 'register', userId, options.challenge)
  return c.json(options)
})

passkeys.post('/auth/passkeys/register/verify', requireRecentAuth, async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)

  // Cleared whether or not it verifies; also bound to THIS user, so a challenge
  // issued to someone else's browser cannot complete a registration here.
  const claims = await takeChallenge(c, 'register')
  if (!claims || claims.userId !== userId) return c.json({ error: 'That passkey request expired. Try again.' }, 400)

  const body = await c.req
    .json<{ response?: RegistrationResponseJSON; name?: unknown; pushEndpoint?: unknown }>()
    .catch(() => ({}) as { response?: RegistrationResponseJSON; name?: unknown; pushEndpoint?: unknown })
  if (!body.response) return c.json({ error: 'response is required' }, 400)

  const { rpID, origin } = relyingParty(c)
  let info
  try {
    const result = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: claims.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserPresence: true,
      requireUserVerification: true,
    })
    if (!result.verified) return c.json({ error: 'That passkey could not be verified. Try again.' }, 400)
    info = result.registrationInfo
  } catch (err) {
    console.error('passkey registration rejected:', err instanceof Error ? err.message : err)
    return c.json({ error: 'That passkey could not be verified. Try again.' }, 400)
  }

  const name = (typeof body.name === 'string' ? body.name.trim() : '').slice(0, MAX_NAME) || deviceOf(c)
  const cred = info.credential
  const inserted = await c.env.DB.prepare(
    `INSERT INTO passkeys (id, user_id, public_key, counter, device_type, backed_up, transports, name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO NOTHING`,
  )
    .bind(
      cred.id, userId, isoBase64URL.fromBuffer(cred.publicKey), cred.counter, info.credentialDeviceType,
      info.credentialBackedUp ? 1 : 0, cred.transports ? JSON.stringify(cred.transports) : null, name, Date.now(),
    )
    .run()
  // A credential id already on file (this user's or anyone's) is never overwritten.
  if (inserted.meta.changes !== 1) return c.json({ error: 'That passkey is already registered.' }, 409)

  await recordAuthEvent(c, userId, 'passkey_added')
  await alertHighRisk(c, userId, body.pushEndpoint)
  // FEAT-082: the one thing an enrolment-only session may do. The passkey is now
  // on file, so trade the ten-minute session for a full one (design 4, step 2).
  const upgraded = (await currentAuthMethod(c)) === 'recovery'
  if (upgraded) {
    await createSession(c, userId, { method: 'passkey', credentialId: cred.id })
    await recordAuthEvent(c, userId, 'login')
  }
  return c.json({ id: cred.id, name, signedIn: upgraded }, 201)
})

passkeys.delete('/auth/passkeys/:id', requireRecentAuth, async (c) => {
  const userId = await readSession(c)
  if (!userId) return c.json({ error: 'not authenticated' }, 401)
  const id = c.req.param('id')
  // Never remove the last way in. The guard lives inside the DELETE so two
  // concurrent removals cannot both pass a read-then-delete check. Passwords
  // still exist today, so this only bites once FEAT-086 has emptied password_hash.
  const del = await c.env.DB.prepare(
    `DELETE FROM passkeys WHERE id = ? AND user_id = ?
       AND (COALESCE((SELECT password_hash FROM users WHERE id = ?), '') <> ''
            OR (SELECT COUNT(*) FROM passkeys WHERE user_id = ?) > 1)`,
  )
    .bind(id, userId, userId, userId)
    .run()
  if (del.meta.changes !== 1) {
    // Refused by the guard, or removed by a concurrent request.
    const still = await c.env.DB.prepare('SELECT id FROM passkeys WHERE id = ? AND user_id = ?').bind(id, userId).first()
    if (!still) return c.json({ error: 'passkey not found' }, 404)
    return c.json({ error: 'This is your only way to sign in. Add another passkey before removing it.' }, 409)
  }
  await recordAuthEvent(c, userId, 'passkey_removed')
  return c.json({ ok: true })
})
