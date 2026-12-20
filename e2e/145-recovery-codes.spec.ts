/**
 * FEAT-082 — recovery codes and enrolment-only sessions (design 3.2, 4).
 * Ten single-use codes (SHA-256 at rest, shown once); redeeming one signed out
 * revokes every other session and yields a 10-minute session that may add a
 * passkey and nothing else (403 `enrolment_only` everywhere else); that one
 * registration trades it for a full session. Rate limited per IP, with a global
 * daily cap that alerts. Serial: the global cap counter is shared, and the cap
 * test moves it. Every context sends its own CF-Connecting-IP, so the per-IP
 * recovery limiter (10/min) is neither consumed nor shared across specs.
 */
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { waitForApp } from './helpers'

const PASSWORD = 'test-password'
const ORIGIN = `http://localhost:${process.env.E2E_PORT || '5173'}`
const CODE_RE = /^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/
let seq = 0

test.describe.configure({ mode: 'serial' })

interface Ctx { ctx: BrowserContext; page: Page; username: string }

async function newCtx(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ extraHTTPHeaders: { Origin: ORIGIN, 'CF-Connecting-IP': `10.145.${Date.now() % 250}.${++seq % 250}` } })
}

async function appPage(browser: Browser, path = '/'): Promise<Ctx> {
  const ctx = await newCtx(browser)
  const page = await ctx.newPage()
  const username = `e2e_rc_${Date.now()}_${seq}`
  expect((await page.request.post('/api/auth/signup', { data: { username, password: PASSWORD } })).status()).toBe(201)
  await page.goto(path)
  await waitForApp(page)
  return { ctx, page, username }
}

const resetCap = (page: Page, count = 0) => page.request.post('/api/test/recovery-attempts', { data: { count } })

/** A user with ten fresh codes, and the codes. */
async function userWithCodes(browser: Browser): Promise<Ctx & { codes: string[] }> {
  const u = await appPage(browser)
  const res = await u.page.request.post('/api/auth/recovery-codes')
  expect(res.status()).toBe(201)
  expect(res.headers()['cache-control']).toBe('no-store')
  return { ...u, codes: ((await res.json()) as { codes: string[] }).codes }
}

/** A signed-out context, as a person who lost every device would be. */
async function stranger(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await newCtx(browser)
  return { ctx, page: await ctx.newPage() }
}

const redeem = (page: Page, code: string) => page.request.post('/api/auth/recovery-codes/redeem', { data: { code } })

async function addAuthenticator(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  })
}

/** Register through the API with a real attestation from the virtual authenticator. */
async function rawRegister(page: Page): Promise<{ status: number; body: Record<string, unknown> }> {
  const optsRes = await page.request.post('/api/auth/passkeys/register/options')
  if (optsRes.status() !== 200) return { status: optsRes.status(), body: (await optsRes.json()) as Record<string, unknown> }
  const opts = (await optsRes.json()) as Record<string, unknown>
  const response = await page.evaluate(async (o) => {
    const dec = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    const enc = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const pk = o as { challenge: string; user: { id: string }; excludeCredentials?: { id: string }[] }
    const cred = (await navigator.credentials.create({
      publicKey: { ...pk, challenge: dec(pk.challenge), user: { ...pk.user, id: dec(pk.user.id) }, excludeCredentials: (pk.excludeCredentials ?? []).map((c) => ({ ...c, id: dec(c.id), type: 'public-key' as const })) } as unknown as PublicKeyCredentialCreationOptions,
    })) as PublicKeyCredential
    const r = cred.response as AuthenticatorAttestationResponse
    return { id: cred.id, rawId: enc(cred.rawId), type: 'public-key', response: { clientDataJSON: enc(r.clientDataJSON), attestationObject: enc(r.attestationObject), transports: r.getTransports() }, clientExtensionResults: {} }
  }, opts)
  const res = await page.request.post('/api/auth/passkeys/register/verify', { data: { response } })
  return { status: res.status(), body: (await res.json()) as Record<string, unknown> }
}

test.beforeEach(async ({ browser }) => {
  const s = await stranger(browser)
  await resetCap(s.page)
  await s.ctx.close()
})

