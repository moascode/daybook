import { test, expect } from '@playwright/test'

// FEAT-071 — non-GET /api requests need the app's own Origin; writes with a body
// must be JSON. /api/capture/* is exempt from the Origin check only.

async function signedIn(page: import('@playwright/test').Page) {
  const user = { username: `e2e_ri_${Date.now()}`, password: 'test-password-ok' }
  expect((await page.request.post('/api/auth/signup', { data: user, headers: { Origin: appOrigin() } })).status()).toBe(201)
}
const appOrigin = () => `http://localhost:${process.env.E2E_PORT || '5173'}`
const ok = () => ({ Origin: appOrigin() })

test('foreign Origin is 403 JSON, own Origin succeeds, missing Origin is 403', async ({ page }) => {
  await signedIn(page)
  const body = { name: 'ri-acct', type: 'cash', balance: 0 }
  const foreign = await page.request.post('/api/accounts', { data: body, headers: { Origin: 'https://evil.example' } })
  expect(foreign.status()).toBe(403)
  expect(await foreign.json()).toHaveProperty('error')
  const none = await page.request.post('/api/accounts', { data: body, headers: { Origin: '' } })
  expect(none.status()).toBe(403)
  expect((await page.request.post('/api/accounts', { data: body, headers: ok() })).status()).not.toBe(403)
})

test('text/plain and form bodies are 415; bodyless DELETE from own origin is not blocked', async ({ page }) => {
  await signedIn(page)
  for (const method of ['post', 'put', 'patch'] as const) {
    const r = await page.request[method]('/api/accounts', { data: 'x=1', headers: { ...ok(), 'Content-Type': 'text/plain' } })
    expect(r.status()).toBe(415)
  }
  const form = await page.request.post('/api/accounts', { form: { a: '1' }, headers: ok() })
  expect(form.status()).toBe(415)
  const del = await page.request.delete('/api/accounts/nonexistent', { headers: ok() })
  expect(del.status()).toBe(204)
})

test('/api/capture is exempt from the Origin check', async ({ page }) => {
  const r = await page.request.post('/api/capture/transaction', { data: {}, headers: { Origin: '' } })
  // Reaches the bearer-token guard (401), not the Origin gate (403).
  expect(r.status()).toBe(401)
})
