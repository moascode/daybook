/**
 * FEAT-078 — Settings → Security: the session list, per-row revoke and Sign out
 * everywhere. Two contexts log in as one user; revoking one ends only it, and
 * every revoke leaves an auth_events row. Handles are opaque and user-scoped.
 */
import { test, expect, type Browser, type Page } from '@playwright/test'
import { waitForApp } from './helpers'

const PASSWORD = 'test-password'
let seq = 0

interface Sess { handle: string; current: boolean; device: string; sid?: string }

async function twoDevices(browser: Browser): Promise<{ a: Page; b: Page }> {
  const username = `e2e_sec_${Date.now()}_${seq++}`
  const a = await (await browser.newContext()).newPage()
  await a.request.post('/api/auth/signup', { data: { username, password: PASSWORD } })
  const b = await (await browser.newContext()).newPage()
  expect((await b.request.post('/api/auth/login', { data: { username, password: PASSWORD } })).status()).toBe(200)
  await a.goto('/settings/security')
  await waitForApp(a)
  return { a, b }
}

const eventTypes = async (p: Page) =>
  ((await (await p.request.get('/api/auth/events')).json()) as { type: string }[]).map((e) => e.type)

test('lists both sessions, marks this device, and exposes no ids or hashes', async ({ browser }) => {
  const { a, b } = await twoDevices(browser)
  await expect(a.getByTestId('session-row')).toHaveCount(2)
  await expect(a.getByText('This device')).toHaveCount(1)
  const raw = await (await a.request.get('/api/auth/sessions')).text()
  expect(raw).not.toMatch(/"sid"|[0-9a-f]{64}/)
  await a.context().close()
  await b.context().close()
})

test('revoking the other device ends it: 401, login shows, event written', async ({ browser }) => {
  const { a, b } = await twoDevices(browser)
  await b.goto('/')
  await waitForApp(b)
  await a.getByTestId('session-row').filter({ hasNotText: 'This device' }).getByRole('button', { name: 'Revoke' }).click()
  await a.getByTestId('sessions-confirm').click()
  await expect(a.getByTestId('session-row')).toHaveCount(1)
  expect((await b.request.get('/api/accounts')).status()).toBe(401)
  await b.reload()
  await expect(b.getByLabel(/username/i).first()).toBeVisible({ timeout: 20_000 })
  expect(await eventTypes(a)).toContain('session_revoked')
  await a.context().close()
  await b.context().close()
})

test('revoking this device signs it out', async ({ browser }) => {
  const { a, b } = await twoDevices(browser)
  await a.getByTestId('session-row').filter({ hasText: 'This device' }).getByRole('button', { name: 'Revoke' }).click()
  await a.getByTestId('sessions-confirm').click()
  await expect(a.getByLabel(/username/i).first()).toBeVisible({ timeout: 20_000 })
  expect((await b.request.get('/api/accounts')).status()).toBe(200)
  await a.context().close()
  await b.context().close()
})

test('Sign out everywhere ends every session including this one', async ({ browser }) => {
  const { a, b } = await twoDevices(browser)
  await a.getByRole('button', { name: 'Sign out everywhere' }).click()
  await a.getByTestId('sessions-confirm').click()
  await expect(a.getByLabel(/username/i).first()).toBeVisible({ timeout: 20_000 })
  expect((await b.request.get('/api/accounts')).status()).toBe(401)
  await a.context().close()
  await b.context().close()
})

test("a handle cannot revoke another user's session; a failed revoke shows an error", async ({ browser }) => {
  const { a, b } = await twoDevices(browser)
  const other = await (await browser.newContext()).newPage()
  await other.request.post('/api/auth/signup', { data: { username: `e2e_sec_o_${Date.now()}_${seq++}`, password: PASSWORD } })
  const theirs = (await (await a.request.get('/api/auth/sessions')).json()) as Sess[]
  expect((await other.request.delete(`/api/auth/sessions/${theirs[0].handle}`)).status()).toBe(404)
  expect((await a.request.get('/api/auth/sessions')).status()).toBe(200)

  // A revoke the server rejects must say so (rule 10).
  await a.route('**/api/auth/sessions/*', (r) => (r.request().method() === 'DELETE' ? r.fulfill({ status: 500, json: { error: 'boom' } }) : r.continue()))
  await a.getByTestId('session-row').filter({ hasNotText: 'This device' }).getByRole('button', { name: 'Revoke' }).click()
  await a.getByTestId('sessions-confirm').click()
  await expect(a.getByText('boom')).toBeVisible()
  await expect(a.getByTestId('session-row')).toHaveCount(2)
  for (const p of [a, b, other]) await p.context().close()
})
