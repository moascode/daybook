/**
 * EP-11 quick fixes (BUG-030, 031, 022, 019, 028).
 * One targeted spec per bug; each test seeds its own user via newAppPage.
 */

import { test, expect } from '@playwright/test'
import type { Browser } from '@playwright/test'
import { newAppPage, accountCardFor, businessToday, businessDatePlus } from './helpers'

const API = '/api'

test('BUG-030: Full ledger opens the transaction list', async ({ browser }) => {
  const page = await newAppPage(browser)
  const account = await (await page.request.post(`${API}/accounts`, { data: { name: 'Main', type: 'bank' } })).json()
  await page.request.post(`${API}/transactions`, {
    // Reports needs a complete past month before it renders Cash flow.
    data: { accountId: account.id, date: businessDatePlus(-40), merchant: 'Store', amount: 20, type: 'expense', tag: '[]' },
  })
  await page.goto('/wallet/reports')
  await page.getByTestId('cash-flow').getByRole('link', { name: /Full ledger/ }).click()
  await expect(page).toHaveURL(/\/wallet(\?|$)/)
  await expect(page.getByText('Something went wrong')).toHaveCount(0)
  await page.context().close()
})

test('BUG-031: bills due names expense rules and ignores income', async ({ browser }) => {
  const page = await newAppPage(browser)
  const account = await (await page.request.post(`${API}/accounts`, { data: { name: 'Main', type: 'bank' } })).json()
  await page.request.post(`${API}/recurring-transactions`, {
    data: { accountId: account.id, amount: 50, merchant: 'Netflix', type: 'expense', frequency: 'monthly', nextDueDate: businessDatePlus(2) },
  })
  await page.request.post(`${API}/recurring-transactions`, {
    data: { accountId: account.id, amount: 5000, merchant: 'Salary', type: 'income', frequency: 'monthly', nextDueDate: businessDatePlus(3) },
  })
  const { notifications } = await (await page.request.get(`${API}/notifications/pending`)).json()
  const bills = notifications.find((n: { kind: string }) => n.kind === 'bills')
  expect(bills.title).toBe('1 bill due soon')
  expect(bills.body).toContain('Netflix')
  expect(bills.body).not.toContain('Salary')
  await page.context().close()
})

test('BUG-022: overspent budgets show the real percentage', async ({ browser }) => {
  const page = await newAppPage(browser)
  const account = await (await page.request.post(`${API}/accounts`, { data: { name: 'Main', type: 'bank' } })).json()
  const cat = await (await page.request.post(`${API}/categories`, {
    data: { name: 'Overspent Cat', type: 'expense', icon: 'tag', color: '#378ADD' },
  })).json()
  await page.request.post(`${API}/budgets`, { data: { categoryId: cat.id, limitAmount: 100 } })
  await page.request.post(`${API}/transactions`, {
    data: { accountId: account.id, categoryId: cat.id, date: businessToday(), merchant: 'Store', amount: 161, type: 'expense', tag: '[]' },
  })
  await page.goto('/wallet/budgets')
  await expect(page.getByTestId('budgets-money-pct')).toHaveText('161%')
  await page.context().close()
})

test('BUG-019: Shared has no sample split rules card', async ({ browser }: { browser: Browser }) => {
  const page = await newAppPage(browser, '/wallet/shared')
  await page.waitForLoadState('networkidle')
  await expect(page.getByTestId('split-rule-row')).toHaveCount(0)
  await expect(page.getByText('By income · 45 / 35 / 20')).toHaveCount(0)
  await page.context().close()
})

test('BUG-028: an overpaid card shows 0% used', async ({ browser }) => {
  const page = await newAppPage(browser)
  await page.request.post(`${API}/accounts`, {
    data: { name: 'Visa', type: 'card', creditLimit: 8000, openingBalance: 500 },
  })
  await page.goto('/wallet/accounts')
  const card = accountCardFor(page, 'Visa')
  // Wait for the real balance first: while it loads, utilisation reads 0% anyway.
  await expect(card.getByTestId('account-card-balance')).toContainText('500.00')
  await expect(card.getByText(/0% of\s+RM\s*8,000\.00\s+limit/)).toBeVisible()

  await page.getByRole('button', { name: 'Add Account' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Type').selectOption('card')
  await expect(dialog.getByTestId('opening-balance-hint')).toContainText('negative')
  await page.context().close()
})
