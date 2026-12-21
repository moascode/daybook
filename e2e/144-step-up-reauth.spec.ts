/**
 * FEAT-081 — step-up re-authentication (design 3.5). `sessions.step_up_at` is set
 * at sign-in and refreshed by POST /auth/step-up/verify; the guarded routes refuse
 * with 403 `step_up_required` once it is older than five minutes. The marker is
 * aged with the DAYBOOK_TEST hook (/test/age-session {field:'step_up'}), never by
 * waiting. Every context sends its own CF-Connecting-IP so the per-IP step-up
 * limiter (10/min) is neither consumed nor shared across specs.
 */
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { waitForApp } from './helpers'

const PASSWORD = 'test-password'
const ORIGIN = `http://localhost:${process.env.E2E_PORT || '5173'}`
let seq = 0

interface Ctx { ctx: BrowserContext; page: Page }

async function appPage(browser: Browser, path = '/'): Promise<Ctx> {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Origin: ORIGIN, 'CF-Connecting-IP': `10.144.${Date.now() % 250}.${++seq % 250}` } })
  const page = await ctx.newPage()
  const username = `e2e_su_${Date.now()}_${seq}`
  expect((await page.request.post('/api/auth/signup', { data: { username, password: PASSWORD } })).status()).toBe(201)
  await page.goto(path)
  await waitForApp(page)
  return { ctx, page }
}

const age = async (page: Page) => expect((await page.request.post('/api/test/age-session', { data: { field: 'step_up' } })).status()).toBe(200)
const eventTypes = async (p: Page) => ((await (await p.request.get('/api/auth/events')).json()) as { type: string }[]).map((e) => e.type)

/** Every guarded route, called with a body valid enough to succeed when fresh. */
const GUARDED: { name: string; call: (p: Page) => Promise<{ status(): number; json(): Promise<unknown> }> }[] = [
  { name: 'add passkey', call: (p) => p.request.post('/api/auth/passkeys/register/options') },
  { name: 'add passkey (verify)', call: (p) => p.request.post('/api/auth/passkeys/register/verify', { data: {} }) },
  { name: 'remove passkey', call: (p) => p.request.delete('/api/auth/passkeys/nope') },
  { name: 'mint capture token', call: (p) => p.request.post('/api/capture-tokens', { data: { label: 'Spec' } }) },
  { name: 'set Anthropic key', call: (p) => p.request.put('/api/settings/anthropic_api_key', { data: { value: 'sk-ant-spec' } }) },
  { name: 'data export', call: (p) => p.request.get('/api/transactions/export') },
  { name: 'delete wallet account', call: (p) => p.request.delete('/api/accounts/nope') },
  { name: 'change password', call: (p) => p.request.post('/api/auth/change-password', { data: { currentPassword: PASSWORD, newPassword: 'a-much-longer-new-password' } }) },
  { name: 'sign out everywhere', call: (p) => p.request.post('/api/auth/sessions/revoke-all') },
]

const needsStepUp = async (res: { status(): number; json(): Promise<unknown> }) => {
  const body = (await res.json().catch(() => ({}))) as { code?: string; method?: string }
  return res.status() === 403 && body.code === 'step_up_required' ? body.method : null
}

test('a fresh sign-in is itself a step-up: nothing is asked for', async ({ browser }) => {
  const { ctx, page } = await appPage(browser)
  for (const g of GUARDED.slice(0, 3)) expect(await needsStepUp(await g.call(page)), g.name).toBeNull()
  expect((await page.request.post('/api/capture-tokens', { data: { label: 'Fresh' } })).status()).toBe(201)
  await ctx.close()
})

test('six minutes on, every guarded route asks for a password; the password refreshes it', async ({ browser }) => {
  const { ctx, page } = await appPage(browser)
  await age(page)
  for (const g of GUARDED) expect(await needsStepUp(await g.call(page)), g.name).toBe('password')

  // A wrong password is refused, visibly, and nothing is unlocked.
  const bad = await page.request.post('/api/auth/step-up/verify', { data: { password: 'not-my-password' } })
  expect(bad.status()).toBe(403)
  expect(((await bad.json()) as { error: string }).error).toContain('not correct')
  expect(await needsStepUp(await GUARDED[3].call(page))).toBe('password')

  expect((await page.request.post('/api/auth/step-up/verify', { data: { password: PASSWORD } })).status()).toBe(200)
  // Same session, no new login: the guarded routes now go through.
  expect((await page.request.get('/api/auth/me')).status()).toBe(200)
  expect((await GUARDED[3].call(page)).status()).toBe(201)
  expect((await GUARDED[4].call(page)).status()).toBe(200)
  expect((await GUARDED[5].call(page)).status()).toBe(200)
  expect((await page.request.delete('/api/accounts/nope')).status()).toBe(204)
  expect((await page.request.post('/api/auth/change-password', { data: { currentPassword: PASSWORD, newPassword: 'a-much-longer-new-password' } })).status()).toBe(200)

  const types = await eventTypes(page)
  expect(types).toContain('step_up')
  expect(types).toContain('step_up_failed')
  await ctx.close()
})

