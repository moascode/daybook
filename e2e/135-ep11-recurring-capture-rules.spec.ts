/**
 * EP-11 batch 6.
 *   BUG-029: resuming a rule skips the occurrences missed while paused; "Post now"
 *            refuses a bill already in the ledger unless forced.
 *   BUG-032: a negative capture is a refund that reaches the Inbox; a non-JSON body
 *            says so.
 *   BUG-040: a matching rule categorises a transaction entered by hand.
 */

import { test, expect, request as playwrightRequest } from '@playwright/test'
import type { Page } from '@playwright/test'
import { newAppPage, businessDatePlus, businessToday } from './helpers'

const API = '/api'

async function account(page: Page): Promise<string> {
  const res = await page.request.post(`${API}/accounts`, { data: { name: 'Main', type: 'bank', openingBalance: 0 } })
  return ((await res.json()) as { id: string }).id
}

async function categoryId(page: Page, name: string): Promise<string> {
  const cats = (await (await page.request.get(`${API}/categories`)).json()) as { id: string; name: string }[]
  return cats.find((c) => c.name === name)!.id
}

async function txns(page: Page, merchant: string) {
  const rows = (await (await page.request.get(`${API}/transactions?dateFrom=${businessDatePlus(-60)}&dateTo=${businessDatePlus(30)}`)).json()) as
    { merchant: string; date: string; category_id: string | null }[]
  return rows.filter((t) => t.merchant === merchant)
}

test('BUG-029: resuming a paused rule does not post the missed weeks', async ({ browser }) => {
  const page = await newAppPage(browser)
  const acct = await account(page)
  const rule = (await (await page.request.post(`${API}/recurring-transactions`, {
    data: { accountId: acct, amount: 40, merchant: 'Gym', type: 'expense', frequency: 'weekly', nextDueDate: businessDatePlus(-30) },
  })).json()) as { id: string }
  await page.request.patch(`${API}/recurring-transactions/${rule.id}`, { data: { paused: true } })

  const resumed = await page.request.patch(`${API}/recurring-transactions/${rule.id}`, { data: { paused: false } })
  expect(resumed.ok()).toBeTruthy()
  expect(((await resumed.json()) as { next_due_date: string }).next_due_date >= businessToday()).toBe(true)

  await page.request.post(`${API}/recurring-transactions/process`)
  // Due 30 days ago weekly → the next unpassed date is 5 days out, so nothing posts.
  expect(await txns(page, 'Gym')).toHaveLength(0)
  await page.context().close()
})

test('BUG-029: Post now refuses a bill that is already in the ledger, unless forced', async ({ browser }) => {
  const page = await newAppPage(browser)
  const acct = await account(page)
  const rule = (await (await page.request.post(`${API}/recurring-transactions`, {
    data: { accountId: acct, amount: 45, merchant: 'Netflix', type: 'expense', frequency: 'monthly', nextDueDate: businessDatePlus(10) },
  })).json()) as { id: string }
  // The bank import already brought it in.
  await page.request.post(`${API}/transactions`, {
    data: { accountId: acct, date: businessDatePlus(-2), merchant: 'NETFLIX.COM', amount: 45, type: 'expense', tag: '[]' },
  })

  const refused = await page.request.post(`${API}/recurring-transactions/${rule.id}/post`, { data: {} })
  expect(refused.status()).toBe(409)
  expect((await refused.json()).error).toContain('already in your ledger')
  expect(await txns(page, 'Netflix')).toHaveLength(0)

  const forced = await page.request.post(`${API}/recurring-transactions/${rule.id}/post`, { data: { force: true } })
  expect(forced.ok()).toBeTruthy()
  expect(await txns(page, 'Netflix')).toHaveLength(1)
  await page.context().close()
})

test('BUG-032: a negative capture reaches the Inbox as money in', async ({ browser, baseURL }) => {
  const page = await newAppPage(browser)
  const token = ((await (await page.request.post(`${API}/capture-tokens`, { data: { label: 'Phone' } })).json()) as { token: string }).token
  const anon = await playwrightRequest.newContext({ baseURL })
  const headers = { Authorization: `Bearer ${token}`, 'Idempotency-Key': `neg-${Date.now()}` }

  const res = await anon.post(`${API}/capture/transaction`, { headers, data: { merchant: 'Shopee', amount: '-RM 25.00' } })
  expect(res.ok()).toBeTruthy()
  const inbox = (await (await page.request.get(`${API}/captures`)).json()) as { amount: number; type: string }[]
  expect(inbox).toHaveLength(1)
  expect(inbox[0].amount).toBe(25)
  expect(inbox[0].type).toBe('income')

  const bad = await anon.post(`${API}/capture/transaction`, {
    headers: { ...headers, 'Idempotency-Key': `bad-${Date.now()}`, 'Content-Type': 'application/json' },
    data: 'not json',
  })
  expect(bad.status()).toBe(400)
  expect((await bad.json()).error).toContain('JSON object')
  await anon.dispose()
  await page.context().close()
})

test('BUG-040: a rule categorises a transaction entered by hand', async ({ browser }) => {
  const page = await newAppPage(browser)
  await account(page)
  const transport = await categoryId(page, 'Transport')
  // A merchant no built-in map knows, so only the rule can categorise it.
  const rule = await page.request.post(`${API}/rules`, { data: { name: 'Zorblax is transport', matchMerchant: 'zorblax', setCategoryId: transport } })
  expect(rule.ok()).toBeTruthy()

  await page.goto('/wallet')
  const composer = page.getByLabel('Add a transaction')
  const add = async (text: string) => {
    await composer.fill(text)
    await composer.press('Enter')
    await page.getByTestId('composer-preview').getByRole('button', { name: 'Confirm' }).click()
    await expect(page.getByTestId('composer-preview')).toBeHidden()
  }
  await add('zorblax 12')
  await add('quuxly 7')
  const cat = async (m: string) => {
    const rows = (await (await page.request.get(`${API}/transactions?dateFrom=${businessDatePlus(-1)}&dateTo=${businessDatePlus(1)}`)).json()) as
      { merchant: string; category_id: string | null }[]
    return rows.find((t) => t.merchant.toLowerCase() === m)?.category_id
  }
  await expect.poll(() => cat('zorblax')).toBe(transport)
  expect(await cat('quuxly')).not.toBe(transport)
  await page.context().close()
})
