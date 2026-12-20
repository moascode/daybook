/**
 * FEAT-080 — passkeys alongside passwords, driven through Chromium's CDP virtual
 * authenticator. UI: register on Settings -> Security, sign out, "Use a passkey"
 * with no username. API (a real assertion, then tampered): origin, UV, replay,
 * expiry, key rotation, counter regression, ownership, alert, rate limit.
 * Every context sends its own CF-Connecting-IP, so the per-IP passkey limiter
 * (10/min per route) is neither consumed nor shared across specs.
 */
import { test, expect, type Browser, type BrowserContext, type CDPSession, type Page } from '@playwright/test'
import { createHmac } from 'node:crypto'
import { waitForApp } from './helpers'

const PASSWORD = 'test-password'
const ORIGIN = `http://localhost:${process.env.E2E_PORT || '5173'}`
const COOKIE = '__Host-daybook_pk'
const DEV_SECRET = 'daybook-dev-secret-change-me'
const PREVIOUS_SECRET = 'daybook-dev-previous-secret'
let seq = 0

interface Ctx { ctx: BrowserContext; page: Page; username: string }

async function appPage(browser: Browser, path = '/settings/security'): Promise<Ctx> {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Origin: ORIGIN, 'CF-Connecting-IP': `10.143.${Date.now() % 250}.${++seq % 250}` } })
  const page = await ctx.newPage()
  const username = `e2e_pk_${Date.now()}_${seq}`
  expect((await page.request.post('/api/auth/signup', { data: { username, password: PASSWORD } })).status()).toBe(201)
  await page.goto(path)
  await waitForApp(page)
  return { ctx, page, username }
}

/** A platform-style authenticator: resident keys, UV passes. `usb` models a hardware key. */
async function addAuthenticator(page: Page, transport: 'internal' | 'usb' = 'internal'): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  })
  return { cdp, id: authenticatorId }
}

/** Register through the API with a real attestation from the virtual authenticator. */
async function rawRegister(page: Page, extra: Record<string, unknown> = {}): Promise<{ status: number; id: string }> {
  const opts = (await (await page.request.post('/api/auth/passkeys/register/options')).json()) as Record<string, unknown>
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
  const res = await page.request.post('/api/auth/passkeys/register/verify', { data: { response, ...extra } })
  return { status: res.status(), id: response.id }
}

interface Assertion { id: string; rawId: string; type: string; response: { clientDataJSON: string; authenticatorData: string; signature: string; userHandle: string | null }; clientExtensionResults: object }

/** Fetch login options (sets the challenge cookie) and sign them with the virtual authenticator. */
async function rawAssertion(page: Page): Promise<Assertion> {
  const opts = (await (await page.request.post('/api/auth/passkey/login/options')).json()) as Record<string, unknown>
  return page.evaluate(async (o) => {
    const dec = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    const enc = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const pk = o as { challenge: string }
    const cred = (await navigator.credentials.get({ publicKey: { ...pk, challenge: dec(pk.challenge) } as unknown as PublicKeyCredentialRequestOptions })) as PublicKeyCredential
    const r = cred.response as AuthenticatorAssertionResponse
    return { id: cred.id, rawId: enc(cred.rawId), type: 'public-key', response: { clientDataJSON: enc(r.clientDataJSON), authenticatorData: enc(r.authenticatorData), signature: enc(r.signature), userHandle: r.userHandle ? enc(r.userHandle) : null }, clientExtensionResults: {} }
  }, opts)
}

const verify = (page: Page, response: Assertion) => page.request.post('/api/auth/passkey/login/verify', { data: { response } })
const signedIn = async (page: Page) => (await page.request.get('/api/auth/me')).status() === 200
const signOut = (page: Page) => page.request.post('/api/auth/logout')
const eventTypes = async (p: Page) => ((await (await p.request.get('/api/auth/events')).json()) as { type: string }[]).map((e) => e.type)
const b64uJson = (s: string): Record<string, unknown> => JSON.parse(Buffer.from(s, 'base64url').toString())
const tamperClient = (a: Assertion, f: (c: Record<string, unknown>) => void): Assertion => {
  const c = b64uJson(a.response.clientDataJSON)
  f(c)
  return { ...a, response: { ...a.response, clientDataJSON: Buffer.from(JSON.stringify(c)).toString('base64url') } }
}

