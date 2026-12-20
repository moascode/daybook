/**
 * EP-11 batch 5: phone layout (375px).
 *   BUG-034: page actions (Add recurring, Add Budget) stay reachable on a phone.
 *   BUG-035: budget rows and Week rhythm fit the screen; the FAB stands down while a dialog is open.
 *   BUG-033: the bulk action bar sits inside the viewport on a long list.
 */

import { test, expect } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { businessDatePlus, waitForApp } from './helpers'

const API = '/api'

async function phonePage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const page = await ctx.newPage()
  await page.request.post(`${API}/auth/signup`, { data: { username: `e2e_phone_${Date.now()}`, password: 'test-password' } })
  return page
}

async function seedSpend(page: Page, n: number): Promise<void> {
  const acct = (await (await page.request.post(`${API}/accounts`, { data: { name: 'Main', type: 'bank', openingBalance: 0 } })).json()) as { id: string }
  const cats = (await (await page.request.get(`${API}/categories`)).json()) as { id: string; name: string }[]
  const food = cats.find((c) => c.name === 'Bills & Utilities')!.id
  await page.request.post(`${API}/budgets`, { data: { categoryId: food, limitAmount: 1500 } })
  for (let i = 0; i < n; i++) {
    await page.request.post(`${API}/transactions`, {
      data: { accountId: acct.id, categoryId: food, date: businessDatePlus(-(i % 6)), merchant: `Shop ${i}`, amount: 1200 + i, type: 'expense', tag: '[]' },
    })
  }
}

/** True when nothing inside `main` extends past the right edge of the screen. */
async function fitsWidth(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
}

test('BUG-034: page actions are reachable on a phone', async ({ browser }) => {
  const page = await phonePage(browser)
  await page.goto('/wallet/recurring')
  await waitForApp(page)
  await expect(page.getByRole('button', { name: 'Add recurring' })).toBeVisible()
  await page.goto('/wallet/budgets')
  await expect(page.getByRole('button', { name: 'Add Budget' })).toBeVisible()
  await page.context().close()
})

test('BUG-035: budget rows and Week rhythm fit; the FAB hides behind a dialog', async ({ browser }) => {
  const page = await phonePage(browser)
  await seedSpend(page, 7)

  await page.goto('/wallet/budgets')
  await waitForApp(page)
  const row = page.getByTestId('budget-row').first()
  await expect(row).toBeVisible()
  expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const edit = row.getByRole('button', { name: /^Edit .* budget$/ })
  await edit.scrollIntoViewIfNeeded()
  await expect(edit).toBeInViewport({ ratio: 1 })
  expect(await fitsWidth(page)).toBe(true)

  await edit.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByTestId('fab-quick-add')).toBeHidden()

  await page.goto('/wallet/dashboard')
  await expect(page.getByTestId('week-rhythm')).toBeVisible()
  expect(await fitsWidth(page)).toBe(true)
  await page.context().close()
})

test('BUG-033: the bulk bar is on screen on a long list', async ({ browser }) => {
  const page = await phonePage(browser)
  await seedSpend(page, 16)
  await page.goto('/wallet')
  await waitForApp(page)
  await page.getByRole('checkbox', { name: 'Select Shop 0' }).click()
  await expect(page.getByTestId('bulk-action-bar')).toBeInViewport()
  // Still pinned to the screen after scrolling to the end of the list.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect(page.getByTestId('bulk-action-bar')).toBeInViewport()
  await page.context().close()
})
