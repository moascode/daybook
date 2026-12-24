/**
 * 148 — "Where I left off": one review bookmark per page (Transactions, Shared),
 * saved to the viewer's own settings, with a jump back to it.
 */

import { test, expect } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { newAppPage, businessToday, businessDatePlus, openTransactionRowMenu, transactionRowFor } from './helpers'

const API = '/api'

async function mkAccount(r: APIRequestContext, name: string): Promise<string> {
  const res = await r.post(`${API}/accounts`, { data: { name, type: 'bank' } })
  expect(res.ok()).toBeTruthy()
  return (await res.json()).id
}

async function mkExpense(r: APIRequestContext, accountId: string, merchant: string, date: string): Promise<string> {
  const res = await r.post(`${API}/transactions`, {
    data: { accountId, type: 'expense', amount: 10, date, merchant, tag: '[]' },
  })
  expect(res.ok()).toBeTruthy()
  return (await res.json()).id
}

test('Transactions: bookmark survives reload, and the jump reaches a filtered-out, unloaded row', async ({ browser }) => {
  const page = await newAppPage(browser)
  const acc = await mkAccount(page.request, 'Review Bank')
  // Outside the default month and past the 20-row "Load more" cut.
  const oldId = await mkExpense(page.request, acc, 'Old kopitiam', businessDatePlus(-70))
  for (let i = 0; i < 22; i++) await mkExpense(page.request, acc, `Filler ${i}`, businessToday())

  await page.goto('/wallet?range=all')
  await expect(page.getByTestId('transaction-row')).toHaveCount(20)
  await expect(page.getByTestId('jump-to-bookmark')).toHaveCount(0)
  await page.getByTestId('load-more-transactions').click()
  await openTransactionRowMenu(page, 'Old kopitiam')
  await page.getByRole('menuitem', { name: 'Left off here' }).click()
  await expect(page.getByTestId('review-bookmark')).toBeVisible()

  await page.goto('/wallet')
  await expect(page.getByTestId('transaction-row')).toHaveCount(20)
  await expect(transactionRowFor(page, 'Old kopitiam')).toHaveCount(0)
  await page.getByTestId('jump-to-bookmark').click()
  await expect(transactionRowFor(page, 'Old kopitiam')).toBeInViewport()
  await expect(page.getByTestId('review-bookmark')).toBeInViewport()

  // A second click still works after scrolling away.
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(page.getByTestId('review-bookmark')).not.toBeInViewport()
  await page.getByTestId('jump-to-bookmark').click()
  await expect(page.getByTestId('review-bookmark')).toBeInViewport()

  // A deleted row is reported, not silently ignored.
  await page.request.delete(`${API}/transactions/${oldId}`)
  await page.goto('/wallet')
  await page.getByTestId('jump-to-bookmark').click()
  await expect(page.getByText(/no longer exists/)).toBeVisible()
  await page.context().close()
})

test('a failed save says so and leaves no marker', async ({ browser }) => {
  const page = await newAppPage(browser)
  await mkExpense(page.request, await mkAccount(page.request, 'Fail Bank'), 'Unsaved cafe', businessToday())
  await page.goto('/wallet')
  await page.route('**/api/settings/review_bookmark_transactions', (route) =>
    route.fulfill({ status: 500, json: { error: 'bookmark exploded' } }))
  await openTransactionRowMenu(page, 'Unsaved cafe')
  await page.getByRole('menuitem', { name: 'Left off here' }).click()
  await expect(page.getByText('bookmark exploded')).toBeVisible()
  await expect(page.getByTestId('review-bookmark')).toHaveCount(0)
  await page.context().close()
})

test('Shared and read-only rows: each viewer keeps their own bookmark', async ({ browser }) => {
  const page = await newAppPage(browser)
  const otherCtx = await browser.newContext()
  const other = otherCtx.request
  const otherName = `rbm_${Date.now()}`
  await other.post(`${API}/auth/signup`, { data: { username: otherName, password: 'test-password' } })
  const { user: me } = await (await page.request.get(`${API}/auth/me`)).json() as { user: { id: string; username: string } }
  const group = await (await other.post(`${API}/groups`, { data: { name: 'G_rbm' } })).json() as { id: string }
  await other.post(`${API}/groups/${group.id}/invites`, { data: { username: me.username } })
  const invites = await (await page.request.get(`${API}/invites`)).json() as { id: string }[]
  await page.request.post(`${API}/invites/${invites[0].id}/accept`)

  const acc = await mkAccount(other, 'Their Bank')
  expect((await other.post(`${API}/accounts/${acc}/shares`, { data: { groupId: group.id, canWrite: false } })).ok()).toBeTruthy()
  for (const merchant of ['Rejected dinner', 'Open lunch']) {
    const txn = await mkExpense(other, acc, merchant, businessToday())
    const split = await other.post(`${API}/transactions/${txn}/split`, {
      data: { recipientId: me.id, splitMode: 'equal' },
    })
    expect(split.ok()).toBeTruthy()
  }

  await page.goto('/wallet/shared')
  const row = page.getByTestId('split-row').filter({ hasText: 'Rejected dinner' })
  // The three row icons fit their column instead of covering the amount.
  const amount = await row.getByTestId('split-row-amount').boundingBox()
  const firstIcon = await row.getByTestId('claim-approve').boundingBox()
  expect(firstIcon!.x).toBeGreaterThanOrEqual(amount!.x + amount!.width)
  await row.getByTestId('claim-bookmark').click()
  await expect(page.getByTestId('review-bookmark')).toBeVisible()

  // On a phone the icons must not squeeze the merchant name away.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => row.getByTestId('split-row-link').evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth > 60)).toBe(true)
  await page.setViewportSize({ width: 1280, height: 720 })

  // Rejecting moves it out of the default "Open" tab; the jump still finds it.
  await row.getByTestId('claim-reject').click()
  await page.getByRole('dialog').getByRole('textbox').first().fill('not mine')
  await page.getByTestId('claim-reject-confirm').click()
  await expect(row).toHaveCount(0)
  await page.reload()
  await page.getByTestId('jump-to-bookmark').click()
  await expect(row).toBeInViewport()
  await expect(page.getByTestId('review-bookmark')).toBeInViewport()

  // Transactions has its own bookmark, and a read-only row offers only that.
  await page.goto('/wallet')
  await expect(transactionRowFor(page, 'Open lunch')).toBeVisible()
  await expect(page.getByTestId('jump-to-bookmark')).toHaveCount(0)
  await openTransactionRowMenu(page, 'Open lunch')
  await expect(page.getByRole('menuitem')).toHaveCount(1)
  await page.getByRole('menuitem', { name: 'Left off here' }).click()
  await expect(page.getByTestId('review-bookmark')).toBeVisible()

  const theirs = await (await other.get(`${API}/settings`)).json() as { key: string }[]
  expect(theirs.some((s) => s.key.startsWith('review_bookmark_'))).toBe(false)
  await otherCtx.close()
  await page.context().close()
})
