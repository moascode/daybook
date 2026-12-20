import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { AppEnv } from '../types.ts'
import {
  CHALLENGE_COOKIE,
  CHALLENGE_TTL_MS,
  openChallenge,
  sealChallenge,
  type ChallengeClaims,
  type ChallengePurpose,
} from './passkey-challenge.ts'

// Shared plumbing for the WebAuthn routes: who the relying party is, where the
// stateless challenge lives, and the per-IP limit on the unauthenticated routes.

/**
 * The relying party is whatever host the request arrived on: the RP ID is that
 * hostname (daybook.moascode.workers.dev in production, localhost in the
 * harness) and the only accepted origin is this exact origin. A response made
 * for any other site fails the origin and rpIdHash checks.
 */
export function relyingParty(c: Context<AppEnv>): { rpID: string; origin: string } {
  const url = new URL(c.req.url)
  return { rpID: url.hostname, origin: url.origin }
}

const cookieOpts = { httpOnly: true, secure: true, sameSite: 'Strict', path: '/' } as const

function secrets(c: Context<AppEnv>): string[] {
  const { SESSION_SECRET, SESSION_SECRET_PREVIOUS } = c.env
  // Fail closed, as session.ts does: no key, no ceremony.
  if (!SESSION_SECRET) throw new Error('SESSION_SECRET is not configured')
  return SESSION_SECRET_PREVIOUS ? [SESSION_SECRET, SESSION_SECRET_PREVIOUS] : [SESSION_SECRET]
}

/** Bind a fresh challenge to this browser for five minutes. */
export async function issueChallenge(
  c: Context<AppEnv>,
  purpose: ChallengePurpose,
  userId: string | null,
  challenge: string,
): Promise<void> {
  const claims: ChallengeClaims = { purpose, userId, challenge, exp: Date.now() + CHALLENGE_TTL_MS }
  setCookie(c, CHALLENGE_COOKIE, await sealChallenge(claims, secrets(c)[0]), { ...cookieOpts, maxAge: CHALLENGE_TTL_MS / 1000 })
}

/**
 * Read the challenge cookie for `purpose` and clear it either way: a challenge
 * is offered to the browser once, so a failed attempt must fetch new options.
 * Null when absent, forged, expired, or issued for the other ceremony.
 */
export async function takeChallenge(c: Context<AppEnv>, purpose: ChallengePurpose): Promise<ChallengeClaims | null> {
  const token = getCookie(c, CHALLENGE_COOKIE)
  deleteCookie(c, CHALLENGE_COOKIE, cookieOpts)
  if (!token) return null
  const claims = await openChallenge(token, secrets(c), Date.now())
  return claims?.purpose === purpose ? claims : null
}

/**
 * Per-IP limit (design 3.6), 10 a minute per route. Cloudflare overwrites
 * CF-Connecting-IP at the edge, so it cannot be spoofed in production. Fails
 * open if the binding is down, as the login limiter does, but loudly in the log.
 */
export async function passkeyLimited(c: Context<AppEnv>, route: 'options' | 'verify'): Promise<Response | null> {
  const ip = c.req.header('cf-connecting-ip') ?? 'unknown'
  let success = true
  try {
    ;({ success } = await c.env.PASSKEY_LIMITER.limit({ key: `${route}:${ip}` }))
  } catch (err) {
    console.error('PASSKEY_LIMITER unavailable, allowing request', err)
  }
  if (success) return null
  c.header('Retry-After', '60')
  return c.json({ error: 'too many attempts, try again in a minute' }, 429)
}
