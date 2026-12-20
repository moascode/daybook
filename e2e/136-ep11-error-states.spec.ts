/**
 * EP-11 batch 7 — BUG-036: a failed transactions load says so instead of leaving
 * the old list and totals looking current (CLAUDE.md rule 10).
 */

import { test, expect } from '@playwright/test'
import { newAppPage, businessToday } from './helpers'

test('BUG-036: a failed filter load shows an error with Retry, and Retry clears it', async ({ browser }) => {
  const page = await newAppPage(browser)
  const acct = (await (await page.request.post('/api/accounts', { data: { name: 'Main', type: 'bank', openingBalance: 0 } })).json()) as { id: string }
  await page.request.post('/api/transactions', {
    data: { accountId: acct.id, date: businessToday(), merchant: 'Kopitiam', amount: 9, type: 'expense', tag: '[]' },
  })

  await page.goto('/wallet')
  await expect(page.getByText('Kopitiam', { exact: true }).first()).toBeVisible()
  await expect(page.getByTestId('transactions-load-error')).toHaveCount(0)

  // The server is unreachable for the list from here on.
  await page.route('**/api/transactions?**', (route) => route.abort('connectionrefused'))
  await page.getByLabel('Search transactions').fill('kopi')

  const alert = page.getByTestId('transactions-load-error')
  await expect(alert).toBeVisible()
  await expect(alert).toContainText("Couldn't reach Daybook")
  await expect(alert).toContainText('may be out of date')
  // A read never claims "nothing was saved".
  await expect(alert).not.toContainText('saved')

  await page.unroute('**/api/transactions?**')
  await alert.getByRole('button', { name: 'Retry' }).click()
  await expect(alert).toHaveCount(0)
  await expect(page.getByText('Kopitiam', { exact: true }).first()).toBeVisible()
  await page.context().close()
})