test.afterAll(async ({ browser }) => {
  const s = await stranger(browser)
  await resetCap(s.page)
  await s.ctx.close()
})

test('generate on the Security page: ten codes shown once, saved-confirmation gates Done', async ({ browser }) => {
  const { ctx, page } = await appPage(browser, '/settings/security')
  const card = page.getByTestId('recovery-codes-card')
  await expect(card).toContainText('No recovery codes yet')
  await page.getByTestId('recovery-generate').click()

  await expect(page.getByTestId('recovery-code')).toHaveCount(10)
  const shown = await page.getByTestId('recovery-code').allTextContents()
  expect(shown).toHaveLength(10)
  for (const c of shown) expect(c).toMatch(CODE_RE)
  expect(new Set(shown).size).toBe(10)

  await expect(page.getByTestId('recovery-done')).toBeDisabled()
  await page.getByTestId('recovery-saved').check()
  await page.getByTestId('recovery-done').click()
  await expect(page.getByTestId('recovery-code')).toHaveCount(0)
  await expect(page.getByTestId('recovery-status')).toContainText('10 of 10 codes left')

  // Replacing asks first, and the old set stops working.
  await page.getByTestId('recovery-generate').click()
  await page.getByTestId('recovery-confirm').click()
  await expect(page.getByTestId('recovery-code')).toHaveCount(10)
  const second = await page.getByTestId('recovery-code').allTextContents()
  expect(second).toHaveLength(10)
  expect(second.some((c) => shown.includes(c))).toBe(false)

  // Only hashes are stored: the status route reveals counts, never codes.
  const status = await (await page.request.get('/api/auth/recovery-codes')).json()
  expect(JSON.stringify(status)).not.toMatch(CODE_RE)

  const events = ((await (await page.request.get('/api/auth/events')).json()) as { type: string }[]).map((e) => e.type)
  expect(events.filter((t) => t === 'recovery_codes_generated')).toHaveLength(2)
  await ctx.close()
})

test('regenerating needs step-up, and the old set is dead afterwards', async ({ browser }) => {
  const { ctx, page, codes } = await userWithCodes(browser)
  expect((await page.request.post('/api/test/age-session', { data: { field: 'step_up' } })).status()).toBe(200)
  const refused = await page.request.post('/api/auth/recovery-codes')
  expect(refused.status()).toBe(403)
  expect(((await refused.json()) as { code: string }).code).toBe('step_up_required')

  // Confirm with the password (this user has no passkey) and try again.
  expect((await page.request.post('/api/auth/step-up/verify', { data: { password: PASSWORD } })).status()).toBe(200)
  const again = await page.request.post('/api/auth/recovery-codes')
  expect(again.status()).toBe(201)

  const s = await stranger(browser)
  expect((await redeem(s.page, codes[0])).status()).toBe(401)
  await s.ctx.close()
  await ctx.close()
})

test('a code redeems once; a reuse, a stranger code and a malformed one all get the same refusal', async ({ browser }) => {
  const a = await userWithCodes(browser)
  const b = await userWithCodes(browser)
  const s = await stranger(browser)

  const ok = await redeem(s.page, a.codes[0])
  expect(ok.status()).toBe(200)
  const okBody = (await ok.json()) as { user: { username: string }; enrolmentOnly: boolean }
  expect(okBody.enrolmentOnly).toBe(true)
  expect(okBody.user.username).toBe(a.username) // a's code never opens b's account

  const s2 = await stranger(browser)
  const reuse = await redeem(s2.page, a.codes[0])
  const lower = await redeem(s2.page, a.codes[1].toLowerCase().replace(/-/g, ' ')) // forgiving input still works...
  expect(lower.status()).toBe(200)
  const s3 = await stranger(browser)
  const typo = await redeem(s3.page, `${a.codes[2].slice(0, -1)}${a.codes[2].endsWith('A') ? 'B' : 'A'}`)
  const garbage = await redeem(s3.page, 'not a code')
  const missing = await s3.page.request.post('/api/auth/recovery-codes/redeem', { data: {} })
  const bodies = await Promise.all([reuse, typo, garbage, missing].map(async (r) => ({ s: r.status(), j: await r.json() })))
  for (const x of bodies) expect(x).toEqual(bodies[0])
  expect(bodies[0].s).toBe(401)

  // b is untouched and still has all ten codes.
  const status = (await (await b.page.request.get('/api/auth/recovery-codes')).json()) as { remaining: number }
  expect(status.remaining).toBe(10)
  expect((await b.page.request.get('/api/auth/me')).status()).toBe(200)
  for (const x of [a, b, s, s2, s3]) await x.ctx.close()
})

