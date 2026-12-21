import { test, expect } from '@playwright/test'
import { newAppPage, businessToday } from './helpers'

/**
 * FEAT-108 — Reports shows the figures behind its charts: hover values, and a
 * total and peak per category for the picked period.
 *
 * Food spend, oldest → newest complete month: 400, 100, 100, 200.
 * 12m total 800, peak 400 (oldest). 3m total 400, peak 200 (newest).
 */
function ym(back: number): string {
  const [y, m] = businessToday().split('-').map(Number)
  const d = new Date(y, m - 1 - back, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const money = (n: number) => new Intl.NumberFormat('ms-MY', { style: 'currency', currency: 'MYR', minimumFractionDigits: 2 }).format(n)

test('146 — hover values, and category total and peak follow the period', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet/reports')
  const account = await (await page.request.post('/api/accounts', { data: { name: 'Values', type: 'bank', openingBalance: 0 } })).json() as { id: string }
  const categories = await (await page.request.get('/api/categories')).json() as { id: string; name: string }[]
  const categoryId = categories.find((c) => c.name === 'Food & Drink')!.id

  const rows = [400, 100, 100, 200].flatMap((amount, i) => [
    { accountId: account.id, type: 'expense', amount, date: `${ym(4 - i)}-10`, merchant: 'Groceries', categoryId },
    { accountId: account.id, type: 'income', amount: 1000, date: `${ym(4 - i)}-10`, merchant: 'Payroll' },
  ])
  expect((await page.request.post('/api/transactions/import', { data: rows })).ok()).toBeTruthy()
  await page.goto('/wallet/reports')

  const trends = page.getByTestId('category-trends')
  const food = trends.getByTestId('category-trend-row').filter({ hasText: 'Food & Drink' })
  const totalRow = trends.getByTestId('category-trend-total')
  await expect(food.getByTestId('trend-total')).toHaveText(money(800))
  await expect(food.getByTestId('trend-peak')).toContainText(money(400))
  await expect(totalRow.getByTestId('trend-total')).toHaveText(money(800))

  const tip = page.getByTestId('chart-tip')
  await page.locator(`[data-testid="ivs-hit"][data-month="${ym(1)}"]`).hover()
  await expect(tip).toContainText(`Income ${money(1000)}`)
  await expect(tip).toContainText(`Kept ${money(800)}`)
  await page.locator(`[data-testid="savings-hit"][data-month="${ym(1)}"]`).hover()
  await expect(tip).toContainText('80.0%')
  await food.locator(`[data-testid="spark-hit"][data-month="${ym(4)}"]`).hover()
  await expect(tip).toContainText(money(400))

  await page.getByRole('tab', { name: '3m' }).click()
  await expect(food.getByTestId('trend-total')).toHaveText(money(400))
  await expect(food.getByTestId('trend-peak')).toContainText(money(200))

  await page.context().close()
})