test("another user's step-up does not apply to me", async ({ browser }) => {
  const a = await appPage(browser)
  const b = await appPage(browser)
  await age(a.page)
  await age(b.page)
  expect((await b.page.request.post('/api/auth/step-up/verify', { data: { password: PASSWORD } })).status()).toBe(200)
  expect(await needsStepUp(await GUARDED[3].call(a.page))).toBe('password')
  expect((await GUARDED[3].call(b.page)).status()).toBe(201)
  // B's password does not unlock A either.
  expect((await a.page.request.post('/api/auth/step-up/verify', { data: { password: 'someone-elses-password' } })).status()).toBe(403)
  await a.ctx.close()
  await b.ctx.close()
})

test('with a passkey the password no longer works; only that user\'s own passkey does', async ({ browser }) => {
  const a = await appPage(browser)
  const b = await appPage(browser)
  for (const u of [a, b]) {
    const cdp = await u.ctx.newCDPSession(u.page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    })
    // Enrol through the UI path the user would take (fresh sign-in, so no prompt).
    await u.page.goto('/settings/security')
    await u.page.getByTestId('passkey-add').click()
    await expect(u.page.getByTestId('passkey-row')).toHaveCount(1)
  }

  await age(a.page)
  expect(await needsStepUp(await GUARDED[3].call(a.page))).toBe('passkey')
  const pw = await a.page.request.post('/api/auth/step-up/verify', { data: { password: PASSWORD } })
  expect(pw.status()).toBe(403)
  expect(((await pw.json()) as { error: string }).error).toContain('passkey')
  expect(await needsStepUp(await GUARDED[3].call(a.page))).toBe('passkey')

  // Drive the real ceremony through the UI: the modal appears, the passkey confirms, the action retries.
  await a.page.goto('/settings/devices')
  await a.page.getByTestId('capture-token-label').fill('After passkey')
  await a.page.getByTestId('capture-token-create').click()
  await expect(a.page.getByRole('dialog', { name: "Confirm it's you" })).toBeVisible()
  await a.page.getByTestId('step-up-passkey').click()
  await expect(a.page.getByTestId('capture-token-reveal')).toBeVisible()
  expect(await eventTypes(a.page)).toContain('step_up')

  // B's passkey cannot satisfy A's step-up (credential ownership).
  await age(a.page)
  const opts = (await (await a.page.request.post('/api/auth/step-up/options')).json()) as { challenge: string }
  const stolen = await b.page.evaluate(async () => {
    const enc = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const cred = (await navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32), rpId: 'localhost', userVerification: 'required' } })) as PublicKeyCredential
    const r = cred.response as AuthenticatorAssertionResponse
    return { id: cred.id, rawId: enc(cred.rawId), type: 'public-key', response: { clientDataJSON: enc(r.clientDataJSON), authenticatorData: enc(r.authenticatorData), signature: enc(r.signature), userHandle: null }, clientExtensionResults: {} }
  })
  expect(opts.challenge).toBeTruthy()
  expect((await a.page.request.post('/api/auth/step-up/verify', { data: { response: stolen } })).status()).toBe(401)
  expect(await needsStepUp(await GUARDED[3].call(a.page))).toBe('passkey')
  await a.ctx.close()
  await b.ctx.close()
})

test('UI: the confirm prompt shows a wrong password, then retries the action on the right one', async ({ browser }) => {
  const { ctx, page } = await appPage(browser, '/settings/devices')
  await age(page)
  await page.getByTestId('capture-token-label').fill('Prompted')
  await page.getByTestId('capture-token-create').click()
  const dialog = page.getByRole('dialog', { name: "Confirm it's you" })
  await expect(dialog).toBeVisible()

  await page.getByTestId('step-up-password').fill('wrong-password-here')
  await page.getByTestId('step-up-submit').click()
  await expect(page.getByTestId('step-up-error')).toContainText('not correct')
  await expect(dialog).toBeVisible()

  await page.getByTestId('step-up-password').fill(PASSWORD)
  await page.getByTestId('step-up-submit').click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('capture-token-reveal')).toBeVisible()
  await expect(page.getByTestId('capture-token-row')).toHaveCount(1)

  // Cancelling says so and changes nothing.
  await age(page)
  await page.getByTestId('capture-token-label').fill('Cancelled')
  await page.getByTestId('capture-token-create').click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByTestId('capture-token-error')).toContainText('nothing was changed')
  await expect(page.getByTestId('capture-token-row')).toHaveCount(1)
  await ctx.close()
})
