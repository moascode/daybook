/**
 * FEAT-079 — minting a capture token alerts the user's OTHER push devices (not
 * the minting one) and shows in the bell, which the push's payload feed reads.
 * The harness cannot reach a push service; DAYBOOK_TEST records the targets.
 */
import { test, expect } from '@playwright/test'
import { newAppPage } from './helpers'

test('capture token mint pushes other devices only, and lands in the bell', async ({ browser }) => {
  const page = await newAppPage(browser)
  const here = `https://push.example.test/here/${Date.now()}`
  const other = `https://push.example.test/other/${Date.now()}`
  for (const endpoint of [here, other]) {
    const r = await page.request.post('/api/notifications/subscribe', { data: { endpoint, keys: { p256dh: 'k', auth: 'a' } } })
    expect(r.status()).toBe(201)
  }

  const mint = await page.request.post('/api/capture-tokens', { data: { label: 'alert phone', pushEndpoint: here } })
  expect(mint.status()).toBe(201)

  const log = (await (await page.request.get('/api/test/push-log')).json()) as { endpoints: string[] | null }
  expect(log.endpoints).toEqual([other])

  const pending = (await (await page.request.get('/api/notifications/pending')).json()) as {
    notifications: { kind: string; url: string; body: string; attention: boolean }[]
  }
  const alert = pending.notifications.find((n) => n.kind === 'security')
  expect(alert?.url).toBe('/settings/security')
  expect(alert?.attention).toBe(true)
  expect(alert?.body).toContain('sign out everywhere')
  await page.context().close()
})

test('a user with no other devices still mints, and the bell records it', async ({ browser }) => {
  const page = await newAppPage(browser)
  const mint = await page.request.post('/api/capture-tokens', { data: { label: 'solo' } })
  expect(mint.status()).toBe(201)
  const pending = (await (await page.request.get('/api/notifications/pending')).json()) as { notifications: { kind: string }[] }
  expect(pending.notifications.some((n) => n.kind === 'security')).toBe(true)
  await page.context().close()
})