/** Re-seal the challenge cookie (same payload unless `patch`) under another key, as the server would. */
async function resealCookie(ctx: BrowserContext, secret: string, patch: Record<string, unknown> = {}): Promise<void> {
  const cookie = (await ctx.cookies()).find((c) => c.name === COOKIE)!
  const claims = { ...b64uJson(cookie.value.split('.')[0]), ...patch }
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  const mac = createHmac('sha256', secret).update(`daybook-passkey-challenge-v1|${payload}`).digest('base64url')
  await ctx.addCookies([{ ...cookie, value: `${payload}.${mac}` }])
}

/** A user with one registered passkey, signed out, ready to assert. */
async function userWithPasskey(browser: Browser): Promise<Ctx> {
  const u = await appPage(browser)
  await addAuthenticator(u.page)
  expect((await rawRegister(u.page)).status).toBe(201)
  await signOut(u.page)
  return u
}

test('register on the Security page, sign out, sign in with the passkey and no username', async ({ browser }) => {
  const { ctx, page } = await appPage(browser)
  await addAuthenticator(page)
  await expect(page.getByTestId('passkeys-card')).toBeVisible()
  await page.getByTestId('passkey-name').fill('Test phone')
  await page.getByTestId('passkey-add').click()
  await expect(page.getByTestId('passkey-row')).toHaveCount(1)
  await expect(page.getByTestId('passkey-row')).toContainText('Test phone')

  await signOut(page)
  await page.goto('/')
  await expect(page.getByLabel('Username')).toBeVisible()
  await page.getByRole('button', { name: 'Use a passkey' }).click()
  await waitForApp(page)
  expect(await signedIn(page)).toBe(true)

  const types = await eventTypes(page)
  expect(types).toContain('passkey_added')
  expect(types.filter((t) => t === 'login')).toHaveLength(2) // signup + passkey
  await page.goto('/settings/security')
  await expect(page.getByTestId('passkey-row')).toContainText('last used')
  await ctx.close()
})

test('the one-passkey warning shows with one and clears with two; removal works and is logged', async ({ browser }) => {
  const { ctx, page } = await appPage(browser)
  const first = await addAuthenticator(page)
  await page.getByTestId('passkey-add').click()
  await expect(page.getByTestId('passkey-row')).toHaveCount(1)
  await expect(page.getByTestId('passkey-warning')).toBeVisible()
  await expect(page.getByTestId('passkey-warning')).toContainText('hardware security key')

  // The second passkey is a hardware key: swap the authenticator so the first is not asked again.
  await first.cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: first.id })
  await addAuthenticator(page, 'usb')
  await page.getByTestId('passkey-name').fill('YubiKey')
  await page.getByTestId('passkey-add').click()
  await expect(page.getByTestId('passkey-row')).toHaveCount(2)
  await expect(page.getByTestId('passkey-warning')).toHaveCount(0)

  await page.getByTestId('passkey-row').filter({ hasText: 'YubiKey' }).getByRole('button', { name: 'Remove' }).click()
  await page.getByTestId('passkey-confirm-remove').click()
  await expect(page.getByTestId('passkey-row')).toHaveCount(1)
  await expect(page.getByTestId('passkey-warning')).toBeVisible()
  expect(await eventTypes(page)).toEqual(expect.arrayContaining(['passkey_added', 'passkey_removed']))
  await ctx.close()
})

