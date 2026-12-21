import { test, expect } from '@playwright/test'
import { newAppPage } from './helpers'

// FEAT-073 — the Cloudflare Access session expiring must not fail silently.
// The harness has no Access, so the SPA→Worker fetch is intercepted in-browser.

const banner = (page: import('@playwright/test').Page) => page.getByTestId('access-expired-banner')

test('an Access HTML login page in place of JSON shows the reload banner', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet')
  await page.route('**/api/accounts', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<html>Cloudflare Access login</html>' }),
  )
  await page.reload()
  await expect(banner(page)).toBeVisible()
  await expect(banner(page).getByRole('button', { name: 'Reload and sign in' })).toBeVisible()
  await expect(page.getByText('Database Error')).toHaveCount(0)
})

test('an opaque network failure while online, with the probe bounced, shows the banner', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet')
  await page.route('**/api/accounts', (route) => route.abort('failed'))
  await page.route('**/api/health', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<html>login</html>' }),
  )
  await page.reload()
  await expect(banner(page)).toBeVisible()
})

test('a plain connection failure shows no Access prompt', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet')
  await page.route('**/api/accounts', (route) => route.abort('failed'))
  await page.reload()
  await page.waitForTimeout(1000)
  await expect(banner(page)).toHaveCount(0)
})

test('an ordinary JSON 401 is not mistaken for Access expiry', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet')
  await page.route('**/api/accounts', (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"Unauthorized"}' }),
  )
  await page.reload()
  await expect(banner(page)).toHaveCount(0)
})

test('the banner fits at phone width', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet')
  await page.setViewportSize({ width: 375, height: 700 })
  await page.route('**/api/accounts', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<html></html>' }),
  )
  await page.reload()
  await expect(banner(page)).toBeVisible()
  expect((await banner(page).boundingBox())!.width).toBeLessThanOrEqual(375)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/access.png` })
})
