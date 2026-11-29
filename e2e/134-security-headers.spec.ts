import { test, expect, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { businessToday, signUpOnPage, waitForApp } from './helpers'

// BUG-014 — the SPA document and static assets carry a strict CSP and friends
// (public/_headers), and the app runs under it without a single violation.

const ROUTES = [
  '/wallet',
  '/wallet/accounts',
  '/wallet/dashboard',
  '/wallet/reports',
  '/wallet/budgets',
  '/wallet/import',
  '/wallet/imports',
  '/wallet/shared',
  '/tasks',
  '/tasks/all',
  '/day',
  '/settings/profile',
  '/settings/appearance',
  '/settings/sharing',
]

async function collectViolations(page: Page) {
  const seen: string[] = []
  page.on('console', (m) => {
    if (/content security policy/i.test(m.text())) seen.push(`console: ${m.text()}`)
  })
  await page.addInitScript(() => {
    ;(window as unknown as { __csp: string[] }).__csp = []
    document.addEventListener('securitypolicyviolation', (e) => {
      ;(window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`)
    })
  })
  return seen
}

test('document, deep route and assets carry the security headers', async ({ request }) => {
  for (const path of ['/', '/wallet/accounts']) {
    const res = await request.get(path)
    expect(res.status()).toBe(200)
    const h = res.headers()
    const csp = h['content-security-policy']
    for (const d of [
      "default-src 'self'",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
    ]) {
      expect(csp, path).toContain(d)
    }
    expect(h['strict-transport-security'], path).toContain('max-age=31536000')
    expect(h['cross-origin-opener-policy'], path).toBe('same-origin')
    expect(h['permissions-policy'], path).toContain('publickey-credentials-get=(self)')
    expect(h['permissions-policy'], path).toContain('camera=(self)')
  }
})

test('CSP script hash matches the inline script in the built index.html', async ({ request }) => {
  const html = readFileSync('dist/index.html', 'utf8')
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
  expect(inline).toHaveLength(1)
  const hash = `'sha256-${createHash('sha256').update(inline[0]).digest('base64')}'`
  const csp = (await request.get('/')).headers()['content-security-policy']
  expect(csp).toContain(hash)
})

for (const theme of ['light', 'dark'] as const) {
  test(`no CSP violations across the modules (${theme})`, async ({ page }) => {
    test.setTimeout(120_000)
    const consoleHits = await collectViolations(page)
    await page.addInitScript((t) => localStorage.setItem('daybook.theme', t), theme)
    await signUpOnPage(page)
    const acct = await (await page.request.post('/api/accounts', { data: { name: 'Csp Bank', type: 'cash', openingBalance: 100 } })).json()
    await page.request.post('/api/transactions', {
      data: { accountId: acct.id, date: businessToday(), merchant: 'Csp Mart', amount: 12.5, type: 'expense' },
    })
    await page.request.post('/api/tasks', { data: { content: 'csp task' } })

    for (const route of ROUTES) {
      await page.goto(route)
      await waitForApp(page)
      await page.waitForTimeout(400)
      const hits = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)
      expect(hits, `${route} (${theme})`).toEqual([])
    }
    expect(consoleHits).toEqual([])
  })
}

test('login page runs clean under the CSP', async ({ page }) => {
  const consoleHits = await collectViolations(page)
  await page.goto('/')
  await expect(page.locator('input').first()).toBeVisible({ timeout: 20_000 })
  const hits = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)
  expect(hits).toEqual([])
  expect(consoleHits).toEqual([])
})

test('the violation collector is live: an injected inline script is reported', async ({ page }) => {
  await collectViolations(page)
  await page.goto('/')
  await expect(page.locator('input').first()).toBeVisible({ timeout: 20_000 })
  await page.evaluate(() => {
    const s = document.createElement('script')
    s.textContent = 'window.__ran = 1'
    document.head.appendChild(s)
  })
  await expect.poll(() => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp.length)).toBeGreaterThan(0)
  expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined()
})