test('an enrolment-only session is refused everywhere but passkey registration, then upgrades', async ({ browser }) => {
  const u = await userWithCodes(browser)
  const s = await stranger(browser)
  await addAuthenticator(s.page)
  await s.page.goto('/') // a page context, so the virtual authenticator is reachable
  expect((await redeem(s.page, u.codes[0])).status()).toBe(200)

  const me = (await (await s.page.request.get('/api/auth/me')).json()) as { enrolmentOnly: boolean }
  expect(me.enrolmentOnly).toBe(true)

  const refused: [string, string][] = [
    ['GET', '/api/accounts'], ['GET', '/api/tasks'], ['GET', '/api/settings'], ['POST', '/api/transactions'],
    ['GET', '/api/auth/passkeys'], ['DELETE', '/api/auth/passkeys/x'], ['GET', '/api/auth/sessions'], ['GET', '/api/auth/events'],
    ['POST', '/api/auth/sessions/revoke-all'], ['POST', '/api/auth/recovery-codes'], ['GET', '/api/auth/recovery-codes'],
    ['POST', '/api/capture-tokens'], ['POST', '/api/auth/change-password'], ['GET', '/api/transactions/export'],
    ['POST', '/api/auth/step-up/verify'], ['GET', '/api/test/sessions'],
  ]
  for (const [method, path] of refused) {
    const res = await s.page.request.fetch(path, { method, data: method === 'GET' ? undefined : {} })
    const body = (await res.json()) as { code?: string }
    expect(`${method} ${path} ${res.status()} ${body.code}`).toBe(`${method} ${path} 403 enrolment_only`)
  }

  // The one allowed thing works, and signs the person in properly.
  const reg = await rawRegister(s.page)
  expect(reg.status).toBe(201)
  expect(reg.body.signedIn).toBe(true)
  expect((await s.page.request.get('/api/accounts')).status()).toBe(200)
  const after = (await (await s.page.request.get('/api/auth/me')).json()) as { enrolmentOnly: boolean }
  expect(after.enrolmentOnly).toBe(false)

  const events = ((await (await s.page.request.get('/api/auth/events')).json()) as { type: string }[]).map((e) => e.type)
  expect(events).toEqual(expect.arrayContaining(['recovery_codes_generated', 'recovery_code_used', 'passkey_added', 'login']))
  const status = (await (await s.page.request.get('/api/auth/recovery-codes')).json()) as { remaining: number }
  expect(status.remaining).toBe(9)
  await s.ctx.close()
  await u.ctx.close()
})

test('an enrolment-only session is refused on EVERY route outside the allow-list', async ({ browser }) => {
  const u = await userWithCodes(browser)
  // The route list comes from the app itself (test-gated), read with the full session.
  const list = await u.page.request.get('/api/test/routes')
  expect(list.status()).toBe(200)
  const ALLOWED = new Set(['GET /api/auth/me', 'POST /api/auth/logout', 'POST /api/auth/passkeys/register/options', 'POST /api/auth/passkeys/register/verify'])
  const PUBLIC = new Set([
    'POST /api/auth/signup', 'POST /api/auth/login', 'POST /api/auth/passkey/login/options',
    'POST /api/auth/passkey/login/verify', 'POST /api/auth/recovery-codes/redeem',
  ])
  const routes = ((await list.json()) as { method: string; path: string }[]).filter(
    (r) =>
      r.path.startsWith('/api/') &&
      !/^\/api\/(test|capture)\//.test(r.path) &&
      r.path !== '/api/health' &&
      !ALLOWED.has(`${r.method} ${r.path}`) &&
      !PUBLIC.has(`${r.method} ${r.path}`),
  )
  expect(routes.length).toBeGreaterThan(50)

  const s = await stranger(browser)
  expect((await redeem(s.page, u.codes[0])).status()).toBe(200)
  const holes: string[] = []
  for (const r of routes) {
    const url = r.path.replace(/:[A-Za-z]+(\{[^}]*\})?\??/g, 'x')
    // Empty JSON body + same-origin header: a 403 comes before any handler, and a hole mutates nothing real.
    const res = await s.page.request.fetch(url, { method: r.method, data: r.method === 'GET' ? undefined : {} })
    const body = (await res.json().catch(() => null)) as { code?: string } | null
    if (res.status() !== 403 || body?.code !== 'enrolment_only') holes.push(`${r.method} ${r.path} -> ${res.status()} ${JSON.stringify(body)}`)
  }
  expect(holes, `routes reachable from an enrolment-only session:\n${holes.join('\n')}`).toEqual([])
  await s.ctx.close()
  await u.ctx.close()
})

