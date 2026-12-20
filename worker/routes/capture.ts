import { Hono } from 'hono'
import type { MiddlewareHandler } from 'hono'
import type { AppEnv } from '../types.ts'
import {
  bearerFrom,
  hashToken,
  CAPTURE_RATE_LIMIT_MAX,
  CAPTURE_RATE_LIMIT_PREFIX,
  SCOPE_CAPTURE_WRITE,
} from '../lib/capture-token.ts'
import { overRateLimit } from '../lib/rate-limit.ts'
import { todayStr } from '../lib.ts'
import { buildDuplicateKey } from '../lib/merchant.ts'

// ─────────────────────────────────────────────────────────────
// The machine surface. Everything here authenticates with a bearer capture
// token and NOTHING here accepts the session cookie — spec §4.3.
//
// Why a third sub-app rather than a few routes on protectedApi: the guarantee
// has to be structural, not positional, for exactly the reason worker/index.ts
// already argues about protectedApi. Two credential types, two surfaces, no
// overlap:
//
//   - A cookie must NOT authenticate anything here. A cookie-authenticated POST
//     that a third-party page can reach is CSRF, and sameSite:'Lax' does not
//     block top-level form POSTs.
//   - A token must NOT authenticate anything on protectedApi. Otherwise the
//     scope list is decorative — a `capture:write` token would inherit every
//     read, every delete, and the AI routes that spend the owner's API key.
//
// Both directions are asserted in e2e (77-capture-tokens.spec.ts); they are the
// point of that spec, not an extra.
// ─────────────────────────────────────────────────────────────
export const capture = new Hono<AppEnv>()

interface TokenRow {
  id: string
  user_id: string
  label: string
  scope: string
  expired: number
}

/**
 * Authenticates the bearer token and charges one rate-limit unit.
 *
 * Deliberately does NOT fall back to `readSession` on a missing or bad token.
 * A 401 here is the correct and only answer.
 */
export const requireCaptureToken: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = bearerFrom(c.req.header('Authorization'))
  if (!token) return c.json({ error: 'invalid capture token' }, 401)

  const row = await c.env.DB.prepare(
    `SELECT id, user_id, label, scope,
            (expires_at IS NOT NULL AND expires_at <= datetime('now')) AS expired
       FROM capture_tokens
      WHERE token_hash = ? AND revoked_at IS NULL`,
  )
    .bind(await hashToken(token))
    .first<TokenRow>()

  // Same message for "no such token" and "revoked" — distinguishing them tells
  // an attacker which of their guesses once existed.
  if (!row) return c.json({ error: 'invalid capture token' }, 401)

  // Distinct from "invalid": the holder already has the token, so naming the
  // state leaks nothing, and the Shortcut must tell its owner what to do.
  if (row.expired) {
    return c.json(
      { error: 'capture token expired — create a new one in Daybook under Settings > Connected devices and update the shortcut' },
      401,
    )
  }

  c.set('userId', row.user_id)
  c.set('captureTokenId', row.id)
  c.set('captureTokenLabel', row.label)
  c.set('captureScopes', row.scope.split(/\s+/).filter(Boolean))

  // Per TOKEN, not per user: one device flooding must not exhaust another's
  // budget, and revoking the noisy one restores the others immediately.
  // Charged in the guard so every capture route is covered by construction —
  // a new route cannot forget it.
  if (
    await overRateLimit(
      c.env.DB,
      row.user_id,
      `${CAPTURE_RATE_LIMIT_PREFIX}${row.id}`,
      CAPTURE_RATE_LIMIT_MAX,
    )
  ) {
    return c.json(
      { error: `capture limit reached (${CAPTURE_RATE_LIMIT_MAX} per hour), try again later` },
      429,
    )
  }

  // Fire-and-forget: the shortcut is waiting on this response, and a bookkeeping
  // write must never be in front of it.
  c.executionCtx.waitUntil(
    c.env.DB.prepare(`UPDATE capture_tokens SET last_used_at = datetime('now') WHERE id = ?`)
      .bind(row.id)
      .run(),
  )

  await next()
}

/**
 * Default-deny scope check. Every route under this sub-app states the scope it
 * needs; a route that states none is unreachable, which is why this is applied
 * per route rather than once at the top.
 *
 * The scope column exists from day one even though `capture:write` is its only
 * value. Retrofitting scope onto an unscoped credential later means either a
 * breaking change or a permanently over-privileged token.
 */
export function requireScope(scope: string): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!c.get('captureScopes')?.includes(scope)) {
      return c.json({ error: `token is not authorised for ${scope}` }, 403)
    }
    await next()
  }
}

// Mounted at `/api/capture` (worker/index.ts), so `'*'` here means "every
// capture route" and cannot reach anything else. Mounting this sub-app at
// `/api` instead would make this same line guard EVERY api route — it did,
// briefly, and the whole app answered "invalid capture token". The prefix is
// what makes the scoping structural; keep it on the mount, not in the paths.
capture.use('*', requireCaptureToken)

