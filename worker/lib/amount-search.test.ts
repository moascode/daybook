import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAmountQuery } from './amount-search.ts'

test('reads an amount the way people type or copy it', () => {
  const cases: [string, number][] = [
    ['50', 50], ['12.5', 12.5], ['12.50', 12.5], ['12.', 12], [' RM12.50 ', 12.5], ['rm 12.50', 12.5],
    ['RM\u00a01,250.00', 1250], ['1,250', 1250], ['1250', 1250], ['-RM18', 18], ['+3000', 3000], ['0.05', 0.05],
  ]
  for (const [q, want] of cases) assert.equal(parseAmountQuery(q), want, q)
})

test('leaves ordinary text alone', () => {
  for (const q of ['', '0', '0.00', 'Grab', '7-Eleven', '12.345', '1,25', '1.2.3', 'RM', '2026-12-31', '50 cent', '12%']) {
    assert.equal(parseAmountQuery(q), null, q)
  }
})