test('redeeming ends every other session, writes the audit row and alerts', async ({ browser }) => {
  const u = await userWithCodes(browser)
  // The user's other devices: a push subscription, and a second signed-in browser.
  const endpoint = `https://push.example.test/rc/${Date.now()}`
  expect((await u.page.request.post('/api/notifications/subscribe', { data: { endpoint, keys: { p256dh: 'k', auth: 'a' } } })).status()).toBe(201)
  const second = await stranger(browser)
  expect((await second.page.request.post('/api/auth/login', { data: { username: u.username, password: PASSWORD } })).status()).toBe(200)
  expect((await second.page.request.get('/api/auth/me')).status()).toBe(200)

  const s = await stranger(browser)
  expect((await redeem(s.page, u.codes[0])).status()).toBe(200)

  expect((await u.page.request.get('/api/auth/me')).status()).toBe(401)
  expect((await second.page.request.get('/api/auth/me')).status()).toBe(401)

  const info = (await (await s.page.request.post('/api/test/recovery-session', { data: { username: u.username } })).json()) as { ttlMs: number; pushLog: string[] | null }
  expect(info.ttlMs).toBe(10 * 60 * 1000)
  expect(info.pushLog).toEqual([endpoint]) // the alert went to the user's devices

  // Audit row, read once the session is a full one (enrolment-only cannot read events).
  await addAuthenticator(s.page)
  await s.page.goto('/')
  expect((await rawRegister(s.page)).status).toBe(201)
  const events = ((await (await s.page.request.get('/api/auth/events')).json()) as { type: string }[]).map((e) => e.type)
  expect(events).toContain('recovery_code_used')
  const sessions = (await (await s.page.request.get('/api/auth/sessions')).json()) as unknown[]
  expect(sessions).toHaveLength(1)
  for (const x of [u, second, s]) await x.ctx.close()
})

test('the enrolment session expires after 10 minutes', async ({ browser }) => {
  const u = await userWithCodes(browser)
  const s = await stranger(browser)
  expect((await redeem(s.page, u.codes[0])).status()).toBe(200)
  expect((await s.page.request.get('/api/auth/me')).status()).toBe(200)
  expect((await s.page.request.post('/api/test/recovery-session', { data: { username: u.username, expire: true } })).status()).toBe(200)
  expect((await s.page.request.get('/api/auth/me')).status()).toBe(401)
  await s.ctx.close()
  await u.ctx.close()
})

test('login screen: use a code, then add a passkey and land in the app on Security', async ({ browser }) => {
  const u = await userWithCodes(browser)
  const s = await stranger(browser)
  await addAuthenticator(s.page)
  await s.page.goto('/')
  await s.page.getByTestId('use-recovery-code').click()

  // A wrong code says so; nothing else changes.
  await s.page.getByLabel('Recovery code').fill('AAAAA-AAAAA-AAAAA-AAAAA')
  await s.page.getByRole('button', { name: 'Continue' }).click()
  await expect(s.page.getByRole('alert')).toContainText('did not work')

  await s.page.getByLabel('Recovery code').fill(u.codes[0])
  await s.page.getByRole('button', { name: 'Continue' }).click()
  await expect(s.page.getByTestId('enrolment-page')).toBeVisible()
  await s.page.getByTestId('enrolment-add').click()
  await waitForApp(s.page)
  await expect(s.page).toHaveURL(/\/settings\/security/)
  await expect(s.page.getByTestId('recovery-prompt')).toBeVisible()
  await expect(s.page.getByTestId('recovery-status')).toContainText('9 of 10 codes left')
  await s.ctx.close()
  await u.ctx.close()
})

