/**
 * 148 — Bookmarks with comments: several per page (Transactions, Shared), saved to
 * the viewer's own settings, with a list to jump back to any of them.
 */

import { test, expect } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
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

async function jumpTo(page: Page, text: string) {
  await page.getByTestId('bookmarks-button').click()
  await page.getByTestId('bookmarks-list').getByRole('button').filter({ hasText: text }).click()
}

test('Transactions: bookmark survives reload, and the jump reaches a filtered-out, unloaded row', async ({ browser }) => {
  const page = await newAppPage(browser)
  const acc = await mkAccount(page.request, 'Review Bank')
  // Outside the default month and past the 20-row "Load more" cut.
  const oldId = await mkExpense(page.request, acc, 'Old kopitiam', businessDatePlus(-70))
  for (let i = 0; i < 22; i++) await mkExpense(page.request, acc, `Filler ${i}`, businessToday())

  await page.goto('/wallet?range=all')
  await expect(page.getByTestId('transaction-row')).toHaveCount(20)
  await expect(page.getByTestId('bookmarks-button')).toHaveCount(0)
  await page.getByTestId('load-more-transactions').click()
  await openTransactionRowMenu(page, 'Old kopitiam')
  await page.getByRole('menuitem', { name: 'Bookmark', exact: true }).click()
  await expect(page.getByTestId('review-bookmark')).toBeVisible()

  await page.goto('/wallet')
  await expect(page.getByTestId('transaction-row')).toHaveCount(20)
  await expect(transactionRowFor(page, 'Old kopitiam')).toHaveCount(0)
  await jumpTo(page, 'Old kopitiam')
  await expect(transactionRowFor(page, 'Old kopitiam')).toBeInViewport()
  await expect(page.getByTestId('review-bookmark')).toBeInViewport()

  // A second click still works after scrolling away.
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(page.getByTestId('review-bookmark')).not.toBeInViewport()
  await jumpTo(page, 'Old kopitiam')
  await expect(page.getByTestId('review-bookmark')).toBeInViewport()

  // A deleted row is reported, not silently ignored.
  await page.request.delete(`${API}/transactions/${oldId}`)
  await page.goto('/wallet')
  await jumpTo(page, 'Old kopitiam')
  await expect(page.getByText(/no longer exists/)).toBeVisible()
  await page.getByTestId('bookmarks-button').click()
  await page.getByTestId('bookmarks-list').getByRole('button', { name: 'Remove bookmark' }).click()
  await expect(page.getByTestId('bookmarks-button')).toHaveCount(0)
  await page.context().close()
})

test('a failed save says so and leaves no marker', async ({ browser }) => {
  const page = await newAppPage(browser)
  await mkExpense(page.request, await mkAccount(page.request, 'Fail Bank'), 'Unsaved cafe', businessToday())
  await page.goto('/wallet')
  await page.route('**/api/settings/review_bookmark_transactions', (route) =>
    route.fulfill({ status: 500, json: { error: 'bookmark exploded' } }))
  await openTransactionRowMenu(page, 'Unsaved cafe')
  await page.getByRole('menuitem', { name: 'Bookmark', exact: true }).click()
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
  // The comment box and the list both stay on a phone's screen.
  await expect(page.getByTestId('review-bookmark').getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 })
  await page.getByTestId('bookmarks-button').click()
  await expect(page.getByTestId('bookmarks-list')).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1280, height: 720 })

  // Rejecting moves it out of the default "Open" tab; the jump still finds it.
  await row.getByTestId('claim-reject').click()
  await page.getByRole('dialog').getByRole('textbox').first().fill('not mine')
  await page.getByTestId('claim-reject-confirm').click()
  await expect(row).toHaveCount(0)
  await page.reload()
  await jumpTo(page, 'Rejected dinner')
  await expect(row).toBeInViewport()
  await expect(page.getByTestId('review-bookmark')).toBeInViewport()

  // Transactions has its own bookmark, and a read-only row offers only that.
  await page.goto('/wallet')
  await expect(transactionRowFor(page, 'Open lunch')).toBeVisible()
  await expect(page.getByTestId('bookmarks-button')).toHaveCount(0)
  await openTransactionRowMenu(page, 'Open lunch')
  await expect(page.getByRole('menuitem')).toHaveCount(1)
  await page.getByRole('menuitem', { name: 'Bookmark', exact: true }).click()
  await expect(page.getByTestId('review-bookmark')).toBeVisible()

  const theirs = await (await other.get(`${API}/settings`)).json() as { key: string }[]
  expect(theirs.some((s) => s.key.startsWith('review_bookmark_'))).toBe(false)
  await otherCtx.close()
  await page.context().close()
})

test('several bookmarks each keep, edit and remove their own comment', async ({ browser }) => {
  const page = await newAppPage(browser)
  const acc = await mkAccount(page.request, 'Comment Bank')
  const legacyId = await mkExpense(page.request, acc, 'Legacy shop', businessToday())
  await mkExpense(page.request, acc, 'Second shop', businessToday())
  // The single-bookmark format carries over, without a comment.
  await page.request.put(`${API}/settings/review_bookmark_transactions`, { data: { value: `${businessToday()}|${legacyId}` } })

  await page.goto('/wallet')
  const markers = page.getByTestId('review-bookmark')
  const input = page.getByRole('textbox', { name: 'Bookmark comment' })
  await expect(markers).toHaveText(['Bookmark'])

  await openTransactionRowMenu(page, 'Second shop')
  await page.getByRole('menuitem', { name: 'Bookmark', exact: true }).click()
  await expect(input).toBeFocused()
  await input.fill('checked until this')
  await input.press('Enter')
  await expect(markers.filter({ hasText: 'checked until this' })).toBeVisible()
  await expect(markers).toHaveCount(2)

  // An already bookmarked row reopens its comment, and Escape discards the draft.
  await openTransactionRowMenu(page, 'Second shop')
  await page.getByRole('menuitem', { name: 'Edit bookmark' }).click()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('checked until this')
  await input.fill('discarded')
  await input.press('Escape')
  await expect(input).toHaveCount(0)

  // A failed save keeps what was typed.
  await page.getByRole('button', { name: 'Edit comment: checked until this' }).click()
  await input.fill('ask about this')
  await page.route('**/api/settings/review_bookmark_transactions', (route) =>
    route.fulfill({ status: 500, json: { error: 'comment exploded' } }))
  await input.press('Enter')
  await expect(page.getByText('comment exploded')).toBeVisible()
  await expect(input).toHaveValue('ask about this')
  await page.unroute('**/api/settings/review_bookmark_transactions')
  await input.press('Enter')
  await expect(input).toHaveCount(0)

  await page.reload()
  await expect(markers).toHaveCount(2)
  await page.getByTestId('bookmarks-button').click()
  await expect(page.getByTestId('bookmarks-list')).toContainText('ask about this')
  await expect(page.getByTestId('bookmarks-list')).toContainText('Second shop')
  await page.keyboard.press('Escape')

  const second = markers.filter({ hasText: 'ask about this' })
  await second.getByRole('button', { name: 'Remove bookmark' }).click()
  await expect(markers).toHaveCount(1)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(second).toBeVisible()
  await page.context().close()
})