test('adding a passkey writes an auth event and alerts the other devices only', async ({ browser }) => {
  const { ctx, page } = await appPage(browser)
  await addAuthenticator(page)
  const here = `https://push.example.test/here/${Date.now()}`
  const other = `https://push.example.test/other/${Date.now()}`
  for (const endpoint of [here, other]) {
    expect((await page.request.post('/api/notifications/subscribe', { data: { endpoint, keys: { p256dh: 'k', auth: 'a' } } })).status()).toBe(201)
  }
  expect((await rawRegister(page, { pushEndpoint: here })).status).toBe(201)
  expect(await eventTypes(page)).toContain('passkey_added')
  const log = (await (await page.request.get('/api/test/push-log')).json()) as { endpoints: string[] | null }
  expect(log.endpoints).toEqual([other])
  await ctx.close()
})

test('a signed-in challenge from the previous SESSION_SECRET still verifies (rotation)', async ({ browser }) => {
  const { ctx, page } = await userWithPasskey(browser)
  const a = await rawAssertion(page)
  await resealCookie(ctx, PREVIOUS_SECRET)
  expect((await verify(page, a)).status()).toBe(200)
  expect(await signedIn(page)).toBe(true)
  await ctx.close()
})

test('a key that is neither current nor previous is rejected', async ({ browser }) => {
  const { ctx, page } = await userWithPasskey(browser)
  const a = await rawAssertion(page)
  await resealCookie(ctx, 'some-other-secret')
  expect((await verify(page, a)).status()).toBe(400)
  expect(await signedIn(page)).toBe(false)
  await ctx.close()
})

test('a tampered origin fails with a visible error and no session', async ({ browser }) => {
  const { ctx, page } = await userWithPasskey(browser)
  const a = await rawAssertion(page)
  const res = await verify(page, tamperClient(a, (c) => { c.origin = 'https://evil.example' }))
  expect(res.status()).toBe(401)
  expect(((await res.json()) as { error: string }).error).toMatch(/could not be verified/)
  expect(await signedIn(page)).toBe(false)
  await ctx.close()
})

test('user verification false is rejected', async ({ browser }) => {
  const { ctx, page } = await userWithPasskey(browser)
  const a = await rawAssertion(page)
  const authData = Buffer.from(a.response.authenticatorData, 'base64url')
  authData[32] &= ~0x04 // clear the UV flag
  const res = await verify(page, { ...a, response: { ...a.response, authenticatorData: authData.toString('base64url') } })
  expect(res.status()).toBe(401)
  expect(await signedIn(page)).toBe(false)
  await ctx.close()
})

test('a replayed challenge fails: second use of the same assertion and cookie', async ({ browser }) => {
  const { ctx, page } = await userWithPasskey(browser)
  const a = await rawAssertion(page)
  const cookie = (await ctx.cookies()).find((c) => c.name === COOKIE)!
  expect((await verify(page, a)).status()).toBe(200)
  await signOut(page)
  await ctx.addCookies([cookie])
  expect((await verify(page, a)).status()).toBe(400) // challenge already consumed
  expect(await signedIn(page)).toBe(false)

  // Synced passkeys report 0, so the counter cannot catch a replay: the consumed
  // challenge must. Forget the count (as a synced credential would) and replay again.
  expect((await verify(page, await rawAssertion(page))).status()).toBe(200)
  await page.request.post('/api/test/passkey-counter', { data: { counter: 0 } })
  await signOut(page)
  const b = await rawAssertion(page)
  const cookieB = (await ctx.cookies()).find((c) => c.name === COOKIE)!
  expect((await verify(page, b)).status()).toBe(200)
  await page.request.post('/api/test/passkey-counter', { data: { counter: 0 } })
  await signOut(page)
  await ctx.addCookies([cookieB])
  expect((await verify(page, b)).status()).toBe(400)
  expect(await signedIn(page)).toBe(false)
  await ctx.close()
})

