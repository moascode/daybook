/**
 * FEAT-072 — deny by default (design §3.7, threat T6).
 *
 * The route list comes from the Hono app itself (GET /api/test/routes, behind the
 * DAYBOOK_TEST gate), never from a hand-kept list: a route added tomorrow is
 * probed with no one remembering to add it. Every cookie-guarded route that
 * takes an id in its path is called by user X — a signed-up stranger with no
 * group in common — against user A's real record ids and must answer 403 or 404.
 *
 * A route that fits none of the buckets below FAILS the spec ("unclassified"):
 * the author must say how it takes an id, or why it takes none. That is the
 * mechanism that stops a new route shipping without an ownership decision.
 *
 *   path-id routes   → strict 403/404 against A's ids
 *   body-id routes   → A's ids in the body; any 4xx refusal (the app answers an
 *                      unowned reference with 400 "invalid … reference")
 *   list/query GETs  → X's response must not contain any of A's ids or marker text
 *   no-foreign-id    → explicit allow-list, with the reason
 *
 * Shared-in accounts are the ALLOWED case: a second group holds X and A, A shares
 * an account into it, and X may read it (200) but still cannot edit, delete or
 * manage its shares.
 */
import { test, expect } from '@playwright/test'
import type { Browser, BrowserContext, APIRequestContext } from '@playwright/test'
import { businessToday } from './helpers'

const API = '/api'
const MARK = 'ZZSECRET'

interface Person {
  ctx: BrowserContext
  r: APIRequestContext
  id: string
  name: string
  accountId: string
  cat: Record<string, string>
}

async function signUp(browser: Browser, name: string): Promise<Person> {
  const ctx = await browser.newContext()
  const r = ctx.request
  const su = await r.post(`${API}/auth/signup`, { data: { username: name, password: 'test-password' } })
  expect(su.status(), await su.text()).toBeLessThan(300)
  const me = (await (await r.get(`${API}/auth/me`)).json()) as { user: { id: string } }
  const account = (await (
    await r.post(`${API}/accounts`, {
      data: { name: `${name} card`, type: 'card', currency: 'MYR', color: '#1D9E75', icon: 'wallet', openingBalance: 0 },
    })
  ).json()) as { id: string }
  const rows = (await (await r.get(`${API}/categories`)).json()) as { id: string; name: string }[]
  return { ctx, r, id: me.user.id, name, accountId: account.id, cat: Object.fromEntries(rows.map((c) => [c.name, c.id])) }
}

async function ok<T>(p: Promise<import('@playwright/test').APIResponse>, want = 201): Promise<T> {
  const res = await p
  expect(res.status(), await res.text()).toBe(want)
  return (await res.json()) as T
}

async function join(owner: Person, groupId: string, member: Person) {
  await ok(owner.r.post(`${API}/groups/${groupId}/invites`, { data: { username: member.name } }))
  const invites = (await (await member.r.get(`${API}/invites`)).json()) as { id: string; group_id: string }[]
  const inv = invites.find((i) => i.group_id === groupId)!
  expect((await member.r.post(`${API}/invites/${inv.id}/accept`)).status()).toBeLessThan(300)
}

async function spendFor(who: Person, other: Person, amount: number): Promise<string> {
  const txn = await ok<{ id: string }>(
    who.r.post(`${API}/transactions`, {
      data: { accountId: who.accountId, date: businessToday(), merchant: `${MARK} shop`, amount, type: 'expense', categoryId: who.cat['Food & Drink'], tag: '[]' },
    }),
  )
  await ok(who.r.post(`${API}/transactions/${txn.id}/split`, { data: { recipientId: other.id, splitMode: 'none' } }))
  return txn.id
}

interface World {
  a: Person
  x: Person
  seed: Record<string, string>
  all: string[] // every id of A's, for leak checks
  sharedAccountId: string
}

