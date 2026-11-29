import type { MiddlewareHandler } from 'hono'

// FEAT-071 — CSRF layers 2 and 3 (SameSite is FEAT-075).
//   1. Every non-GET must carry the app's own Origin. A missing Origin is
//      rejected too; only /api/capture/* is exempt (bearer token, no cookie,
//      and iOS Shortcuts sends no Origin).
//   2. A write that carries a body must be application/json, which forces a
//      CORS preflight from a foreign origin. Bodyless writes are covered by (1).
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

export const requestIntegrity: MiddlewareHandler = async (c, next) => {
  if (SAFE.has(c.req.method)) return next()
  const path = new URL(c.req.url).pathname

  if (!path.startsWith('/api/capture/') && c.req.header('origin') !== new URL(c.req.url).origin) {
    return c.json({ error: 'cross-origin request rejected' }, 403)
  }

  const len = c.req.header('content-length')
  const hasBody = (len !== undefined && len !== '0') || c.req.header('transfer-encoding') !== undefined
  if (hasBody && !(c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return c.json({ error: 'content-type must be application/json' }, 415)
  }
  return next()
}
