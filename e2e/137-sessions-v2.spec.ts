/**
 * FEAT-076 — sessions v2 (design §3.3, §3.4). D1 stores SHA-256(id); sessions
 * expire after 7 days idle or 30 days absolute; last_seen_at is written at most
 * hourly. Wall-clock expiry is exercised by ageing the stored timestamps through
 * the DAYBOOK_TEST-gated /api/test/age-session hook (one clock, testing.md).
 */
import { createHash } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import { newAppPage } from './helpers'

interface Row { sid: string; last_seen_at: number; idle_expires_at: number; absolute_expires_at: number }

async function rows(page: Page): Promise<Row[]> {
  return (await page.request.get('/api/test/sessions')).json()
}

test('D1 holds SHA-256 of the id; the hash is not a usable cookie', async ({ browser }) => {
  const page = await newAppPage(browser)
  const cookie = (await page.context().cookies()).find((c) => c.name === '__Host-daybook_sid')!
  const [row] = await rows(page)
  const rawSid = decodeURIComponent(cookie.value).split('.')[0]
  expect(row.sid).not.toBe(rawSid)
  expect(row.sid).toBe(createHash('sha256').update(rawSid).digest('hex'))

  const other = await browser.newContext()
  for (const value of [row.sid, `${row.sid}.${cookie.value.split('.')[1] ?? ''}`]) {
    await other.addCookies([{ name: '__Host-daybook_sid', value, domain: new URL(page.url()).hostname, path: '/', secure: true }])
    expect((await other.request.get('/api/accounts')).status()).toBe(401)
  }
  await other.close()
  await page.context().close()
})

for (const field of ['idle', 'absolute'] as const) {
  test(`a session past its ${field} expiry is rejected and the login shows`, async ({ browser }) => {
    const page = await newAppPage(browser)
    expect((await page.request.get('/api/accounts')).status()).toBe(200)
    expect((await page.request.post('/api/test/age-session', { data: { field } })).status()).toBe(200)
    expect((await page.request.get('/api/accounts')).status()).toBe(401)
    await page.reload()
    await expect(page.getByLabel(/username/i).first()).toBeVisible({ timeout: 20_000 })
    await page.context().close()
  })
}

test('two requests inside an hour write last_seen_at once', async ({ browser }) => {
  const page = await newAppPage(browser)
  const [first] = await rows(page)
  await page.request.get('/api/accounts')
  await page.request.get('/api/accounts')
  expect((await rows(page))[0].last_seen_at).toBe(first.last_seen_at)

  await page.request.post('/api/test/age-session', { data: { field: 'last_seen' } })
  const [aged] = await rows(page) // this read itself touches the session
  expect(aged.last_seen_at).toBeGreaterThan(first.last_seen_at - 1)
  await page.request.get('/api/accounts')
  expect((await rows(page))[0].last_seen_at).toBe(aged.last_seen_at)
  await page.context().close()
})