async function buildWorld(browser: Browser): Promise<World> {
  const ts = Date.now()
  const a = await signUp(browser, `a_az_${ts}`)
  const m = await signUp(browser, `m_az_${ts}`)
  const c = await signUp(browser, `c_az_${ts}`)
  const z = await signUp(browser, `z_az_${ts}`)
  const y = await signUp(browser, `y_az_${ts}`)
  const x = await signUp(browser, `x_az_${ts}`)

  // A's household: a, m, c. X is a stranger to it.
  const group = await ok<{ id: string }>(a.r.post(`${API}/groups`, { data: { name: `${MARK} house` } }))
  await join(a, group.id, m)
  await join(a, group.id, c)
  await join(a, group.id, z)

  // a owes m 40 and m owes c 40, so a -> m -> c is routable. z owes a 5, kept apart so it cannot net.
  await spendFor(m, a, 40)
  await spendFor(c, m, 40)
  const txnId = await spendFor(a, z, 5)
  const splits = (await (await a.r.get(`${API}/transactions/${txnId}/splits`)).json()) as { id: string }[]

  const settlement = await ok<{ id: string }>(
    z.r.post(`${API}/settlements`, { data: { groupId: group.id, toUserId: a.id, amount: 2, note: '', fromAccountId: z.accountId } }),
  )
  const chain = await ok<{ id: string }>(
    a.r.post(`${API}/settlement-chains`, { data: { groupId: group.id, payeeId: c.id, amount: 40, accountId: a.accountId } }),
  )

  const invite = await (async () => {
    await ok(a.r.post(`${API}/groups/${group.id}/invites`, { data: { username: y.name } }))
    const rows = (await (await y.r.get(`${API}/invites`)).json()) as { id: string; group_id: string }[]
    return rows.find((i) => i.group_id === group.id)!.id
  })()

  const category = await ok<{ id: string }>(a.r.post(`${API}/categories`, { data: { name: `${MARK} cat`, type: 'expense' } }))
  const budget = await ok<{ id: string }>(a.r.post(`${API}/budgets`, { data: { categoryId: category.id, limitAmount: 100 } }))
  const recurring = await ok<{ id: string }>(
    a.r.post(`${API}/recurring-transactions`, {
      data: { accountId: a.accountId, amount: 9, merchant: `${MARK} rent`, type: 'expense', categoryId: category.id, frequency: 'monthly', nextDueDate: businessToday() },
    }),
  )
  const goal = await ok<{ id: string }>(
    a.r.post(`${API}/goals`, { data: { name: `${MARK} goal`, targetAmount: 500, accountId: a.accountId } }),
  )
  const task = await ok<{ id: string }>(a.r.post(`${API}/tasks`, { data: { content: `${MARK} task` } }))
  const list = await ok<{ id: string }>(a.r.post(`${API}/task-lists`, { data: { name: `${MARK} list` } }))
  await ok(a.r.post(`${API}/task-lists/${list.id}/shares`, { data: { groupId: group.id, canWrite: false } }))
  const template = await ok<{ id: string }>(a.r.post(`${API}/task-templates`, { data: { name: `${MARK} tpl`, content: 'x' } }))
  const habit = await ok<{ id: string }>(a.r.post(`${API}/habits`, { data: { name: `${MARK} habit` } }))
  const rule = await ok<{ id: string }>(
    a.r.post(`${API}/rules`, { data: { name: `${MARK} rule`, matchMerchant: `${MARK} shop`, setCategoryId: category.id } }),
  )
  await ok(a.r.post(`${API}/accounts/${a.accountId}/shares`, { data: { groupId: group.id, canWrite: false } }))

  const token = await ok<{ id: string }>(a.r.post(`${API}/capture-tokens`, { data: { label: `${MARK} token` } }))
  const xTxn = await ok<{ id: string }>(
    x.r.post(`${API}/transactions`, { data: { accountId: x.accountId, date: businessToday(), merchant: 'x own', amount: 1, type: 'expense', tag: '[]' } }),
  )

  const second = await ok<{ id: string }>(
    a.r.post(`${API}/accounts`, { data: { name: `${MARK} second`, type: 'bank', currency: 'MYR', color: '#3b82f6', icon: 'wallet', openingBalance: 0 } }),
  )
  await ok(
    a.r.post(`${API}/transactions/import`, {
      data: {
        rows: [{ accountId: second.id, date: businessToday(), merchant: `${MARK} imp`, amount: 3, type: 'expense' }],
        batch: { sourceName: 'az.csv', kind: 'csv' },
      },
    }),
    201,
  ).catch(() => undefined)
  const batches = (await (await a.r.get(`${API}/imports`)).json()) as { id: string }[]

  // The allowed case: a second group of A and X, with an account shared into it.
  const g2 = await ok<{ id: string }>(a.r.post(`${API}/groups`, { data: { name: `shared-with-x` } }))
  await join(a, g2.id, x)
  const sharedAcct = await ok<{ id: string }>(
    a.r.post(`${API}/accounts`, { data: { name: `shared-in`, type: 'bank', currency: 'MYR', color: '#3b82f6', icon: 'wallet', openingBalance: 0 } }),
  )
  await ok(a.r.post(`${API}/accounts/${sharedAcct.id}/shares`, { data: { groupId: g2.id, canWrite: false } }))

  const seed: Record<string, string> = {
    accounts: a.accountId,
    categories: category.id,
    transactions: txnId,
    split: splits[0].id,
    budgets: budget.id,
    'recurring-transactions': recurring.id,
    goals: goal.id,
    tasks: task.id,
    'task-lists': list.id,
    'task-templates': template.id,
    habits: habit.id,
    rules: rule.id,
    imports: batches[0].id,
    groups: group.id,
    invites: invite,
    settlements: settlement.id,
    'settlement-chains': chain.id,
    'capture-tokens': token.id,
    groupId: group.id,
    userId: a.id,
  }
  // A's userId is excluded: X shares a group with A (the allowed case) and may see who A is.
  const ids = Object.entries(seed).filter(([k]) => k !== 'userId').map(([, v]) => v)
  return { a, x, seed: { ...seed, xTxn: xTxn.id }, all: [...ids, second.id, MARK], sharedAccountId: sharedAcct.id }
}

