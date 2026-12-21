/**
 * FEAT-077 — auth_events audit log (design §3.8). Login and capture-token minting
 * each write one row (user, type, device label, country); a 12-month purge keeps
 * an 11-month row and drops a 13-month one; a user reads only their own events.
 * Ageing goes through the DAYBOOK_TEST-gated hooks (one clock, testing.md).
 */
import { test, expect, type Page } from '@playwright/test'
import { newAppPage } from './helpers'

interface Ev { type: string; device: string | null; country: string | null; created_at: number }

async function events(page: Page): Promise<Ev[]> {
  return (await page.request.get('/api/auth/events')).json()
}

test('login and capture-token minting each write one row, without secrets', async ({ browser }) => {
  const page = await newAppPage(browser)
  let evs = await events(page)
  expect(evs.filter((e) => e.type === 'login')).toHaveLength(1)
  expect(evs[0].device).toMatch(/ on /)

  const mint = await page.request.post('/api/capture-tokens', { data: { label: 'audit phone' } })
  const { token } = (await mint.json()) as { token: string }
  evs = await events(page)
  expect(evs.filter((e) => e.type === 'capture_token_minted')).toHaveLength(1)
  const raw = JSON.stringify(evs)
  expect(raw).not.toContain(token)
  expect(Object.keys(evs[0]).sort()).toEqual(['country', 'created_at', 'device', 'id', 'type'])
  await page.context().close()
})

test('the purge drops a 13-month row and keeps an 11-month one', async ({ browser }) => {
  const page = await newAppPage(browser)
  await page.request.post('/api/test/auth-event', { data: { days: 396 } }) // ~13 months
  await page.request.post('/api/test/auth-event', { data: { days: 335 } }) // ~11 months
  expect((await events(page)).length).toBe(3)
  expect((await page.request.post('/api/test/purge-auth-events')).status()).toBe(200)
  const left = await events(page)
  expect(left).toHaveLength(2)
  expect(left.some((e) => Date.now() - e.created_at > 365 * 86_400_000)).toBe(false)
  await page.context().close()
})

test("a user cannot read another user's events, and anonymous gets 401", async ({ browser }) => {
  const a = await newAppPage(browser)
  const b = await newAppPage(browser)
  await a.request.post('/api/test/auth-event', { data: { days: 1 } })
  expect((await events(a)).some((e) => e.device === 'aged')).toBe(true)
  expect((await events(b)).some((e) => e.device === 'aged')).toBe(false)
  const anon = await browser.newContext()
  expect((await anon.request.get('/api/auth/events')).status()).toBe(401)
  await anon.close()
  await a.context().close()
  await b.context().close()
})
