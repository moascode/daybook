import { test, expect } from '@playwright/test'
import { newAppPage, businessToday } from './helpers'

/**
 * Category trends drill-down: spend per month, broken down by tag.
 * Food: two months ago 100 (tags a + b), last month 60 (tag a) and 40 (none).
 */
function ym(back: number): string {
  const [y, m] = businessToday().split('-').map(Number)
  const d = new Date(y, m - 1 - back, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const money = (n: number) => new Intl.NumberFormat('ms-MY', { style: 'currency', currency: 'MYR', minimumFractionDigits: 2 }).format(n)

test('151 — category drill-down shows monthly spend and tags', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet/reports')
  const account = await (await page.request.post('/api/accounts', { data: { name: 'Drill', type: 'bank', openingBalance: 0 } })).json() as { id: string }
  const categories = await (await page.request.get('/api/categories')).json() as { id: string; name: string }[]
  const categoryId = categories.find((c) => c.name === 'Food & Drink')!.id

  const add = async (back: number, amount: number, tags: string[]) => {
    const res = await page.request.post('/api/transactions', {
      data: { accountId: account.id, type: 'expense', amount, date: `${ym(back)}-10`, merchant: 'Shop', categoryId, tag: JSON.stringify(tags) },
    })
    expect(res.ok()).toBeTruthy()
  }
  await add(4, 10, [])
  await add(2, 100, ['a', 'b'])
  await add(1, 60, ['a'])
  await add(1, 40, [])
  await page.goto('/wallet/reports')

  await page.getByTestId('category-trend-row').filter({ hasText: 'Food & Drink' }).getByRole('button', { name: 'Food & Drink' }).click()
  const panel = page.getByTestId('category-drilldown')
  const month = (back: number) => panel.locator(`[data-testid="drill-month"][data-month="${ym(back)}"]`)
  const tag = (name: string) => panel.getByTestId('drill-tag').filter({ has: page.getByText(name, { exact: true }) })
  await expect(month(2)).toContainText(money(100))
  await expect(month(1)).toContainText(money(100))
  await expect(tag('a')).toContainText(money(160))

  await month(1).click()
  await expect(tag('Untagged')).toContainText(money(40))
  await expect(tag('Untagged')).toContainText('40%')
  await expect(panel.getByTestId('drill-tag')).toHaveCount(2)

  await tag('Untagged').click()
  await expect(panel.getByTestId('drill-summary')).toContainText(`Untagged: ${money(50)}`)

  await panel.getByRole('link', { name: 'View these transactions' }).click()
  await expect(page).toHaveURL(new RegExp(`category=${categoryId}&dateFrom=${ym(1)}-01`))

  await page.context().close()
})