test('an OLD challenge and assertion cannot be replayed after a newer sign-in', async ({ browser }) => {
  const { ctx, page } = await userWithPasskey(browser)
  const a = await rawAssertion(page)
  const cookieA = (await ctx.cookies()).find((c) => c.name === COOKIE)!
  expect((await verify(page, a)).status()).toBe(200)
  await signOut(page)
  // A newer sign-in overwrites whatever "latest" memory there was.
  expect((await verify(page, await rawAssertion(page))).status()).toBe(200)
  await page.request.post('/api/test/passkey-counter', { data: { counter: 0 } }) // synced passkey: count stays 0
  await signOut(page)
  await ctx.addCookies([cookieA])
  expect((await verify(page, a)).status()).toBe(400) // consumed: refused like an expired one
  expect(await signedIn(page)).toBe(false)
  await ctx.close()
})

test('a registration challenge is single-use too', async ({ browser }) => {
  const { ctx, page } = await appPage(browser)
  await addAuthenticator(page)
  const opts = (await (await page.request.post('/api/auth/passkeys/register/options')).json()) as Record<string, unknown>
  const cookie = (await ctx.cookies()).find((c) => c.name === COOKIE)!
  // First use consumes the challenge even though the body is garbage.
  expect((await page.request.post('/api/auth/passkeys/register/verify', { data: { response: { id: 'x' } } })).status()).toBe(400)
  await ctx.addCookies([cookie])
  const res = await page.request.post('/api/auth/passkeys/register/verify', { data: { response: { id: 'x' } } })
  expect(res.status()).toBe(400)
  expect(((await res.json()) as { error: string }).error).toMatch(/expired/)
  expect(opts.challenge).toBeTruthy()
  await ctx.close()
})

test('the only way in cannot be removed: the guard is inside the DELETE', async ({ browser }) => {
  const { ctx, page } = await appPage(browser)
  const first = await addAuthenticator(page)
  const one = await rawRegister(page)
  await first.cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: first.id })
  await addAuthenticator(page, 'usb')
  const two = await rawRegister(page)
  expect([one.status, two.status]).toEqual([201, 201])
  await page.request.post('/api/test/clear-password') // passwordless: passkeys are the only way in
  const [d1, d2] = await Promise.all([page.request.delete(`/api/auth/passkeys/${one.id}`), page.request.delete(`/api/auth/passkeys/${two.id}`)])
  expect([d1.status(), d2.status()].sort()).toEqual([200, 409])
  expect(((await (await page.request.get('/api/auth/passkeys')).json()) as unknown[]).length).toBe(1)
  await ctx.close()
})

test('an expired challenge fails', async ({ browser }) => {
  const { ctx, page } = await userWithPasskey(browser)
  const a = await rawAssertion(page)
  await resealCookie(ctx, DEV_SECRET, { exp: Date.now() - 1000 })
  const res = await verify(page, a)
  expect(res.status()).toBe(400)
  expect(((await res.json()) as { error: string }).error).toMatch(/expired/)
  await ctx.close()
})

test('a missing challenge cookie fails', async ({ browser }) => {
  const { ctx, page } = await userWithPasskey(browser)
  const a = await rawAssertion(page)
  await ctx.clearCookies({ name: COOKIE })
  expect((await verify(page, a)).status()).toBe(400)
  await ctx.close()
})

test('a counter that goes backwards is rejected', async ({ browser }) => {
  const { ctx, page } = await appPage(browser)
  await addAuthenticator(page)
  expect((await rawRegister(page)).status).toBe(201)
  // Cloned authenticator: the server remembers a higher count than the device reports.
  await page.request.post('/api/test/passkey-counter', { data: { counter: 100000 } })
  await signOut(page)
  const a = await rawAssertion(page)
  const res = await verify(page, a)
  expect(res.status()).toBe(401)
  expect(await signedIn(page)).toBe(false)
  await ctx.close()
})

