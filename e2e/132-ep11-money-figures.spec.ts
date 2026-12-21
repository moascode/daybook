/**
 * 132 — EP-11 money figures.
 *   BUG-021: Reports names the anchor month and never trends from a partial first month.
 *   BUG-023: two goals on one account split its balance; neither counts the same ringgit.
 *   BUG-024: a refund (income in an expense category) lowers spending, not raises income.
 *   BUG-025: a monthly bill counts once in the projection and does not mark its budget over pace.
 * BUG-020 is covered by spec 104's net-worth assertion.
 */

import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { newAppPage, businessToday } from './helpers'

const API = '/api'

async function mkAccount(p: Page, name: string, openingBalance = 0): Promise<string> {
  const res = await p.request.post(`${API}/accounts`, { data: { name, type: 'bank', openingBalance } })
  expect(res.ok()).toBeTruthy()
  return (await res.json()).id
}

async function categoryId(p: Page, name: string): Promise<string> {
  const cats = (await (await p.request.get(`${API}/categories`)).json()) as { id: string; name: string }[]
  return cats.find((c) => c.name === name)!.id
}

async function txn(p: Page, data: Record<string, unknown>) {
  const res = await p.request.post(`${API}/transactions`, { data: { tag: '[]', ...data } })
  expect(res.ok()).toBeTruthy()
}

/** 'YYYY-MM' shifted from the business month. */
function monthOffset(n: number): string {
  const [y, m] = businessToday().split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function monthName(month: string): string {
  return new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1).toLocaleDateString('en-US', { month: 'long' })
}

test('BUG-021: Reports names last month and skips a partial first month in trends', async ({ browser }) => {
  const page = await newAppPage(browser)
  const acct = await mkAccount(page, 'Main')
  // Tracking starts on the 25th of the first month: a sliver of spending.
  await txn(page, { accountId: acct, type: 'expense', amount: 10, date: `${monthOffset(-4)}-25`, merchant: 'Start' })
  for (const n of [-3, -2, -1]) {
    await txn(page, { accountId: acct, type: 'income', amount: 1000, date: `${monthOffset(n)}-05`, merchant: 'Pay' })
    await txn(page, { accountId: acct, type: 'expense', amount: 300, date: `${monthOffset(n)}-06`, merchant: 'Shop' })
  }
  await page.goto('/wallet/reports')
  await expect(page.getByTestId('savings-rate-month')).toHaveText(monthName(monthOffset(-1)))
  await expect(page.getByTestId('what-changed')).toContainText(`${monthName(monthOffset(-1))} against your 12-month average`)
  // Three equal full months: spending is flat, not "up" thousands of percent from the RM10 sliver.
  await expect(page.getByTestId('stat-spending').locator('.chip')).toHaveText(/^\+?0\.0%$/)
  await page.context().close()
})

test('BUG-023: two goals on one account split its balance in target-date order', async ({ browser }) => {
  const page = await newAppPage(browser)
  const acct = await mkAccount(page, 'Savings', 1000)
  await page.request.post(`${API}/goals`, { data: { name: 'Sooner', targetAmount: 800, accountId: acct, targetDate: '2030-01-01' } })
  await page.request.post(`${API}/goals`, { data: { name: 'Later', targetAmount: 800, accountId: acct, targetDate: '2031-01-01' } })
  await page.goto('/wallet/goals')
  const card = (name: string) => page.getByTestId('goal-card').filter({ hasText: name })
  await expect(card('Sooner').getByTestId('goal-progress')).toContainText('100%')
  await expect(card('Later').getByTestId('goal-progress')).toContainText('25%')
  await page.context().close()
})

test('BUG-024: a refund lowers spending and is not income', async ({ browser }) => {
  const page = await newAppPage(browser)
  const acct = await mkAccount(page, 'Main')
  const shopping = await categoryId(page, 'Shopping')
  const today = businessToday()
  await txn(page, { accountId: acct, type: 'expense', amount: 300, date: today, merchant: 'Shopee', categoryId: shopping })
  await txn(page, { accountId: acct, type: 'income', amount: 300, date: today, merchant: 'Shopee refund', categoryId: shopping })
  await page.request.post(`${API}/budgets`, { data: { categoryId: shopping, limitAmount: 500 } })

  await page.goto('/wallet')
  await expect(page.getByTestId('summary-income')).toHaveText(/RM\s*0\.00/)
  await expect(page.getByTestId('summary-expense')).toHaveText(/RM\s*0\.00/)

  const spending = (await (await page.request.get(`${API}/budgets/spending?month=${today.slice(0, 7)}`)).json()) as { categoryId: string; spent: number }[]
  expect(spending.find((r) => r.categoryId === shopping)?.spent ?? 0).toBe(0)

  // The form offers expense categories on income, labelled as a refund.
  await page.getByTestId('quick-add').click()
  await page.locator('[data-testid="quick-add-item"][data-action="income"]').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('option', { hasText: 'Refund · Shopping' })).toHaveCount(1)
  await page.keyboard.press('Escape')

  // The composer files "refund" under the merchant's usual expense category.
  await page.getByLabel('Add a transaction').fill('refund 50 shopee')
  await page.getByLabel('Add a transaction').press('Enter')
  await expect(page.getByTestId('composer-preview')).toContainText('Shopping')
  await page.context().close()
})

test('BUG-025: a monthly bill is projected once and does not put its budget over pace', async ({ browser }) => {
  const page = await newAppPage(browser)
  const acct = await mkAccount(page, 'Main')
  const bills = await categoryId(page, 'Bills & Utilities')
  const today = businessToday()
  const day = String(Math.min(Number(today.slice(8, 10)), 28)).padStart(2, '0')
  // Rent was paid this month (on `day`, never after today), so the rule now points at next month.
  await page.request.post(`${API}/recurring-transactions`, {
    data: { accountId: acct, amount: 1500, merchant: 'Rent', type: 'expense', categoryId: bills, frequency: 'monthly', nextDueDate: `${monthOffset(1)}-${day}` },
  })
  await txn(page, { accountId: acct, type: 'expense', amount: 1500, date: `${today.slice(0, 7)}-${day}`, merchant: 'Rent', categoryId: bills })
  await page.request.post(`${API}/budgets`, { data: { categoryId: bills, limitAmount: 1600 } })

  await page.goto('/wallet/budgets')
  await expect(page.getByTestId('budget-projected')).toHaveText(/RM\s*1,500\.00/)
  await expect(page.getByTestId('budget-row').filter({ hasText: 'Bills & Utilities' })).toContainText('On track')
  await page.context().close()
})
