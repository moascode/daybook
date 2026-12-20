import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import type { AppEnv, Env } from './types.ts'
import { health } from './routes/health.ts'
import { auth, requireAuth } from './routes/auth.ts'
import { authSessions } from './routes/auth-sessions.ts'
import { passkeys } from './routes/passkeys.ts'
import { passkeyLogin } from './routes/passkey-login.ts'
import { stepUp } from './routes/step-up.ts'
import { recoveryCodes } from './routes/recovery-codes.ts'
import { tasks } from './routes/tasks.ts'
import { habits } from './routes/habits.ts'
import { settings } from './routes/settings.ts'
import { groups } from './routes/groups.ts'
import { settlements } from './routes/settlements.ts'
import { settlementChains } from './routes/settlement-chains.ts'
import { wallet } from './routes/wallet.ts'
import { rules } from './routes/rules.ts'
import { imports } from './routes/imports.ts'
import { capture } from './routes/capture.ts'
import { captureTokens } from './routes/capture-tokens.ts'
import { captures } from './routes/captures.ts'
import { notifications } from './routes/notifications.ts'
import { search } from './routes/search.ts'
import { purgeAuthEvents } from './lib/auth-events.ts'
import { purgeConsumedChallenges } from './lib/passkey-ceremony.ts'
import { runDigest, runReminders } from './scheduled.ts'
import { test } from './routes/test.ts'
import { requestIntegrity } from './lib/request-integrity.ts'

// ─────────────────────────────────────────────────────────────
// Daybook Worker — the Cloudflare-side replacement for server/index.ts.
//
// Static assets (dist/) are served by the edge asset pipeline without invoking
// this Worker at all; `run_worker_first = ["/api/*"]` in wrangler.toml means
// only API paths run code here. That preserves the single-origin property the
// Express server gives today (server/index.ts:77-85) — no CORS, no split deploy.
//
// Route modules are ported from server/routes/ one per phase. Phase 1 ships
// health only; auth lands in Phase 3 and the rest in Phase 4.
// ─────────────────────────────────────────────────────────────

const app = new Hono<AppEnv>()

// Request logging, mirroring server/index.ts:33-39 (C12). `Date.now()` is
// frozen during synchronous execution on the edge (Spectre mitigation, see
// docs/archive/option-2-spike-findings.md S1), so this measures wall time across
// awaits only — which is exactly what it measured before.
app.use('/api/*', async (c, next) => {
  const started = Date.now()
  await next()
  if (c.env.DAYBOOK_QUIET_LOGS !== '1') {
    console.log(`${c.req.method} ${new URL(c.req.url).pathname} ${c.res.status} ${Date.now() - started}ms`)
  }
})

// Blocker 4.5: the Workers-native replacement for helmet, which is Express
// middleware and cannot run here. Applied to every response including static
// assets, so the SPA gets them too.
app.use(
  '*',
  secureHeaders({
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
    xFrameOptions: 'DENY',
    xContentTypeOptions: 'nosniff',
    referrerPolicy: 'strict-origin-when-cross-origin',
  }),
)

// FEAT-071: Origin + Content-Type checks on every /api write, before any route.
app.use('/api/*', requestIntegrity)

// Public routes (no auth required).
app.route('/api', health)
app.route('/api', auth)
app.route('/api', authSessions)
app.route('/api', passkeys)
app.route('/api', passkeyLogin)
app.route('/api', stepUp)
app.route('/api', recoveryCodes)

// /assets/* (hashed Vite chunks) is normally served straight off Cloudflare's
// asset pipeline without ever reaching this Worker — wrangler.toml's
// `run_worker_first` now includes it too, for exactly this one case: a tab
// left open across a deploy still has the old index.html, which references a
// chunk hash no longer in `dist/`. `not_found_handling =
// "single-page-application"` on the [assets] binding serves index.html (200,
// text/html) for ANY unmatched path — including one under /assets/ that was
// obviously meant to be a script — so the browser refuses to execute it
// ("'text/html' is not a valid JavaScript MIME type") and React Router showed
// its raw error screen. Turning that into a real 404 lets src/main.tsx's
// chunk-load listener recognise the failure and offer a one-time reload
// instead (fix/import-chunk-and-account-badge).
app.get('/assets/*', async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw)
  if (res.headers.get('content-type')?.includes('text/html')) {
    return c.text('not found', 404)
  }
  // The [assets] binding's Response has immutable headers — the
  // `secureHeaders()` middleware above (registered for '*') tries to set
  // them on every response and throws ("Can't modify immutable headers")
  // for this one specifically. Re-wrapping gives it a fresh, mutable
  // Headers instance without touching the body or status.
  return new Response(res.body, res)
})