test('a stored counter of 0 accepts the next assertion and the count moves forward', async ({ browser }) => {
  const { ctx, page } = await appPage(browser)
  await addAuthenticator(page)
  expect((await rawRegister(page)).status).toBe(201)
  await page.request.post('/api/test/passkey-counter', { data: { counter: 0 } })
  await signOut(page)
  expect((await verify(page, await rawAssertion(page))).status()).toBe(200)
  await signOut(page)
  // Next login: the stored count is now whatever the device reported, and still moves forward.
  expect((await verify(page, await rawAssertion(page))).status()).toBe(200)
  await ctx.close()
})

test('a user can list and remove only their own passkeys', async ({ browser }) => {
  const a = await appPage(browser)
  await addAuthenticator(a.page)
  const { id } = await rawRegister(a.page)
  const b = await appPage(browser)
  expect(await (await b.page.request.get('/api/auth/passkeys')).json()).toEqual([])
  expect((await b.page.request.delete(`/api/auth/passkeys/${id}`)).status()).toBe(404)
  const mine = (await (await a.page.request.get('/api/auth/passkeys')).json()) as { id: string; public_key?: string }[]
  expect(mine.map((p) => p.id)).toEqual([id])
  expect(JSON.stringify(mine)).not.toMatch(/public_key|counter|last_challenge/)
  const anon = await a.ctx.browser()!.newContext({ extraHTTPHeaders: { Origin: ORIGIN } })
  expect((await anon.request.get('/api/auth/passkeys')).status()).toBe(401)
  expect((await anon.request.post('/api/auth/passkeys/register/options')).status()).toBe(401)
  expect((await anon.request.delete(`/api/auth/passkeys/${id}`)).status()).toBe(401)
  await anon.close()
  await a.ctx.close()
  await b.ctx.close()
})

test('an unknown credential and a login with no options first both fail', async ({ browser }) => {
  const { ctx, page } = await appPage(browser)
  await addAuthenticator(page) // never registered with the server
  await signOut(page)
  const res = await verify(page, {
    id: 'AAAA', rawId: 'AAAA', type: 'public-key', clientExtensionResults: {},
    response: { clientDataJSON: 'e30', authenticatorData: 'AA', signature: 'AA', userHandle: null },
  })
  expect(res.status()).toBe(400) // no challenge cookie yet
  await page.request.post('/api/auth/passkey/login/options')
  expect((await verify(page, { id: 'AAAA', rawId: 'AAAA', type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: 'e30', authenticatorData: 'AA', signature: 'AA', userHandle: null } })).status()).toBe(401)
  await ctx.close()
})

test('the login screen shows a visible error when the server rejects the passkey', async ({ browser }) => {
  const { ctx, page } = await userWithPasskey(browser)
  await page.route('**/api/auth/passkey/login/verify', async (route) => {
    const body = route.request().postDataJSON() as { response: Assertion }
    body.response = tamperClient(body.response, (c) => { c.origin = 'https://evil.example' })
    await route.continue({ postData: JSON.stringify(body) })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Use a passkey' }).click()
  await expect(page.getByText(/could not be verified/)).toBeVisible()
  await ctx.close()
})

test('passkey options and verify are rate limited per IP, each with its own budget', async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Origin: ORIGIN, 'CF-Connecting-IP': `10.143.${Date.now() % 250}.${++seq % 250}` } })
  const page = await ctx.newPage()
  for (let i = 0; i < 10; i++) expect((await page.request.post('/api/auth/passkey/login/options')).status()).toBe(200)
  const over = await page.request.post('/api/auth/passkey/login/options')
  expect(over.status()).toBe(429)
  expect(over.headers()['retry-after']).toBe('60')
  // verify has its own budget: not spent by the options calls.
  for (let i = 0; i < 10; i++) expect((await page.request.post('/api/auth/passkey/login/verify', { data: {} })).status()).toBe(400)
  expect((await page.request.post('/api/auth/passkey/login/verify', { data: {} })).status()).toBe(429)
  await ctx.close()
})
