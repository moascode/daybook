import type { Context, MiddlewareHandler } from 'hono'
import type { AppEnv } from '../types.ts'
import { currentSessionKey } from '../session.ts'

// FEAT-081 step-up (design 3.5). `sessions.step_up_at` is the marker: the last
// moment this session proved who is holding it, set at login and by
// POST /auth/step-up/verify. A guarded route refuses once it is older than the
// window, with a distinct code the client turns into a prompt, then retries.

export const STEP_UP_WINDOW_MS = 5 * 60 * 1000

/** Null when the session is fresh; otherwise the response to return. */
export async function stepUpRequired(c: Context<AppEnv>): Promise<Response | null> {
  const key = await currentSessionKey(c)
  const row = key
    ? await c.env.DB.prepare('SELECT user_id, step_up_at FROM sessions WHERE sid = ?')
        .bind(key)
        .first<{ user_id: string | null; step_up_at: number | null }>()
    : null
  if (!row?.user_id) return c.json({ error: 'not authenticated' }, 401)
  if (row.step_up_at !== null && Date.now() - row.step_up_at <= STEP_UP_WINDOW_MS) return null

  const passkey = await c.env.DB.prepare('SELECT 1 AS ok FROM passkeys WHERE user_id = ? LIMIT 1').bind(row.user_id).first()
  return c.json(
    { error: 'Confirm it is you to continue.', code: 'step_up_required', method: passkey ? 'passkey' : 'password' },
    403,
  )
}

export const requireRecentAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const refused = await stepUpRequired(c)
  if (refused) return refused
  await next()
}
