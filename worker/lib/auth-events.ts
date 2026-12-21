import type { Context } from 'hono'
import type { AppEnv, Env } from '../types.ts'
import { pushToUser } from './pushToUser.ts'
import { countryOf, deviceOf } from '../session.ts'

// FEAT-077 audit log (design 3.8). Stores who, what, a coarse device label and
// the country. Never an IP, user-agent, session id, password or token.

/** The events written so far; later features add theirs (passkey_added, ...). */
export type AuthEventType =
  | 'login'
  | 'capture_token_minted'
  | 'session_revoked'
  | 'signed_out_everywhere'
  | 'passkey_added'
  | 'passkey_removed'
  | 'step_up'
  | 'step_up_failed'
  | 'recovery_codes_generated'
  | 'recovery_code_used'
  | 'recovery_cap_hit'

export const RETENTION_MS = 365 * 24 * 60 * 60 * 1000 // 12 months

/**
 * Record one event. Total on purpose: an audit failure must not break login,
 * but it is never silent either; it is logged for `wrangler tail`.
 */
export async function recordAuthEvent(c: Context<AppEnv>, userId: string, type: AuthEventType): Promise<void> {
  try {
    await c.env.DB.prepare(
      'INSERT INTO auth_events (user_id, type, device, country, created_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(userId, type, deviceOf(c), countryOf(c), Date.now())
      .run()
  } catch (err) {
    console.error('auth_events: could not record', type, err)
  }
}

/** Delete events older than 12 months. Run from the morning digest cron. */
export async function purgeAuthEvents(env: Env): Promise<void> {
  try {
    await env.DB.prepare('DELETE FROM auth_events WHERE created_at < ?').bind(Date.now() - RETENTION_MS).run()
  } catch (err) {
    console.error('auth_events: purge failed', err)
  }
}

/**
 * FEAT-079: push a high-risk event to the user's OTHER devices. `exceptEndpoint`
 * is the push endpoint of the device that acted (client-supplied, optional). The
 * push is payload-less; the service worker reads the alert from the bell feed.
 * Never throws: a failed alert is logged and must not block the auth action.
 */
export async function alertHighRisk(c: Context<AppEnv>, userId: string, exceptEndpoint?: unknown): Promise<void> {
  try {
    const except = typeof exceptEndpoint === 'string' ? exceptEndpoint : ''
    await pushToUser(c.env, userId, except)
  } catch (err) {
    console.error('auth alert: push failed', err)
  }
}
