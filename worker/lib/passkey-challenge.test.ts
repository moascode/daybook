import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openChallenge, sealChallenge, type ChallengeClaims } from './passkey-challenge.ts'

const claims = (over: Partial<ChallengeClaims> = {}): ChallengeClaims => ({
  purpose: 'login', userId: null, challenge: 'abc', exp: 2_000, jti: 'j1', ...over,
})

test('a sealed challenge opens with the same key', async () => {
  assert.deepEqual(await openChallenge(await sealChallenge(claims(), 'k1'), ['k1'], 1_000), claims())
})

test('rotation: a challenge sealed with the previous key still opens', async () => {
  const token = await sealChallenge(claims(), 'old')
  assert.ok(await openChallenge(token, ['new', 'old'], 1_000))
  assert.equal(await openChallenge(token, ['new'], 1_000), null)
})

test('expired, tampered and wrongly keyed tokens are rejected', async () => {
  const token = await sealChallenge(claims(), 'k1')
  assert.equal(await openChallenge(token, ['k1'], 2_001), null)
  assert.equal(await openChallenge(token, ['other'], 1_000), null)
  const [payload, mac] = token.split('.')
  const forged = Buffer.from(JSON.stringify(claims({ challenge: 'evil' }))).toString('base64url')
  assert.equal(await openChallenge(`${forged}.${mac}`, ['k1'], 1_000), null)
  assert.equal(await openChallenge(`${payload}.`, ['k1'], 1_000), null)
  assert.equal(await openChallenge('garbage', ['k1'], 1_000), null)
})