// Proof-of-life for the setup guide: after pasting a token into a shortcut, one
// call confirms it authenticates before any real payment depends on it. Counts
// against the hourly budget like any other request.
capture.get('/health', requireScope(SCOPE_CAPTURE_WRITE), (c) =>
  c.json({ ok: true, device: c.get('captureTokenLabel') ?? '' }),
)

// ─────────────────────────────────────────────────────────────
// POST /api/capture/transaction — the one write a machine can make.
//
// It does NOT write to `transactions`. It writes a pending row a human accepts
// later (spec §4.1/D-A), which is what makes an unreliable signal safe: Apple's
// trigger fires on DECLINED payments and is documented to deliver an empty
// merchant or a 0.0 amount, and an agent client acts on text other people
// wrote. A ledger row moves balances, budgets, safe-to-spend and reports, and
// on a shared account can be split and settled against before anyone notices.
//
// Enrichment (merchant cleanup, category, account mapping) deliberately does
// NOT happen here — it runs when the review surface loads the row (§5.2). The
// shortcut is waiting on this response, so this stays one INSERT; enrichment
// needs several reads and would buy nothing on that hot path.
//
// No AI runs here, ever. ai-usage.md guardrail 2 forbids a Claude call on
// anything but an explicit human action, and an unattended POST is the
// definition of a non-human trigger.
// ─────────────────────────────────────────────────────────────

const CAPTURE_TYPES = new Set(['expense', 'income', 'transfer'])
const MAX_TEXT = 200

interface CaptureBody {
  idempotencyKey?: unknown
  merchant?: unknown
  amount?: unknown
  card?: unknown
  destinationCard?: unknown
  occurredAt?: unknown
  type?: unknown
  source?: unknown
}

/** Money, formatted the way the shortcut will read it aloud in a notification. */
function money(amount: number): string {
  return `RM${amount.toFixed(2)}`
}

/**
 * Money as a machine actually sends it. A number passes through untouched; a
 * string is parsed tolerantly, currency and grouping included.
 *
 * This is deliberate leniency, not sloppiness. iOS Shortcuts' Wallet trigger
 * hands over its `Amount` variable already formatted for the locale — the
 * on-device value is "RM 86.90", never 86.9 — so a bare `Number()` here made
 * the one variable the client has unusable. Extracting the digits on the phone
 * instead takes a Match Text step whose failure mode is invisible: it yields an
 * empty string, which arrives as 0 and is indistinguishable from a decline.
 * Parsing the currency off server-side is what lets that variable be wired
 * straight into the request body with no regex in between.
 *
 * Sign is detected BEFORE the symbols are stripped, so a refund or a
 * parenthesised negative still fails the caller's `<= 0` check instead of
 * silently shedding its minus and booking as a payment.
 *
 * `src/lib/csv.ts`'s `parseAmount` is the sibling of this logic and stays
 * separate: it lives in the browser bundle behind a PapaParse import, and the
 * Worker must not pull that in for six lines.
 */
function parseCaptureAmount(v: unknown): number {
  if (typeof v === 'number') return v
  if (typeof v !== 'string') return NaN

  const negative = /^\s*-/.test(v) || /-\s*$/.test(v) || /\(.*\)/.test(v)

  // Keep digits and separators, then decide which separator is the decimal
  // point: a trailing "[.,]dd" is, and every other one is a thousands group.
  // Both "1,234.56" and the European "1.234,56" therefore reach 1234.56
  // rather than 1.23456.
  let s = v.replace(/[^\d.,]/g, '')
  const decimal = s.match(/[.,](\d{1,2})$/)
  s = decimal
    ? `${s.slice(0, s.length - decimal[0].length).replace(/[.,]/g, '')}.${decimal[1]}`
    : s.replace(/[.,]/g, '')

  const n = parseFloat(s)
  return negative ? -n : n
}