test('an expired enrolment screen says so and offers a way out', async ({ browser }) => {
  const u = await userWithCodes(browser)
  const s = await stranger(browser)
  await addAuthenticator(s.page)
  await s.page.goto('/')
  await s.page.getByTestId('use-recovery-code').click()
  await s.page.getByLabel('Recovery code').fill(u.codes[0])
  await s.page.getByRole('button', { name: 'Continue' }).click()
  await expect(s.page.getByTestId('enrolment-page')).toBeVisible()
  expect((await s.page.request.post('/api/test/recovery-session', { data: { username: u.username, expire: true } })).status()).toBe(200)
  await s.page.getByTestId('enrolment-add').click()
  await expect(s.page.getByTestId('enrolment-error')).toContainText('expired')
  await expect(s.page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await s.ctx.close()
  await u.ctx.close()
})

test('a failed sign-out says so and stays on the enrolment screen', async ({ browser }) => {
  const u = await userWithCodes(browser)
  const s = await stranger(browser)
  await s.page.goto('/')
  await s.page.getByTestId('use-recovery-code').click()
  await s.page.getByLabel('Recovery code').fill(u.codes[0])
  await s.page.getByRole('button', { name: 'Continue' }).click()
  await expect(s.page.getByTestId('enrolment-page')).toBeVisible()
  await s.page.route('**/api/auth/logout', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }))
  await s.page.getByRole('button', { name: 'Sign out' }).click()
  await expect(s.page.getByTestId('enrolment-signout-error')).toContainText('within 10 minutes')
  await expect(s.page.getByTestId('enrolment-page')).toBeVisible()
  await s.ctx.close()
  await u.ctx.close()
})

test('redemption is rate limited per IP', async ({ browser }) => {
  const s = await stranger(browser)
  for (let i = 0; i < 10; i++) expect((await redeem(s.page, 'AAAAA-AAAAA-AAAAA-AAAAA')).status()).toBe(401)
  const over = await redeem(s.page, 'AAAAA-AAAAA-AAAAA-AAAAA')
  expect(over.status()).toBe(429)
  expect(over.headers()['retry-after']).toBe('60')
  await s.ctx.close()
})

test('the global daily cap blocks every IP and alerts both users', async ({ browser }) => {
  const u = await userWithCodes(browser)
  const endpoint = `https://push.example.test/cap/${Date.now()}`
  expect((await u.page.request.post('/api/notifications/subscribe', { data: { endpoint, keys: { p256dh: 'k', auth: 'a' } } })).status()).toBe(201)

  await resetCap(u.page, 50)
  const s = await stranger(browser)
  const blocked = await redeem(s.page, u.codes[0]) // a GOOD code, from a fresh IP
  expect(blocked.status()).toBe(429)
  expect(((await blocked.json()) as { error: string }).error).toContain('paused')
  const s2 = await stranger(browser)
  expect((await redeem(s2.page, u.codes[1])).status()).toBe(429)

  // The alert fired once, for the user: audit row and push.
  const events = ((await (await u.page.request.get('/api/auth/events')).json()) as { type: string }[]).map((e) => e.type)
  expect(events.filter((t) => t === 'recovery_cap_hit')).toHaveLength(1)
  const log = (await (await u.page.request.get('/api/test/push-log')).json()) as { endpoints: string[] | null }
  expect(log.endpoints).toEqual([endpoint])

  // Back under the cap, the same code still works: blocked attempts spent nothing.
  await resetCap(u.page, 0)
  expect((await redeem(s.page, u.codes[0])).status()).toBe(200)
  for (const x of [u, s, s2]) await x.ctx.close()
})
