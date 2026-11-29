import { test, expect } from '@playwright/test'
import { businessToday } from './helpers'

// BUG-015 — the debtor self-settle routes were removed. A split is settled
// only through POST /settlements.

const API = '/api'

interface SplitMine {
  id: string
  settled_amount: number
}

test('transaction-shares settle/unsettle return 404 for debtor and creditor', async ({ browser }) => {
  const ts = Date.now()
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  const a = await ctxA.newPage()
  const b = await ctxB.newPage()
  try {
    const ids: string[] = []
    for (const [page, name] of [[a, `a_self_${ts}`], [b, `b_self_${ts}`]] as const) {
      await page.request.post(`${API}/auth/signup`, { data: { username: name, password: 'test-password' } })
      const me = await page.request.get(`${API}/auth/me`).then((r) => r.json()) as { user: { id: string } }
      ids.push(me.user.id)
    }
    const group = await a.request.post(`${API}/groups`, { data: { name: `G_self_${ts}` } })
      .then((r) => r.json()) as { id: string }
    await a.request.post(`${API}/groups/${group.id}/invites`, { data: { username: `b_self_${ts}` } })
    const invites = await b.request.get(`${API}/invites`).then((r) => r.json()) as { id: string }[]
    await b.request.post(`${API}/invites/${invites[0].id}/accept`)

    const account = await a.request.post(`${API}/accounts`, {
      data: { name: 'A card', type: 'card', currency: 'MYR', color: '#1D9E75', icon: 'wallet', openingBalance: 0 },
    }).then((r) => r.json()) as { id: string }
    const cats = await a.request.get(`${API}/categories`).then((r) => r.json()) as { id: string }[]
    const txn = await a.request.post(`${API}/transactions`, {
      data: {
        accountId: account.id, date: businessToday(), merchant: 'TESCO', amount: 40,
        type: 'expense', categoryId: cats[0].id, tag: '[]',
      },
    }).then((r) => r.json()) as { id: string }
    const split = await a.request.post(`${API}/transactions/${txn.id}/split`, {
      data: { recipientId: ids[1], splitMode: 'none' },
    })
    expect(split.status(), await split.text()).toBe(201)

    const mine = await b.request.get(`${API}/transactions/splits/mine`).then((r) => r.json()) as SplitMine[]
    expect(mine).toHaveLength(1)
    const shareId = mine[0].id

    for (const page of [b, a]) {
      for (const verb of ['settle', 'unsettle']) {
        const res = await page.request.post(`${API}/transaction-shares/${shareId}/${verb}`)
        expect(res.status(), verb).toBe(404)
      }
    }

    const after = await b.request.get(`${API}/transactions/splits/mine`).then((r) => r.json()) as SplitMine[]
    expect(after[0].settled_amount).toBe(0)
  } finally {
    await ctxA.close()
    await ctxB.close()
  }
})
