import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestSplitRules, type ExistingRule, type SplitHistoryRow } from './split-suggestions.ts'

const split = (merchant: string, percent: number, n: number, partner = 'tumpa', category: string | null = null): SplitHistoryRow => ({
  merchant, category_id: category, partner_id: partner, percent, is_split: 1, n,
})
const unsplit = (merchant: string, n: number, category: string | null = null): SplitHistoryRow => ({
  merchant, category_id: category, partner_id: null, percent: null, is_split: 0, n,
})
const food = (merchant: string, percent = 50, n = 1) => split(merchant, percent, n, 'tumpa', 'food')
const rule = (over: Partial<ExistingRule>): ExistingRule => ({
  id: 'r1', enabled: 1, match_account_id: null, match_category_id: null, match_merchant: '',
  match_description: '', match_tags: '[]', split_user_id: null, split_percent: null, ...over,
})
const suggest = (history: SplitHistoryRow[], rules: ExistingRule[] = [], dismissed: string[] = []) =>
  suggestSplitRules({
    history, rules, partnerIds: new Set(['tumpa']),
    categoryNames: new Map([['food', 'Food & Drink']]), dismissedIds: new Set(dismissed),
  })

test('folds outlet spellings together and reports the unsplit ones in the total', () => {
  const got = suggest(
    [split('JAYA GROCER-KL', 50, 2), split('Jaya Grocer', 50, 2), split('Jaya Grocer', 30, 1), unsplit('Jaya Grocer', 4)],
    [],
  )
  assert.deepEqual(got, [
    {
      id: 'merchant:jaya grocer', label: 'Jaya Grocer', matchMerchant: 'Jaya Grocer', matchCategoryId: null,
      splitUserId: 'tumpa', splitPercent: 50, matchCount: 4, totalCount: 9, ruleId: null, beforeRuleId: null,
    },
  ])
})

test('uses the real spelling when the canonical name would not match it', () => {
  assert.equal(suggest([split("McDonald's", 50, 3)], [])[0].matchMerchant, "McDonald's")
})

test('stays quiet without a repeated, majority split to a current partner', () => {
  assert.deepEqual(suggest([split('Aeon', 50, 2)], []), [])
  assert.deepEqual(suggest([split('Aeon', 50, 3), split('Aeon', 40, 3)], []), [])
  assert.deepEqual(suggest([split('Aeon', 50, 5, 'left-the-group')], []), [])
})

test('a broad needle is judged on everything it would match', () => {
  const got = suggest([split('Grab', 50, 3), split('GrabFood', 100, 4)], [])
  assert.deepEqual(got.map((s) => s.matchMerchant), ['GrabFood'])
})

test('skips merchants a split rule covers, even a disabled one', () => {
  const rules = [rule({ match_merchant: 'aeon', split_user_id: 'tumpa', enabled: 0 })]
  assert.deepEqual(suggest([split('Aeon', 50, 3)], rules), [])
})

test('extends the merchant rule that would otherwise win first', () => {
  const got = suggest([split('Aeon Big', 50, 3)], [rule({ match_merchant: 'Aeon' })])
  assert.equal(got[0].ruleId, 'r1')
  assert.equal(got[0].matchMerchant, 'Aeon')
  const narrower = [rule({ match_merchant: 'Aeon', match_account_id: 'a1' })]
  assert.equal(suggest([split('Aeon Big', 50, 3)], narrower)[0].ruleId, null)
})

test('suggests a category when no single merchant repeats enough', () => {
  const [got, ...others] = suggest([food('Nasi Kandar'), food('Sushi Bar'), food('Pizza Place'), unsplit('Kopi', 2, 'food')])
  assert.equal(others.length, 0)
  assert.deepEqual([got.id, got.label, got.matchCategoryId, got.matchMerchant], ['category:food', 'Food & Drink', 'food', null])
  assert.deepEqual([got.matchCount, got.totalCount], [3, 5])
})

test('a category needs most of its spending split, not just most of its splits', () => {
  assert.deepEqual(suggest([food('Nasi Kandar'), food('Sushi Bar'), food('Pizza Place'), unsplit('Kopi', 3, 'food')]), [])
})

test('a category that only repeats one merchant is left to the merchant rule', () => {
  const history = [food('Sushi Bar', 50, 5), food('Pizza Place')]
  assert.deepEqual(suggest(history).map((s) => s.id), ['merchant:sushi bar'])
  // Dismissing the merchant must not bring it back as a category.
  assert.deepEqual(suggest(history, [], ['merchant:sushi bar']), [])
})

test('an existing category rule is extended, or silences the suggestion once it splits', () => {
  const history = [food('Nasi Kandar'), food('Sushi Bar'), food('Pizza Place')]
  assert.equal(suggest(history, [rule({ match_category_id: 'food' })])[0].ruleId, 'r1')
  assert.deepEqual(suggest(history, [rule({ match_category_id: 'food', split_user_id: 'tumpa', split_percent: 50 })]), [])
})

test('a merchant that differs from its category rule goes ahead of it; one that agrees is covered', () => {
  const rules = [rule({ match_category_id: 'food', split_user_id: 'tumpa', split_percent: 50 })]
  assert.equal(suggest([food('Sushi Bar', 30, 3)], rules)[0].beforeRuleId, 'r1')
  assert.deepEqual(suggest([food('Sushi Bar', 50, 3)], rules), [])
})

test('a dismissed suggestion frees its place', () => {
  const history = ['Aaa', 'Bbb', 'Ccc', 'Ddd', 'Eee', 'Fff'].map((m, i) => split(`${m} Shop`, 50, 9 - i))
  assert.equal(suggest(history).some((s) => s.label === 'Fff Shop'), false)
  assert.equal(suggest(history, [], ['merchant:aaa shop']).at(-1)?.label, 'Fff Shop')
})
