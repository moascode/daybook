/**
 * FEAT-084 — optional expiry on capture tokens. The clock cannot be moved from
 * a browser, so DAYBOOK_TEST's /api/test/expire-capture-token back-dates the
 * stored expiry (same approach as 137-sessions-v2) instead of sleeping.
 */
import { test, expect, request as playwrightRequest } from '@playwright/test'
import { newAppPage } from './helpers'

const health = (anon: Awaited<ReturnType<typeof playwrightRequest.newContext>>, token: string) =>
  anon.get('/api/capture/health', { headers: { Authorization: `Bearer ${token}` } })

test('a token with an expiry works, then 401s as expired once it passes', async ({ browser, baseURL }) => {
  const page = await newAppPage(browser)
  const anon = await playwrightRequest.newContext({ baseURL })
  const mint = await page.request.post('/api/capture-tokens', { data: { label: 'dated', expiresInDays: 30 } })
  expect(mint.status()).toBe(201)
  const { token, id, expires_at } = await mint.json()
  expect(expires_at).toBeTruthy()
  expect((await health(anon, token)).status()).toBe(200)

  expect((await page.request.post('/api/test/expire-capture-token', { data: { id } })).status()).toBe(200)
  const res = await health(anon, token)
  expect(res.status()).toBe(401)
  expect((await res.json()).error).toMatch(/expired.*Settings/)
  await anon.dispose()
  await page.context().close()
})

test('a token with no expiry keeps working, and bad expiries are refused', async ({ browser, baseURL }) => {
  const page = await newAppPage(browser)
  const anon = await playwrightRequest.newContext({ baseURL })
  const { token, expires_at } = await (await page.request.post('/api/capture-tokens', { data: { label: 'forever' } })).json()
  expect(expires_at).toBeNull()
  expect((await health(anon, token)).status()).toBe(200)
  for (const bad of [0, 366, 1.5, 'soon']) {
    const r = await page.request.post('/api/capture-tokens', { data: { label: 'x', expiresInDays: bad } })
    expect(r.status()).toBe(400)
  }
  await anon.dispose()
  await page.context().close()
})

test('settings lets you pick an expiry and shows the expired state', async ({ browser }) => {
  const page = await newAppPage(browser)
  await page.goto('/settings/devices')
  await page.getByTestId('capture-token-label').fill('My iPhone')
  await page.getByTestId('capture-token-expiry').selectOption('30')
  await page.getByTestId('capture-token-create').click()
  const row = page.getByTestId('capture-token-row')
  await expect(row).toContainText(/Expires \d/)
  await expect(page.getByTestId('capture-token-expired')).toHaveCount(0)

  const list = await (await page.request.get('/api/capture-tokens')).json()
  await page.request.post('/api/test/expire-capture-token', { data: { id: list[0].id } })
  await page.reload()
  await expect(page.getByTestId('capture-token-expired')).toBeVisible()
  await expect(row).toContainText('Create a new token')
  await page.context().close()
})
