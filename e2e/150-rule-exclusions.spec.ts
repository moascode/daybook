/**
 * "But not" conditions on rules: a tag rule that leaves out some categories,
 * and a category rule that leaves out some tags (migration 0042_rule_exclusions.sql).
 */

import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { newAppPage, businessToday } from './helpers'

test.describe.configure({ mode: 'serial' })

const API = '/api'

test.describe('150 — Rule exclusions', () => {
  let page: Page
  let accountId: string
  let groceries: string
  let hotel: string

  const post = async (path: string, data: Record<string, unknown>) =>
    (await page.request.post(`${API}${path}`, { data })).json() as Promise<{ id: string }>
  const category = async (name: string) => (await post('/categories', { name, type: 'expense', color: '#1D9E75', icon: 'tag' })).id
  const expense = (merchant: string, categoryId: string | null, tags: string[]) =>
    post('/transactions', {
      accountId, categoryId, merchant, date: businessToday(), amount: 10, type: 'expense', description: '', tag: JSON.stringify(tags),
    })

  test.beforeAll(async ({ browser }) => {
    page = await newAppPage(browser, '/wallet')
    accountId = (await post('/accounts', {
      name: 'Excl Card', type: 'card', currency: 'MYR', color: '#1D9E75', icon: 'wallet', openingBalance: 0,
    })).id
    groceries = await category('Excl Groceries')
    hotel = await category('Excl Hotel')
  })

  test.afterAll(async () => {
    await page.context().close()
  })

  test('a tag rule built in the dialog leaves out a category', async () => {
    await expense('Excl Hilton', hotel, ['excltrip'])
    await expense('Excl Tesco', groceries, ['excltrip'])

    await page.goto('/settings/wallet')
    await page.getByTestId('rule-new').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name (optional)').fill('Trip rule')

    await dialog.getByTestId('rule-exclude-categories').click()
    await dialog.getByTestId(`rule-exclude-categories-option-${groceries}`).click()
    await dialog.getByTestId('rule-exclude-categories').click()
    await dialog.getByTestId('rule-tags').fill('reviewed')
    await page.keyboard.press('Enter')

    // An exclusion on its own would match nearly everything, so it is refused with a reason.
    await dialog.getByTestId('rule-save').click()
    await expect(dialog).toContainText('Add something to match first')

    await dialog.getByLabel('Has any of these tags').fill('excltrip')
    await page.keyboard.press('Enter')
    await dialog.getByTestId('rule-save').click()
    await expect(dialog).toBeHidden()

    const row = page.getByTestId('rule-row').filter({ hasText: 'Trip rule' })
    await expect(row).toContainText('If tagged #excltrip, but not Excl Groceries → #reviewed')

    await row.getByTestId('rule-backfill-open').click()
    await expect(page.getByTestId('rule-backfill-row')).toHaveCount(1)
    await expect(page.getByTestId('rule-backfill-row')).toContainText('Excl Hilton')
    await page.keyboard.press('Escape')
  })

  test('a category rule leaves out a tag, and editing can clear it', async () => {
    await expense('Excl Lunch', groceries, ['exclwork'])
    await post('/rules', {
      name: 'Grocery rule', matchCategoryId: groceries, excludeTags: ['ExclWork'], addTags: ['home'],
    })

    await page.goto('/settings/wallet')
    const row = page.getByTestId('rule-row').filter({ hasText: 'Grocery rule' })
    await expect(row).toContainText('If Excl Groceries, but not #ExclWork → #home')
    await row.getByTestId('rule-backfill-open').click()
    await expect(page.getByTestId('rule-backfill-row')).toHaveCount(1)
    await expect(page.getByTestId('rule-backfill-row')).toContainText('Excl Tesco')
    await page.keyboard.press('Escape')

    await row.getByRole('button', { name: 'Edit' }).click()
    const dialog = page.getByRole('dialog')
    // One category already leaves out all the others, so there is nothing to pick.
    await expect(dialog.getByTestId('rule-exclude-categories')).toHaveCount(0)
    await dialog.getByLabel('Remove ExclWork').click()
    await dialog.getByTestId('rule-save').click()
    await expect(dialog).toBeHidden()
    await expect(row).toContainText('If Excl Groceries → #home')
  })

  test('the API refuses exclusions that could never work', async () => {
    const attempt = async (data: Record<string, unknown>) => {
      const res = await page.request.post(`${API}/rules`, { data: { name: 'Bad', addTags: ['x'], ...data } })
      return { status: res.status(), error: ((await res.json()) as { error?: string }).error ?? '' }
    }
    const bad: [Record<string, unknown>, string][] = [
      [{ excludeTags: ['a'] }, 'needs something to match'],
      [{ matchTags: ['Trip'], excludeTags: ['trip'] }, 'both matches and excludes the tag'],
      [{ matchCategoryId: hotel, excludeCategoryIds: [hotel] }, 'same category'],
      [{ matchTags: ['a'], setCategoryId: hotel, excludeCategoryIds: [hotel] }, 'sets a category it also excludes'],
      [{ matchTags: ['a'], excludeCategoryIds: ['not-mine'] }, 'categories you can see'],
      [{ matchTags: ['a'], excludeCategoryIds: 'x' }, 'must be an array'],
    ]
    for (const [data, message] of bad) {
      const got = await attempt(data)
      expect(got.status, message).toBe(400)
      expect(got.error).toContain(message)
    }

    // Unrelated edits keep the exclusions; null clears them.
    const rule = await post('/rules', { name: 'Keep', matchTags: ['a'], excludeCategoryIds: [hotel, hotel], addTags: ['x'] })
    const patch = async (data: Record<string, unknown>) =>
      (await page.request.patch(`${API}/rules/${rule.id}`, { data })).json() as Promise<{ exclude_category_ids: string }>
    expect(JSON.parse((await patch({ enabled: false })).exclude_category_ids)).toEqual([hotel])
    expect((await patch({ excludeCategoryIds: null })).exclude_category_ids).toBe('[]')
  })
})
