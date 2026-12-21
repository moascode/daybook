/**
 * 147 — BUG-041: the Uncategorised filter lists only expenses and income with
 * no category. A transfer is never categorised, so it never belongs there.
 */

import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { newAppPage, businessToday, ensureFiltersOpen, selectFilterOptionByLabel, transactionRowFor } from './helpers'

const API = '/api'

async function mkAccount(p: Page, name: string): Promise<string> {
  const res = await p.request.post(`${API}/accounts`, { data: { name, type: 'bank', openingBalance: 500 } })
  expect(res.ok()).toBeTruthy()
  return (await res.json()).id
}

test('Uncategorised filter shows the uncategorised expense, not the transfer', async ({ browser }) => {
  const page = await newAppPage(browser)
  const from = await mkAccount(page, 'Checking')
  const to = await mkAccount(page, 'Rainy')
  const date = businessToday()
  const t = await page.request.post(`${API}/transactions`, {
    data: { tag: '[]', accountId: from, destinationAccountId: to, type: 'transfer', amount: 40, date, merchant: 'Move to rainy' },
  })
  expect(t.ok()).toBeTruthy()
  const e = await page.request.post(`${API}/transactions`, {
    data: { tag: '[]', accountId: from, type: 'expense', amount: 12, date, merchant: 'Mystery kiosk' },
  })
  expect(e.ok()).toBeTruthy()

  await page.goto('/wallet')
  await expect(transactionRowFor(page, 'Move to rainy')).toBeVisible()
  await ensureFiltersOpen(page)
  await selectFilterOptionByLabel(page, 'filter-category', 'Uncategorised')

  await expect(transactionRowFor(page, 'Mystery kiosk')).toBeVisible()
  await expect(transactionRowFor(page, 'Move to rainy')).toHaveCount(0)
  await page.context().close()
})
