import { test, expect } from '@playwright/test'

// BUG-016 — re-submitting another user's push endpoint must not take it over.

const API = '/api'

test('push subscribe cannot reassign another user\'s endpoint', async ({ browser }) => {
  const ts = Date.now()
  const endpoint = `https://push.example.test/send/${ts}`
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  const a = await ctxA.newPage()
  const b = await ctxB.newPage()
  const owns = async (page: typeof a) =>
    (await page.request.get(`${API}/notifications/subscription?endpoint=${encodeURIComponent(endpoint)}`)
      .then((r) => r.json()) as { subscribed: boolean }).subscribed
  try {
    for (const [page, name] of [[a, `a_push_${ts}`], [b, `b_push_${ts}`]] as const) {
      await page.request.post(`${API}/auth/signup`, { data: { username: name, password: 'test-password' } })
    }
    const first = await a.request.post(`${API}/notifications/subscribe`, {
      data: { endpoint, keys: { p256dh: 'k1', auth: 'a1' } },
    })
    expect(first.status()).toBe(201)

    const steal = await b.request.post(`${API}/notifications/subscribe`, {
      data: { endpoint, keys: { p256dh: 'evil', auth: 'evil' } },
    })
    expect(steal.status()).toBe(409)
    expect(await owns(a)).toBe(true)
    expect(await owns(b)).toBe(false)

    // The owner re-submitting still succeeds.
    const again = await a.request.post(`${API}/notifications/subscribe`, {
      data: { endpoint, keys: { p256dh: 'k2', auth: 'a2' } },
    })
    expect(again.status()).toBe(201)
    expect(await owns(a)).toBe(true)
  } finally {
    await ctxA.close()
    await ctxB.close()
  }
})