// Test-only routes, mounted before the auth guard because /test/reset must run
// without a session.
//
// The Express server decides whether to mount these at boot
// (server/index.ts:61). A Worker has no bindings at module scope, so the gate
// has to be per-request: the routes are always registered, and this middleware
// makes them indistinguishable from non-existent unless DAYBOOK_TEST is set —
// which only wrangler.toml's [env.dev] does, never production.
app.use('/api/test/*', async (c, next) => {
  if (c.env.DAYBOOK_TEST !== '1') return c.json({ error: 'not found' }, 404)
  await next()
})
app.route('/api', test)

// The machine surface (R18). A THIRD credential domain, deliberately mounted
// beside the other two rather than inside protectedApi: every route under it
// authenticates with a bearer capture token and none of them accepts the
// session cookie. See worker/routes/capture.ts for why that separation is
// structural rather than a convention.
//
// Mounted at `/api/capture`, NOT at `/api`: the sub-app's own `use('*', …)`
// guard then applies to exactly its own routes and can never reach a
// cookie-authenticated one. Mounting it at `/api` made that guard swallow every
// API route in the app.
//
// Before protectedApi, so no cookie guard can ever run in front of it either.
app.route('/api/capture', capture)

// Everything below requires an authenticated session.
//
// The Express app relies on registration order for this — `app.use('/api',
// requireAuth)` sits between the public and protected routers
// (server/index.ts:66) and guards only what is mounted after it. Hono composes
// matched handlers in registration order too, so the same trick would work, but
// it fails silently and invisibly: mounting a new router one line too high
// leaves it unauthenticated with nothing to show for it.
//
// A dedicated sub-app makes the guarantee structural instead of positional —
// requireAuth applies to everything routed through `protectedApi` regardless of
// where the mount lands. Phase 4's remaining routers attach here.
const protectedApi = new Hono<AppEnv>()
protectedApi.use('*', requireAuth)
protectedApi.route('/', tasks)
protectedApi.route('/', habits)
protectedApi.route('/', settings)
protectedApi.route('/', groups)
protectedApi.route('/', settlements)
protectedApi.route('/', settlementChains)
protectedApi.route('/', wallet)
protectedApi.route('/', rules)
protectedApi.route('/', imports)
// Managing capture tokens is the OWNER's job, done in the browser — so it is
// cookie-authenticated like everything else here. A capture token can never
// mint or revoke another (spec §4.2).
protectedApi.route('/', captureTokens)
protectedApi.route('/', captures)
protectedApi.route('/', notifications)
protectedApi.route('/', search)

app.route('/api', protectedApi)

// FEAT-072: the authz spec derives its route list from the app itself, so a new
// route is probed with no one remembering to add it. Behind the /api/test/*
// gate above (404 unless DAYBOOK_TEST), like every other test route.
app.get('/api/test/routes', (c) =>
  c.json(app.routes.filter((r) => r.method !== 'ALL').map((r) => ({ method: r.method, path: r.path }))),
)

// Any /api path that matched no route. Non-API, non-/assets/ paths never
// reach the Worker at all.
app.notFound((c) => c.json({ error: 'not found' }, 404))

// Single error handler so every failure returns the same `{error}` JSON shape
// the client already parses (src/lib/api.ts), instead of a stack page.
// Mirrors server/index.ts:90-100.
app.onError((err, c) => {
  // FEAT-082: carries its own body (code `enrolment_only`).
  if (err instanceof HTTPException && err.res) return err.getResponse()
  const status =
    typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
      ? err.status
      : 500
  const message = status < 500 && err.message ? err.message : 'internal server error'
  if (status >= 500) console.error(`ERROR ${c.req.method} ${c.req.url}:`, err)
  return c.json({ error: message }, status as 400)
})

// ─────────────────────────────────────────────────────────────
// Cron Triggers (v3 P4). The first scheduled work in the app — even recurring
// transactions are processed on demand today.
//
// Two slots, both in Asia/Kuala_Lumpur terms (wrangler crons are UTC, so the
// hours below are the business times minus 8): a morning digest of what needs
// attention, and an evening summary of what was spent. Deliberately no more
// than that — a notification you learn to swipe away is worse than none.
// ─────────────────────────────────────────────────────────────
export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    // Dispatch on the EXACT cron string (wrangler.toml) — a new schedule must
    // never fall through into the evening digest by default.
    switch (event.cron) {
      case '10 0 * * *': // 00:10 UTC = 08:10 MYT
        ctx.waitUntil(runDigest(env, 'morning'))
        ctx.waitUntil(purgeAuthEvents(env)) // FEAT-077: 12-month audit retention
        ctx.waitUntil(purgeConsumedChallenges(env)) // FEAT-080: expired single-use challenge ids
        break
      case '10 13 * * *': // 13:10 UTC = 21:10 MYT
        ctx.waitUntil(runDigest(env, 'evening'))
        break
      case '*/15 * * * *': // task reminders (FEAT-055)
        ctx.waitUntil(runReminders(env))
        break
      default:
        console.error('scheduled: unknown cron', event.cron)
    }
  },
}
