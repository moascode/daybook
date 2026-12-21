/**
 * EP-11 batch 4: shared money.
 *   BUG-018: your own share of your own split is not a claim to review.
 *   BUG-038: the badge counts only open items (claims to review, counter-offers to
 *            answer, payments to confirm); the bell names who and how much; a paid
 *            debt leaves "You owe"; the Review action is labelled; Settle Up caps
 *            the amount at what is owed.
 *   BUG-037: a payment covering several categories lands in the biggest one, not
 *            in Uncategorised.
 */

import { test, expect } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { businessDatePlus } from './helpers'

const API = '/api'

async function pair(browser: Browser, tag: string) {
  const aCtx = await browser.newContext()
  const bCtx = await browser.newContext()
  const a = await aCtx.newPage()
  const b = await bCtx.newPage()
  const ts = Date.now()
  const aName = `a_${tag}_${ts}`
  const bName = `b_${tag}_${ts}`
  await a.request.post(`${API}/auth/signup`, { data: { username: aName, password: 'test-password' } })
  await b.request.post(`${API}/auth/signup`, { data: { username: bName, password: 'test-password' } })
  const idOf = async (p: Page) => ((await (await p.request.get(`${API}/auth/me`)).json()) as { user: { id: string } }).user.id
  const group = (await (await a.request.post(`${API}/groups`, { data: { name: `G_${tag}` } })).json()) as { id: string }
  await a.request.post(`${API}/groups/${group.id}/invites`, { data: { username: bName } })
  const invites = (await (await b.request.get(`${API}/invites`)).json()) as { id: string }[]
  await b.request.post(`${API}/invites/${invites[0].id}/accept`)
  const acct = async (p: Page, name: string) =>
    ((await (await p.request.post(`${API}/accounts`, { data: { name, type: 'bank', openingBalance: 0 } })).json()) as { id: string }).id
  return {
    aCtx, bCtx, a, b, aName, bName, group: group.id,
    aId: await idOf(a), bId: await idOf(b),
    aAcct: await acct(a, 'A Bank'), bAcct: await acct(b, 'B Bank'),
    close: async () => { await aCtx.close(); await bCtx.close() },
  }
}

async function categoryId(p: Page, name: string): Promise<string> {
  const cats = (await (await p.request.get(`${API}/categories`)).json()) as { id: string; name: string }[]
  return cats.find((c) => c.name === name)!.id
}

/** An expense on `p`'s account, split with `withId`. */
async function split(p: Page, accountId: string, withId: string, merchant: string, amount: number, splitMode: 'none' | 'equal', categoryId?: string) {
  const txn = (await (await p.request.post(`${API}/transactions`, {
    data: { accountId, date: businessDatePlus(-3), merchant, amount, type: 'expense', tag: '[]', categoryId },
  })).json()) as { id: string }
  const res = await p.request.post(`${API}/transactions/${txn.id}/split`, { data: { recipientId: withId, splitMode } })
  expect(res.status()).toBe(201)
}

async function bell(p: Page) {
  return ((await (await p.request.get(`${API}/notifications/pending`)).json()) as { notifications: { kind: string; title: string; body: string }[] }).notifications
}

