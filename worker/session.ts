import type { Context } from 'hono'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import type { AppEnv } from './types.ts'
import { allowedForEnrolment, enrolmentOnlyError, ENROLMENT_TTL_MS } from './lib/enrolment-scope.ts'

// Server-side sessions backed by the D1 `sessions` table, replacing
// express-session + SqliteSessionStore.
//
// **Deliberately not JWTs.** A stateless token cannot be revoked, so logout
// would become "the client promises to forget", and there would be no way to
// cut off a stolen session before expiry. Keeping a server-side row preserves
// exactly what the Express app does today: real logout, real revocation.
//
// The cookie carries only an opaque session id, signed with SESSION_SECRET so a
// forged or tampered id is rejected before it ever reaches D1. All session state
// lives in the row.

// `__Host-` locks the cookie to this exact host (design §3.3). The old
// `daybook_sid` is neither set nor read, so deploy signs everyone out once.
const COOKIE = '__Host-daybook_sid'
const IDLE_MS = 1000 * 60 * 60 * 24 * 7 // 7 days without use (owner decision, FEAT-076)
const ABSOLUTE_MS = 1000 * 60 * 60 * 24 * 30 // 30 days from login, however active
const TOUCH_MS = 1000 * 60 * 60 // last_seen_at / idle slide written at most hourly

interface SessionRow {
  user_id: string | null
  auth_method: string | null
  last_seen_at: number
  idle_expires_at: number
  absolute_expires_at: number
}

/** The id is only ever stored as SHA-256 hex (design 3.4). */
async function hashSid(sid: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sid))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** A coarse label, never the raw User-Agent. */
export function deviceOf(c: Context<AppEnv>): string {
  const ua = c.req.header('user-agent') ?? ''
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android'
    : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Unknown'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return `${browser} on ${os}`
}

export function countryOf(c: Context<AppEnv>): string | null {
  return (c.req.raw as { cf?: { country?: string } }).cf?.country ?? null
}

function secretOf(c: Context<AppEnv>): string {
  const secret = c.env.SESSION_SECRET
  // Failing closed matters more than a helpful error: with an empty secret,
  // signing is trivially forgeable and every session becomes spoofable.
  if (!secret) throw new Error('SESSION_SECRET is not configured')
  return secret
}

/** Cryptographically random opaque session id. */
function newSid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Cookie attributes. `__Host-` requires `Secure` and `Path=/` with no `Domain`;
 * Chromium also accepts Secure cookies on plain-http localhost, which is how
 * `wrangler dev` and the e2e harness run. `SameSite=Strict` is safe because the
 * HTML and assets are static and need no cookie; only same-origin API calls do.
 */
function cookieOpts() {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
  } as const
}

/** The signed cookie's session id, or null if absent or forged. */
async function cookieSid(c: Context<AppEnv>): Promise<string | null> {
  try {
    const sid = await getSignedCookie(c, secretOf(c), COOKIE)
    return sid || null
  } catch {
    return null
  }
}

/** The caller's own session row key (the stored hash), or null. Never sent to a client. */
export async function currentSessionKey(c: Context<AppEnv>): Promise<string | null> {
  const sid = await cookieSid(c)
  return sid ? hashSid(sid) : null
}

/** HMAC key for opaque, per-deployment session handles (FEAT-078). */
export const sessionSecret = secretOf

/** Clear the cookie without touching any row (the row was already deleted). */
export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, COOKIE, cookieOpts())
}

/** The authenticated user id for this request, or null. */
export async function readSession(c: Context<AppEnv>): Promise<string | null> {
  const sid = await cookieSid(c)
  if (!sid) return null
  const key = await hashSid(sid)

  // One primary-key lookup per request; the only write is the hourly touch.
  const row = await c.env.DB.prepare(
    'SELECT user_id, auth_method, last_seen_at, idle_expires_at, absolute_expires_at FROM sessions WHERE sid = ?',
  )
    .bind(key)
    .first<SessionRow>()
  if (!row?.user_id) return null

  const now = Date.now()
  if (row.idle_expires_at < now || row.absolute_expires_at < now) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE sid = ?').bind(key).run()
    return null
  }

  // FEAT-082: an enrolment-only session is refused everywhere off its allow-list.
  // Every authenticated route reads the session through here, so this is the one
  // choke point. Thrown, so no handler can forget to check it.
  if (row.auth_method === 'recovery' && !allowedForEnrolment(c.req.method, new URL(c.req.url).pathname)) {
    throw enrolmentOnlyError()
  }

  if (now - row.last_seen_at >= TOUCH_MS) {
    const idle = Math.min(now + IDLE_MS, row.absolute_expires_at)
    await c.env.DB.prepare('UPDATE sessions SET last_seen_at = ?, idle_expires_at = ? WHERE sid = ?')
      .bind(now, idle, key)
      .run()
  }
  return row.user_id
}

/**
 * Start a fresh session for `userId` and set the cookie.
 *
 * Always mints a NEW sid and deletes any session the caller already had. That
 * is session regeneration on authentication, the fixation defence: an attacker
 * who fixes a victim's pre-login sid must not still hold a valid id afterwards.
 */
export async function createSession(
  c: Context<AppEnv>,
  userId: string,
  how: { method: 'password' | 'passkey' | 'recovery'; credentialId?: string } = { method: 'password' },
): Promise<void> {
  const secret = secretOf(c)

  const previous = await cookieSid(c)
  if (previous) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE sid = ?').bind(await hashSid(previous)).run()
  }

  const sid = newSid()
  const now = Date.now()
  // A recovery-code session (FEAT-082) lives ten minutes in total, idle or not.
  const absolute = now + (how.method === 'recovery' ? ENROLMENT_TTL_MS : ABSOLUTE_MS)
  const country = countryOf(c)

  // There is no cron sweeping this table, so login purges dead rows: one extra
  // statement, on login only, and it bounds the table. Legacy `sess` and
  // `expire` are NOT NULL, so they are filled but never read.
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE idle_expires_at < ? OR absolute_expires_at < ?').bind(now, now),
    c.env.DB
      .prepare(
        `INSERT INTO sessions (sid, sess, expire, user_id, created_at, last_seen_at, idle_expires_at,
                               absolute_expires_at, auth_method, credential_id, device, country, step_up_at)
         VALUES (?, '{}', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        await hashSid(sid), absolute, userId, now, now, Math.min(now + IDLE_MS, absolute), absolute,
        how.method, how.credentialId ?? null, deviceOf(c), country, now, // a fresh sign-in is itself a step-up (FEAT-081)
      ),
  ])

  await setSignedCookie(c, COOKIE, sid, secret, { ...cookieOpts(), maxAge: Math.floor((absolute - now) / 1000) })
}

/** Delete the session row and clear the cookie. */
export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const sid = await cookieSid(c)
  if (sid) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE sid = ?').bind(await hashSid(sid)).run()
  }
  deleteCookie(c, COOKIE, cookieOpts())
}

/** The `auth_method` of the caller's live session ('passkey', 'password', 'recovery'), or null. */
export async function currentAuthMethod(c: Context<AppEnv>): Promise<string | null> {
  const key = await currentSessionKey(c)
  if (!key) return null
  const row = await c.env.DB.prepare('SELECT auth_method FROM sessions WHERE sid = ?').bind(key).first<{ auth_method: string | null }>()
  return row?.auth_method ?? null
}