capture.post('/transaction', requireScope(SCOPE_CAPTURE_WRITE), async (c) => {
  const userId = c.get('userId')

  // The header, not a body field — it is a standard, and this endpoint serves
  // many clients. Shortcuts has no UUID action, so the setup guide builds one
  // from actions that do exist (Format Date + amount in cents + Random Number).
  // BUG-032: a body that isn't JSON used to fall through to "Idempotency-Key
  // required", which sent people hunting for the wrong problem.
  const parsed: unknown = await c.req.json().catch(() => undefined)
  if (parsed === undefined || parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return c.json({ error: 'the request body must be a JSON object' }, 400)
  }
  const b = parsed as CaptureBody

  // Header first — it is the conventional place and what a normal HTTP client
  // will send. The body field is an equal alternative, not a grudging fallback,
  // because the FIRST real client cannot use the header at all:
  //
  //   iOS Shortcuts does not send a header whose value is a variable. A typed
  //   literal works; a magic variable arrives empty. Confirmed on-device — the
  //   same automation that failed with the Text variable in the header
  //   succeeded the moment the value was typed by hand. Variables in the JSON
  //   *body* serialise fine, which is where merchant/amount/card come from.
  //
  // A fixed literal is NOT an acceptable workaround: the key is what makes a
  // replay a no-op, so a constant one means the first payment lands and every
  // payment after it is silently absorbed as a duplicate. Silent loss is the
  // one failure this endpoint exists to prevent (CLAUDE.md rule 13), so the
  // key has to be reachable from somewhere a variable survives.
  const idempotencyKey = (
    (c.req.header('Idempotency-Key') ?? '').trim() ||
    (typeof b.idempotencyKey === 'string' ? b.idempotencyKey.trim() : '')
  ).slice(0, MAX_TEXT)
  if (!idempotencyKey) {
    return c.json(
      { error: 'an Idempotency-Key header or idempotencyKey field is required' },
      400,
    )
  }

  // Reject at the door rather than at review: zero is how a DECLINED payment
  // and the documented `0.0` bug both arrive, and neither is a transaction.
  // BUG-032: a NEGATIVE amount is a refund, not an error. Rejecting it lost
  // the item on the phone, so it is booked as money in and reviewed in the
  // Inbox like any other capture.
  const signed = parseCaptureAmount(b.amount)
  if (!Number.isFinite(signed) || Math.abs(signed) < 0.005) {
    return c.json({ error: 'amount must be a non-zero number' }, 400)
  }
  const amount = Math.abs(signed)

  const requestedType = b.type == null ? 'expense' : String(b.type)
  if (!CAPTURE_TYPES.has(requestedType)) {
    return c.json({ error: 'type must be expense, income or transfer' }, 400)
  }
  // A negative flips direction: expense → income (refund), income → expense
  // (reversal). A transfer has no direction to flip, so a negative one is refused.
  if (signed < 0 && requestedType === 'transfer') {
    return c.json({ error: 'a transfer amount must be positive' }, 400)
  }
  const type = signed < 0 ? (requestedType === 'expense' ? 'income' : 'expense') : requestedType

  // Empty is allowed and flagged at review — Apple delivers a blank merchant
  // often enough that refusing it would silently drop real payments.
  const merchant = String(b.merchant ?? '').trim().slice(0, MAX_TEXT)
  const card = String(b.card ?? '').trim().slice(0, MAX_TEXT)
  const destinationCard = String(b.destinationCard ?? '').trim().slice(0, MAX_TEXT)
  const source = String(b.source ?? 'api').trim().slice(0, 40) || 'api'

  // Absent → stamped in Asia/Kuala_Lumpur, never UTC. CLAUDE.md §16 trap 1: for
  // the eight hours a day the two disagree, a UTC stamp lands the row outside
  // the month the client is showing.
  let occurredAt = todayStr()
  if (b.occurredAt != null && String(b.occurredAt).trim() !== '') {
    const raw = String(b.occurredAt).trim()
    const parsed = new Date(raw)
    if (Number.isNaN(parsed.getTime())) {
      return c.json({ error: 'occurredAt is not a valid date' }, 400)
    }
    occurredAt = raw.slice(0, 10)
  }

  // Computed here, not at accept, so a CSV import running before the row is
  // ever reviewed can still match it (§5.3 gap 1).
  const duplicateKey = buildDuplicateKey(occurredAt, amount, type, merchant)

  const inserted = await c.env.DB.prepare(
    `INSERT INTO pending_captures
       (user_id, token_id, source, idempotency_key, raw_merchant, raw_card,
        raw_destination_card, amount, type, occurred_at, duplicate_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, idempotency_key) DO NOTHING
     RETURNING id`,
  )
    .bind(
      userId,
      c.get('captureTokenId') ?? null,
      source,
      idempotencyKey,
      merchant,
      card,
      destinationCard,
      amount,
      type,
      occurredAt,
      duplicateKey,
    )
    .first<{ id: string }>()

  // No row back means the UNIQUE constraint absorbed a replay. That is the
  // idempotency guarantee, enforced by the database rather than by a
  // check-then-insert race: "Get Contents of URL" timing out after the server
  // already committed is indistinguishable, on the phone, from never arriving.
  if (!inserted) {
    return c.json({ status: 'duplicate', message: 'already captured' }, 200)
  }

  const pending = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM pending_captures WHERE user_id = ? AND status = 'pending'`,
  )
    .bind(userId)
    .first<{ n: number }>()
  const waiting = Number(pending?.n ?? 1)

  // Short and human-readable on purpose: the shortcut pipes this straight into
  // a notification, which is how the user learns the capture worked at all.
  const name = merchant || 'Unnamed'
  return c.json(
    {
      status: 'pending',
      id: inserted.id,
      message: `${name} ${money(amount)} — ${waiting} to review`,
    },
    201,
  )
})