// ── classification ──────────────────────────────────────────────

/** Not behind the session cookie; each has its own credential or none. */
const OUT_OF_SCOPE = [/^\/api\/auth\//, /^\/api\/health$/, /^\/api\/test\//, /^\/api\/capture\//]

/** Take no id from the caller, only act on the caller's own rows, or never reach the DB with foreign data. */
const NO_FOREIGN_ID = new Set([
  'POST /api/tasks/recurring/process', // caller's own recurring tasks
  'POST /api/recurring-transactions/process', // caller's own rules
  'POST /api/transactions/suggest-categories', // pure compute over the posted rows
  'POST /api/transactions/suggest-categories-ai', // Anthropic spend: never called from a test (CLAUDE.md rule 12)
  'POST /api/transactions/parse-composer-ai', // same
  'POST /api/transactions/import-photo', // same
  'POST /api/merchants/resolve', // same
  'POST /api/merchants/canonicalize', // same
  'POST /api/notifications/subscribe', // keyed on the caller's id; FEAT/BUG-016 spec covers endpoint reassignment
  'POST /api/notifications/unsubscribe',
  'POST /api/groups', // creates a group owned by the caller
  'POST /api/accounts', // creates
  'POST /api/categories',
  'POST /api/budgets',
  'POST /api/goals',
  'POST /api/rules',
  'POST /api/habits',
  'POST /api/tasks',
  'POST /api/task-lists',
  'POST /api/task-templates',
  'POST /api/capture-tokens',
  'POST /api/transactions/check-duplicates', // matches posted hashes against the caller's own rows only
  'POST /api/recurring-transactions', // creates; its account/category refs are probed in BODY
  'PUT /api/settings/:key', // per-user key/value, no foreign id
])

/** Body-carried ids. Any 4xx refusal counts: unowned refs answer 400 "invalid … reference". */
function bodyProbes(w: World): Record<string, unknown> {
  const s = w.seed
  return {
    'POST /api/transactions': { accountId: s.accounts, date: businessToday(), merchant: 'x', amount: 1, type: 'expense', tag: '[]' },
    'POST /api/transactions/import': { rows: [{ accountId: s.accounts, date: businessToday(), merchant: 'x', amount: 1, type: 'expense' }], batch: { sourceName: 'x.csv', kind: 'csv' } },
    'POST /api/transactions/bulk-update': { ids: [s.transactions], accountId: s.accounts },
    'POST /api/transactions/:id/link-transfer': { twinId: s.xTxn },
    'POST /api/recurring-transactions': { accountId: s.accounts, amount: 1, merchant: 'x', type: 'expense', frequency: 'monthly', nextDueDate: businessToday() },
    'POST /api/transactions/splits': { transactions: [{ transactionId: s.transactions, shares: [{ userId: w.x.id, shareAmount: 1, note: '' }] }] },
    'POST /api/settlements': { groupId: s.groupId, toUserId: s.userId, amount: 1, fromAccountId: w.x.accountId },
    'POST /api/settlements/preview': { groupId: s.groupId, toUserId: s.userId, amount: 1 },
    'POST /api/settlement-chains': { groupId: s.groupId, payeeId: s.userId, amount: 1, accountId: w.x.accountId },
    'POST /api/settlement-chains/preview': { groupId: s.groupId, payeeId: s.userId, amount: 1 },
    'POST /api/captures/accept': { rows: [{ id: s.transactions }] },
  }
}

/**
 * Routes that deny by SCOPE, not by status: the WHERE clause carries user_id, so
 * A's id simply matches nothing for X. Each says what "nothing happened" looks like.
 * (Account/budget/goal/recurring/rule/habit/template deletes are the same shape, a
 * deliberately idempotent 204; see IDEMPOTENT_DELETE.)
 */
function scoped(w: World): Record<string, { path?: string; body?: unknown; ok: (status: number, j: unknown) => boolean }> {
  const s = w.seed
  const isEmptyArray = (j: unknown) => Array.isArray(j) && j.length === 0
  const field = (k: string) => (j: unknown) => typeof j === 'object' && j !== null && (j as Record<string, unknown>)[k] === 0
  return {
    'GET /api/categories/:id/usage': { ok: (st, j) => st === 200 && field('count')(j) },
    'POST /api/tasks/reschedule': { body: { ids: [s.tasks], dueDate: businessToday() }, ok: (st, j) => st === 200 && isEmptyArray(j) },
    'POST /api/transactions/splits/approve': { body: { ids: [s.split] }, ok: (st, j) => st === 200 && field('approved')(j) },
    'POST /api/transactions/splits/status': { body: { transactionIds: [s.transactions] }, ok: (st, j) => st === 200 && isEmptyArray(j) },
    'POST /api/captures/dismiss': { body: { ids: [s.transactions] }, ok: (st, j) => st === 200 && field('dismissed')(j) },
  }
}

/** Idempotent by design (nothing owned, nothing to delete: 204). Verified by A still listing the record. */
const IDEMPOTENT_DELETE: Record<string, string> = {
  'DELETE /api/accounts/:id': '/accounts',
  'DELETE /api/budgets/:id': '/budgets',
  'DELETE /api/goals/:id': '/goals',
  'DELETE /api/recurring-transactions/:id': '/recurring-transactions',
  'DELETE /api/rules/:id': '/rules',
  'DELETE /api/habits/:id': '/habits',
  'DELETE /api/task-templates/:id': '/task-templates',
}

const BODY_ONLY_GET_QUERY = new Set(['/api/settlements', '/api/settlement-chains'])

function fill(path: string, seed: Record<string, string>): string | null {
  const segs = path.split('/')
  const first = segs[2]
  const isSplit = segs[2] === 'transactions' && segs[3] === 'splits'
  const out: string[] = []
  for (const sg of segs) {
    if (!sg.startsWith(':')) { out.push(sg); continue }
    let v: string | undefined
    if (sg === ':groupId') v = seed.groupId
    else if (sg === ':userId') v = seed.userId
    else v = isSplit ? seed.split : seed[first]
    if (!v) return null
    out.push(v)
  }
  return out.join('/')
}

test.describe.configure({ mode: 'serial' })

test.describe('135 — deny-by-default authorization', () => {
  let w: World
  let routes: { method: string; path: string }[]

  test.beforeAll(async ({ browser }) => {
    w = await buildWorld(browser)
    const probe = await w.a.r.get(`${API}/test/routes`)
    expect(probe.status()).toBe(200)
    routes = ((await probe.json()) as { method: string; path: string }[]).filter(
      (r) => r.path.startsWith('/api/') && !OUT_OF_SCOPE.some((re) => re.test(r.path)),
    )
  })

  test.afterAll(async () => {
    await w?.a.ctx.close()
    await w?.x.ctx.close()
  })

  test('the route list is read from the app, not hand-kept', () => {
    expect(routes.length).toBeGreaterThan(50)
    expect(routes.some((r) => r.method === 'DELETE' && r.path === '/api/accounts/:id')).toBe(true)
  })

  test('every route refuses another user\'s records', async () => {
    const bodies = bodyProbes(w)
    const scopedRoutes = scoped(w)
    const noOps: string[] = []
    const failures: string[] = []
    let probed = 0

    for (const r of routes) {
      const key = `${r.method} ${r.path}`
      const url = fill(r.path, w.seed)
      const hasParam = r.path.includes(':')

      if (NO_FOREIGN_ID.has(key)) continue

      const sc = scopedRoutes[key]
      if (sc) {
        const res = await w.x.r.fetch(url ?? r.path, { method: r.method, data: r.method === 'GET' ? undefined : sc.body })
        probed++
        const j: unknown = await res.json().catch(() => null)
        if (!sc.ok(res.status(), j)) failures.push(`${key} did not deny by scope -> ${res.status()} ${JSON.stringify(j)}`)
        continue
      }

      if (hasParam) {
        if (!url) { failures.push(`${key}: unclassified path id, add a seed for it`); continue }
        const res = await w.x.r.fetch(url, { method: r.method, data: r.method === 'GET' ? undefined : (bodies[key] ?? {}) })
        probed++
        if (key in IDEMPOTENT_DELETE && res.status() === 204) { noOps.push(key); continue }
        if (![403, 404].includes(res.status())) failures.push(`${key} -> ${res.status()} (want 403/404) at ${url}`)
        continue
      }

      if (r.method === 'GET') {
        const q = BODY_ONLY_GET_QUERY.has(r.path) ? `?groupId=${w.seed.groupId}` : ''
        const res = await w.x.r.get(`${r.path}${q}`)
        probed++
        if (res.status() >= 500) { failures.push(`${key} -> ${res.status()}`); continue }
        const text = await res.text()
        const leaked = w.all.find((id) => text.includes(id))
        if (leaked) failures.push(`${key} leaks A's data to X (found ${leaked === MARK ? 'marker text' : leaked})`)
        continue
      }

      if (key in bodies) {
        const res = await w.x.r.fetch(r.path, { method: r.method, data: bodies[key] })
        probed++
        if (res.status() < 400 || res.status() >= 500) failures.push(`${key} with A's ids -> ${res.status()} (want a 4xx refusal)`)
        continue
      }
      failures.push(`${key}: unclassified. Add it to bodyProbes (it takes an id) or NO_FOREIGN_ID (say why not)`)
    }

    // A 204 from X is only a denial if the record is still there for A.
    for (const key of noOps) {
      const list = JSON.stringify(await (await w.a.r.get(`${API}${IDEMPOTENT_DELETE[key]}`)).json())
      const id = fill(key.split(' ')[1], w.seed)!.split('/')[3]
      if (!list.includes(id)) failures.push(`${key} by X actually deleted A's record`)
    }

    expect(probed).toBeGreaterThan(50)
    expect(failures, failures.join('\n')).toEqual([])
  })

  test('X\'s attempts left A\'s records intact', async () => {
    const accounts = (await (await w.a.r.get(`${API}/accounts`)).json()) as { id: string }[]
    expect(accounts.some((a) => a.id === w.seed.accounts)).toBe(true)
    const tasks = JSON.stringify(await (await w.a.r.get(`${API}/tasks?view=all`)).json())
    expect(tasks).toContain(w.seed.tasks)
    const habits = JSON.stringify(await (await w.a.r.get(`${API}/habits`)).json())
    expect(habits).toContain(w.seed.habits)
    const rules = JSON.stringify(await (await w.a.r.get(`${API}/rules`)).json())
    expect(rules).toContain(w.seed.rules)
    const tpls = JSON.stringify(await (await w.a.r.get(`${API}/task-templates`)).json())
    expect(tpls).toContain(w.seed['task-templates'])
  })

  test('shared-in account is the allowed case: read yes, write and manage no', async () => {
    const id = w.sharedAccountId
    expect((await w.x.r.get(`${API}/accounts/${id}/balance`)).status()).toBe(200)
    const list = JSON.stringify(await (await w.x.r.get(`${API}/accounts`)).json())
    expect(list).toContain(id)
    for (const [method, path] of [
      ['PATCH', `/accounts/${id}`],
      ['DELETE', `/accounts/${id}`],
      ['GET', `/accounts/${id}/shares`],
      ['POST', `/accounts/${id}/shares`],
    ] as const) {
      const res = await w.x.r.fetch(`${API}${path}`, { method, data: method === 'GET' ? undefined : {} })
      // DELETE is the idempotent no-op (204); the account surviving is the denial.
      expect(method === 'DELETE' ? [204, 403, 404] : [403, 404], `${method} ${path}`).toContain(res.status())
    }
    expect((await w.a.r.get(`${API}/accounts/${id}/balance`)).status()).toBe(200)
  })
})
