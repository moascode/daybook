import { test, expect } from '@playwright/test'

// BUG-001 — login is rate limited per IP (limit 10 / 60 s, LOGIN_LIMITER).
// Each test sends its own CF-Connecting-IP (Cloudflare sets it in production;
// locally the client may) so it neither consumes nor shares another spec's budget.

const LIMIT = 10
let seq = 0
// Origin is repeated: per-context headers replace the config-level ones (FEAT-071).
const ipHeader = () => ({ Origin: `http://localhost:${process.env.E2E_PORT || '5173'}`, 'CF-Connecting-IP': `10.132.${Date.now() % 250}.${++seq % 250}` })

test('login over the limit returns 429 and the form says so', async ({ page }) => {
  const headers = ipHeader()
  await page.context().setExtraHTTPHeaders(headers)
  const bad = { username: `e2e_rl_${Date.now()}`, password: 'wrong-password-xx' }
  for (let i = 0; i < LIMIT; i++) {
    const r = await page.request.post('/api/auth/login', { data: bad })
    expect(r.status()).toBe(401)
  }
  const over = await page.request.post('/api/auth/login', { data: bad })
  expect(over.status()).toBe(429)
  expect(over.headers()['retry-after']).toBe('60')

  await page.goto('/')
  await page.getByLabel('Username').fill(bad.username)
  await page.getByLabel('Password', { exact: true }).fill(bad.password)
  await page.getByRole('button', { name: /sign in/i }).click()
  await expect(page.getByText(/too many attempts/i)).toBeVisible()
})

test('a correct login within the limit succeeds, and other IPs and routes are unaffected', async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: ipHeader() })
  const page = await ctx.newPage()
  const user = { username: `e2e_rl_ok_${Date.now()}`, password: 'test-password-ok' }
  expect((await page.request.post('/api/auth/signup', { data: user })).status()).toBe(201)
  expect((await page.request.post('/api/auth/login', { data: { ...user, password: 'nope-nope-nope' } })).status()).toBe(401)
  expect((await page.request.post('/api/auth/login', { data: user })).status()).toBe(200)
  // Authenticated traffic is not metered.
  for (let i = 0; i < LIMIT + 3; i++) {
    expect((await page.request.get('/api/auth/me')).status()).toBe(200)
  }
  await ctx.close()
})
