import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestSplitRules, type ExistingRule, type SplitHistoryRow } from './split-suggestions.ts'

const split = (merchant: string, percent: number, n: number, partner = 'tumpa'): SplitHistoryRow => ({
  merchant, partner_id: partner, percent, is_split: 1, n,
})
const unsplit = (merchant: string, n: number): SplitHistoryRow => ({
  merchant, partner_id: null, percent: null, is_split: 0, n,
})
const rule = (over: Partial<ExistingRule>): ExistingRule => ({
  id: 'r1', enabled: 1, match_account_id: null, match_category_id: null, match_merchant: '',
  match_description: '', match_tags: '[]', split_user_id: null, ...over,
})
const partners = new Set(['tumpa'])

test('folds outlet spellings together and reports the unsplit ones in the total', () => {
  const got = suggestSplitRules(
    [split('JAYA GROCER-KL', 50, 2), split('Jaya Grocer', 50, 2), split('Jaya Grocer', 30, 1), unsplit('Jaya Grocer', 4)],
    [], partners,
  )
  assert.deepEqual(got, [
    { matchMerchant: 'Jaya Grocer', splitUserId: 'tumpa', splitPercent: 50, matchCount: 4, totalCount: 9, ruleId: null },
  ])
})

test('uses the real spelling when the canonical name would not match it', () => {
  assert.equal(suggestSplitRules([split("McDonald's", 50, 3)], [], partners)[0].matchMerchant, "McDonald's")
})

test('stays quiet without a repeated, majority split to a current partner', () => {
  assert.deepEqual(suggestSplitRules([split('Aeon', 50, 2)], [], partners), [])
  assert.deepEqual(suggestSplitRules([split('Aeon', 50, 3), split('Aeon', 40, 3)], [], partners), [])
  assert.deepEqual(suggestSplitRules([split('Aeon', 50, 5, 'left-the-group')], [], partners), [])
})

test('a broad needle is judged on everything it would match', () => {
  const got = suggestSplitRules([split('Grab', 50, 3), split('GrabFood', 100, 4)], [], partners)
  assert.deepEqual(got.map((s) => s.matchMerchant), ['GrabFood'])
})

test('skips merchants a split rule covers, even a disabled one', () => {
  const rules = [rule({ match_merchant: 'aeon', split_user_id: 'tumpa', enabled: 0 })]
  assert.deepEqual(suggestSplitRules([split('Aeon', 50, 3)], rules, partners), [])
})

test('extends the merchant rule that would otherwise win first', () => {
  const got = suggestSplitRules([split('Aeon Big', 50, 3)], [rule({ match_merchant: 'Aeon' })], partners)
  assert.equal(got[0].ruleId, 'r1')
  assert.equal(got[0].matchMerchant, 'Aeon')
  const narrower = [rule({ match_merchant: 'Aeon', match_account_id: 'a1' })]
  assert.equal(suggestSplitRules([split('Aeon Big', 50, 3)], narrower, partners)[0].ruleId, null)
})
