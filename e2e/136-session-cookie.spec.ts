/**
 * FEAT-075 — session cookie hardening (design §3.3, §3.6).
 * Login sets `__Host-daybook_sid` with Secure, Path=/, no Domain, HttpOnly,
 * SameSite=Strict; the retired `daybook_sid` name is never set nor accepted.
 */
import { test, expect } from '@playwright/test'
import { newAppPage } from './helpers'

test('session cookie is __Host- prefixed, Strict, and the old name is dead', async ({ browser }) => {
  const page = await newAppPage(browser)
  const context = page.context()
  const cookies = await context.cookies()
  const sid = cookies.find((c) => c.name === '__Host-daybook_sid')
  expect(sid).toBeDefined()
  expect(sid).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Strict', path: '/' })
  // A host-only cookie has no leading dot on its domain.
  expect(sid!.domain.startsWith('.')).toBe(false)
  expect(cookies.some((c) => c.name === 'daybook_sid')).toBe(false)

  // Same-origin API calls carry the Strict cookie; a deep link still loads the app.
  expect((await page.request.get('/api/accounts')).status()).toBe(200)

  // Replaying the signed value under the old name must NOT authenticate.
  const old = await browser.newContext()
  await old.addCookies([{ name: 'daybook_sid', value: sid!.value, url: page.url() }])
  expect((await old.request.get('/api/accounts')).status()).toBe(401)
  await old.close()
  await context.close()
})
