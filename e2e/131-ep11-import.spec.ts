/**
 * 131 — CSV import shapes from EP-11's user tests.
 *   BUG-026: separate Debit and Credit columns.
 *   BUG-027: card statements list charges as positive; "CR" marks money in.
 *   BUG-039: a preamble above the header, a Total line, an impossible date and
 *            a Failed status row must not come in ticked.
 */

import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { newAppPage, navigateToImportCsv } from './helpers'

const API = '/api'

interface Txn { merchant: string; type: string; amount: number }

async function loadCsv(page: Page, csv: string) {
  await navigateToImportCsv(page)
  await page.evaluate(async (content) => {
    await window.__testCsvFileSelect(new File([content], 'statement.csv', { type: 'text/csv' }))
  }, csv)
}

async function reviewAndImport(page: Page) {
  await page.getByRole('button', { name: 'Review rows' }).click()
  await expect(page.getByRole('heading', { name: 'Review transactions' })).toBeVisible({ timeout: 10_000 })
}

async function confirmImport(page: Page) {
  await page.getByTestId('import-confirm-btn').click()
  await page.getByTestId('import-final-confirm-btn').click()
  await expect(page.getByText('Import Complete')).toBeVisible({ timeout: 10_000 })
}

async function txns(page: Page): Promise<Txn[]> {
  return (await (await page.request.get(`${API}/transactions`)).json()) as Txn[]
}

test('BUG-026: Debit and Credit columns import with the right signs', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet/accounts')
  await page.request.post(`${API}/accounts`, { data: { name: 'Maybank', type: 'bank' } })
  await page.reload()

  await loadCsv(page, 'Date,Description,Debit,Credit,Balance\n2026-01-05,Grocer,50.00,,950.00\n2026-01-06,Salary,,3000.00,3950.00\n')
  await expect(page.getByLabel('Credit column')).toHaveValue('Credit')
  await expect(page.getByLabel('Amount column')).toHaveValue('Debit')
  await reviewAndImport(page)
  await confirmImport(page)

  const all = await txns(page)
  expect(all).toHaveLength(2)
  expect(all.find((t) => t.merchant.includes('Grocer'))).toMatchObject({ type: 'expense', amount: 50 })
  expect(all.find((t) => t.merchant.includes('Salary'))).toMatchObject({ type: 'income', amount: 3000 })
  await page.context().close()
})

test('BUG-027: a card statement imports charges as spending and the CR payment as money in', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet/accounts')
  await page.request.post(`${API}/accounts`, { data: { name: 'CIMB Card', type: 'card' } })
  await page.reload()

  const csv = 'Date,Description,Amount\n'
    + '2026-01-05,Shop A,120.00\n2026-01-06,Shop B,30.00\n2026-01-07,Shop C,10.00\n'
    + '2026-01-08,PAYMENT THANK YOU,-816.32 CR\n'
    + '2026-01-09,Annual fee,150.00DR\n2026-01-10,TOTAL MALAYSIA KL,80.00\n'
  await loadCsv(page, csv)
  await expect(page.getByTestId('import-invert-hint')).toBeVisible()
  await page.getByTestId('import-invert-signs').check()
  await expect(page.getByTestId('import-invert-hint')).toHaveCount(0)
  await reviewAndImport(page)
  await confirmImport(page)

  const all = await txns(page)
  // Six rows: a fuel merchant named "TOTAL ..." is not a total line.
  expect(all).toHaveLength(6)
  expect(all.find((t) => t.merchant.includes('Shop A'))).toMatchObject({ type: 'expense', amount: 120 })
  expect(all.find((t) => /annual fee/i.test(t.merchant))).toMatchObject({ type: 'expense', amount: 150 })
  expect(all.find((t) => /payment/i.test(t.merchant))).toMatchObject({ type: 'income', amount: 816.32 })
  await page.context().close()
})

test('BUG-039: preamble, total line, bad date and failed rows come in unticked with a reason', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet/accounts')
  await page.request.post(`${API}/accounts`, { data: { name: 'TNG', type: 'e-wallet' } })
  await page.reload()

  const csv = 'Touch n Go eWallet statement\nPeriod: November 2026\n'
    + 'Date,Description,Amount,Status\n'
    + '2026-11-03,Parking KLCC,-3.00,Success\n'
    + '2026-11-04,Toll Plaza,-2.50,Failed\n'
    + '31/11/2026,Kedai,-5.00,Success\n'
    + 'Total,,-10.50,\n'
  await loadCsv(page, csv)
  // The preamble is skipped: the real header row is picked up.
  await expect(page.getByLabel('Date column')).toHaveValue('Date')
  await expect(page.getByLabel('Status column')).toHaveValue('Status')
  await reviewAndImport(page)

  const reasons = page.getByTestId('csv-skip-reason')
  await expect(reasons).toHaveCount(3)
  await expect(reasons.filter({ hasText: 'Status: Failed' })).toHaveCount(1)
  await expect(reasons.filter({ hasText: 'Not a valid date' })).toHaveCount(1)
  await expect(reasons.filter({ hasText: 'total line' })).toHaveCount(1)
  await confirmImport(page)

  const all = await txns(page)
  expect(all).toHaveLength(1)
  expect(all[0].merchant).toContain('Parking')
  await page.context().close()
})
