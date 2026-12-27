/**
 * Wallet → Shared suggests split rules from how past expenses were split
 * (GET /rules/split-suggestions) and adds one in a click. The matching logic
 * itself is unit-tested in worker/lib/split-suggestions.test.ts.
 */

import { test, expect } from '@playwright/test'
import { newAppPage, businessToday } from './helpers'

const API = '/api'

test('a repeated past split becomes a rule in one click', async ({ browser }) => {
  const page = await newAppPage(browser, '/wallet')
  const otherCtx = await browser.newContext()
  const other = await otherCtx.newPage()
  const otherName = `srs_other_${Date.now()}`
  await other.request.post(`${API}/auth/signup`, { data: { username: otherName, password: 'test-password' } })
  const otherMe = await other.request.get(`${API}/auth/me`).then((r) => r.json()) as { user: { id: string } }
  const group = await page.request.post(`${API}/groups`, { data: { name: 'G_srs' } }).then((r) => r.json()) as { id: string }
  await page.request.post(`${API}/groups/${group.id}/invites`, { data: { username: otherName } })
  const invites = await other.request.get(`${API}/invites`).then((r) => r.json()) as { id: string }[]
  await other.request.post(`${API}/invites/${invites[0].id}/accept`)

  const account = await page.request.post(`${API}/accounts`, {
    data: { name: 'SRS Card', type: 'card', currency: 'MYR', color: '#1D9E75', icon: 'wallet', openingBalance: 0 },
  }).then((r) => r.json()) as { id: string }

  async function expense(merchant: string, amount: number, partnerPays?: number, categoryId?: string) {
    const txn = await page.request.post(`${API}/transactions`, {
      data: { accountId: account.id, date: businessToday(), merchant, amount, type: 'expense', tag: '[]', categoryId },
    }).then((r) => r.json()) as { id: string }
    if (partnerPays === undefined) return
    const res = await page.request.post(`${API}/transactions/${txn.id}/split`, {
      data: { recipientId: otherMe.user.id, splitMode: 'custom', shareAmounts: [amount - partnerPays, partnerPays] },
    })
    expect(res.ok()).toBe(true)
  }
  await expense('Village Grocer', 100, 40)
  await expense('Village Grocer', 50, 20)
  await expense('Village Grocer', 10, 4)
  await expense('Village Grocer', 25)
  await expense('Unifi', 80, 40)
  for (const amount of [30, 60, 90]) await expense('Aeon', amount, amount / 2)
  // Already has a rule: the split joins it, since a second rule would never win.
  await page.request.post(`${API}/rules`, { data: { name: 'Aeon tag', matchMerchant: 'Aeon', addTags: ['shop'] } })

  await page.goto('/wallet/shared')
  const card = page.getByTestId('split-rules')
  const rows = card.getByTestId('split-suggestion-row')
  await expect(rows).toHaveCount(2)
  const grocer = rows.filter({ hasText: 'Village Grocer' })
  await expect(grocer).toContainText(`${otherName} paid 40% on 3 of 4 expenses`)

  // A failed add says so and keeps the suggestion.
  await page.route('**/api/rules', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { error: 'add exploded' } }) : route.fallback())
  await grocer.getByTestId('split-suggestion-add').click()
  await expect(page.getByText('add exploded')).toBeVisible()
  await expect(rows).toHaveCount(2)
  await page.unroute('**/api/rules')

  await grocer.getByTestId('split-suggestion-add').click()
  await expect(rows).toHaveCount(1)
  await rows.getByTestId('split-suggestion-add').click()
  await expect(card.getByTestId('split-suggestions')).toHaveCount(0)

  await page.reload()
  const ruleRows = card.getByTestId('split-rule-row')
  await expect(ruleRows).toHaveCount(2)
  await expect(ruleRows.filter({ hasText: 'Village Grocer' })).toContainText(`${otherName} pays 40%`)
  await expect(ruleRows.filter({ hasText: 'Aeon tag' })).toContainText(`${otherName} pays 50%`)
  await expect(card.getByTestId('split-suggestions')).toHaveCount(0)
  const saved = await page.request.get(`${API}/rules`).then((r) => r.json()) as unknown[]
  expect(saved).toHaveLength(2)

  // One-off places in one category: no merchant repeats, but the category does.
  const dining = await page.request.post(`${API}/categories`, { data: { name: 'SRS Dining', type: 'expense' } })
    .then((r) => r.json()) as { id: string }
  for (const place of ['Nasi Kandar', 'Sushi Bar', 'Pizza Place']) await expense(place, 40, 20, dining.id)
  await page.reload()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('All SRS Dining')
  await expect(rows).toContainText(`${otherName} paid 50% on 3 of 3 expenses`)

  // Dismiss, undo, then dismiss for good: it survives a reload.
  await rows.getByTestId('split-suggestion-dismiss').click()
  await expect(rows).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(rows).toHaveCount(1)
  await rows.getByTestId('split-suggestion-dismiss').click()
  await expect(rows).toHaveCount(0)
  await page.reload()
  await expect(ruleRows).toHaveCount(2)
  await expect(card.getByTestId('split-suggestions')).toHaveCount(0)

  // A merchant split differently from its category's rule is added ahead of it.
  const catRule = await page.request.post(`${API}/rules`, {
    data: { name: 'Dining rule', matchCategoryId: dining.id, splitUserId: otherMe.user.id, splitPercent: 50 },
  }).then((r) => r.json()) as { id: string }
  for (const amount of [10, 20, 30]) await expense('Ramen House', amount, amount * 0.3, dining.id)
  await page.reload()
  await expect(rows).toHaveCount(1)
  await rows.getByTestId('split-suggestion-add').click()
  await expect(ruleRows).toHaveCount(4)
  const ordered = await page.request.get(`${API}/rules`).then((r) => r.json()) as { id: string; name: string }[]
  expect(ordered.findIndex((r) => r.name === 'Ramen House')).toBe(ordered.findIndex((r) => r.id === catRule.id) - 1)
  const foreign = await page.request.post(`${API}/rules`, { data: { name: 'x', matchMerchant: 'x', addTags: ['x'], beforeRuleId: 'nope' } })
  expect(foreign.status()).toBe(400)

  await page.route('**/api/rules/split-suggestions', (route) =>
    route.fulfill({ status: 500, json: { error: 'suggestions exploded' } }))
  await page.reload()
  await expect(card.getByRole('alert')).toContainText('suggestions exploded')

  await otherCtx.close()
  await page.context().close()
})