test('BUG-018/038: badge, bell and headline count only what is open', async ({ browser }) => {
  const f = await pair(browser, 'badge')
  // A splits RM100 equally with B: A's own RM50 share must not count for A.
  await split(f.a, f.aAcct, f.bId, 'Dinner', 100, 'equal')
  // B splits RM40 fully to A: one real claim against A.
  await split(f.b, f.bAcct, f.aId, 'Taxi', 40, 'none')

  await f.a.goto('/wallet/shared')
  await expect(f.a.getByTestId('pending-claims-badge')).toHaveText('1', { timeout: 15_000 })

  // B's bell names who split and how much.
  const claims = (await bell(f.b)).find((n) => n.kind === 'claims')
  expect(claims?.body).toBe(`${f.aName} split RM50.00 with you.`)

  // B pays A the RM50 for Dinner exactly (naming the share turns netting off):
  // B's claim is now awaiting confirmation, not to review.
  const dinner = ((await (await f.b.request.get(`${API}/transactions/splits/mine?state=pending`)).json()) as { id: string; merchant: string }[])
    .find((c) => c.merchant === 'Dinner')!
  const pay = await f.b.request.post(`${API}/settlements`, {
    data: { groupId: f.group, fromUserId: f.bId, toUserId: f.aId, fromAccountId: f.bAcct, amount: 50, shareIds: [dinner.id] },
  })
  expect(pay.ok()).toBeTruthy()
  expect((await bell(f.b)).find((n) => n.kind === 'claims')).toBeUndefined()

  // A is told about the payment, with who and how much.
  const payments = (await bell(f.a)).find((n) => n.kind === 'payments')
  expect(payments?.body).toBe(`${f.bName} paid you RM50.00. Confirm it arrived.`)

  // B's headline: nothing owed any more, the payment shown as waiting.
  await f.b.goto('/wallet/shared')
  await expect(f.b.getByTestId('headline-paid-awaiting')).toContainText(/RM\s*50\.00/, { timeout: 15_000 })
  await expect(f.b.getByTestId('headline-i-owe')).toHaveText(/RM\s*0\.00/)
  // B still owes nothing to review; its own Taxi claim is held, not owed.
  await expect(f.b.getByTestId('pending-claims-badge')).toHaveCount(0)

  // A: the payment needs a labelled Review action, and the badge counts it.
  await f.a.reload()
  await expect(f.a.getByTestId('review-payment')).toHaveText('Review payment', { timeout: 15_000 })
  await expect(f.a.getByTestId('pending-claims-badge')).toHaveText('2')
  await f.close()
})

test('BUG-038: a counter-offer reaches the person who made the claim', async ({ browser }) => {
  const f = await pair(browser, 'counter')
  await split(f.a, f.aAcct, f.bId, 'Groceries run', 80, 'none')
  const mine = (await (await f.b.request.get(`${API}/transactions/splits/mine?state=pending`)).json()) as { id: string }[]
  const res = await f.b.request.post(`${API}/transactions/splits/${mine[0].id}/reject`, { data: { reason: 'I only had half', proposedAmount: 30 } })
  expect(res.ok()).toBeTruthy()

  const offer = (await bell(f.a)).find((n) => n.kind === 'counter-offers')
  expect(offer?.title).toBe(`${f.bName} made a counter-offer`)
  expect(offer?.body).toBe('RM30.00 instead of RM80.00.')
  await f.a.goto('/wallet/shared')
  await expect(f.a.getByTestId('pending-claims-badge')).toHaveText('1', { timeout: 15_000 })
  await f.close()
})

test('BUG-038/037: Settle Up caps the amount, and a mixed payment takes the biggest category', async ({ browser }) => {
  const f = await pair(browser, 'settle')
  await split(f.a, f.aAcct, f.bId, 'Electric', 60, 'none', await categoryId(f.a, 'Bills & Utilities'))
  await split(f.a, f.aAcct, f.bId, 'Mall', 20, 'none', await categoryId(f.a, 'Shopping'))

  await f.b.goto('/wallet/shared')
  await f.b.getByTestId('bal-row').filter({ hasText: f.aName }).getByRole('button', { name: 'Settle Up' }).click()
  const dialog = f.b.getByRole('dialog')
  const amount = dialog.locator('input[type="number"]')
  await expect(amount).toHaveValue('80')
  await amount.fill('900')
  await expect(amount).toHaveValue('80')
  await dialog.locator('select').selectOption('B Bank')
  await dialog.getByRole('button', { name: 'Record Settlement' }).click()
  await expect(dialog).toHaveCount(0, { timeout: 10_000 })

  const rows = (await (await f.b.request.get(`${API}/transactions`)).json()) as { merchant: string; type: string; category_id: string | null; amount: number }[]
  const leg = rows.find((t) => t.merchant === 'Settlement' && t.type === 'expense')
  expect(leg?.amount).toBe(80)
  expect(leg?.category_id).toBe(await categoryId(f.b, 'Bills & Utilities'))
  await f.close()
})
