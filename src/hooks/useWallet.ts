import { useCallback } from 'react'
import { api } from '@/lib/api'
import { useWalletStore } from '@/stores/wallet.store'
import { errorMessage, formatMYR, todayISO } from '@/lib/utils'
import { mapRule, matchRule, ruleChanges, ruleSplitRequest } from '@/lib/rules'
import { useToastStore } from '@/stores/toast.store'
import type { Account, Transaction, Category, TransactionType, Budget, RecurringTransaction, RecurrenceFrequency, Goal, GoalFlow } from '@/types/wallet.types'

function parseTags(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return [raw]
  }
}

// ── DB row types (snake_case from PGlite) ───────────

interface AccountRow {
  id: string
  name: string
  description: string
  currency: string
  type: string
  color: string
  icon: string
  opening_balance: number
  credit_limit: number | null
  statement_day: number | null
  last4?: string
  created_at: string
  // Sharing fields (only present on shared-in accounts)
  is_shared?: number
  shared_by_user_id?: string | null
  shared_by_username?: string | null
  can_write?: number
}

export interface TransactionRow {
  id: string
  account_id: string
  destination_account_id: string | null
  date: string
  merchant: string
  description: string
  amount: number
  type: string
  category_id: string | null
  tag: string
  import_hash: string
  created_at: string
  updated_at: string
  has_splits?: number
  effective_amount?: number
  is_balance_only?: number
  is_non_cash?: number
  is_refund?: number
}

interface CategoryRow {
  id: string
  name: string
  icon: string
  color: string
  type: string
}

// Joined row from GET /transactions/export (C4)
interface ExportRow {
  date: string
  merchant: string | null
  description: string | null
  amount: number
  type: string
  category_name: string | null
  account_name: string | null
  tag: string | null
}

// ── Row → Model mappers ─────────────────────────────

function mapAccount(row: AccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    currency: row.currency,
    type: row.type as Account['type'],
    color: row.color,
    icon: row.icon,
    openingBalance: row.opening_balance ?? 0,
    creditLimit: row.credit_limit ?? null,
    statementDay: row.statement_day ?? null,
    last4: row.last4 ?? '',
    createdAt: row.created_at,
    isShared: !!row.is_shared,
    sharedByUserId: row.shared_by_user_id ?? null,
    sharedByUsername: row.shared_by_username ?? null,
    canWrite: row.can_write,
  }
}

export function mapTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    accountId: row.account_id,
    destinationAccountId: row.destination_account_id,
    date: row.date,
    merchant: row.merchant ?? '',
    description: row.description ?? '',
    amount: row.amount,
    type: row.type as TransactionType,
    categoryId: row.category_id,
    tags: parseTags(row.tag),
    importHash: row.import_hash ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    hasSplits: !!row.has_splits,
    // Writes (POST/PATCH) echo the row back without the computed column, so fall
    // back to the ledger amount rather than 0 — a 0 here would blank the totals
    // until the next list refetch.
    effectiveAmount: row.effective_amount ?? row.amount,
    isBalanceOnly: !!row.is_balance_only,
    isNonCash: !!row.is_non_cash,
    isRefund: !!row.is_refund,
  }
}

/**
 * What a transaction contributes to the viewer's income/expense totals (§3).
 *
 * Two subtractions, and they are not the same one:
 *  - `effectiveAmount` already removes what others have settled on the viewer's
 *    own transaction, so the payer's expense falls as money comes back.
 *  - `isBalanceOnly` drops the creditor's incoming leg entirely, because that
 *    same money is already accounted for by the line above.
 *
 * The debtor's outgoing payment is neither: it is a plain expense, and the only
 * record of what they bore. Flagging it too would zero their expense and make
 * the household total half the real spend.
 */
export function countableAmount(t: Transaction): number {
  return t.isBalanceOnly ? 0 : t.effectiveAmount
}

/** BUG-024: what a row adds to income. A refund never counts as income. */
export function incomeAmount(t: Transaction): number {
  return t.type === 'income' && !t.isRefund ? countableAmount(t) : 0
}

/** BUG-024: what a row adds to spending. A refund subtracts from it. */
export function spendAmount(t: Transaction): number {
  if (t.type === 'expense') return countableAmount(t)
  return t.isRefund ? -countableAmount(t) : 0
}

/** True when an income row is filed under an expense category: a refund (BUG-024). */
export function isRefundOf(t: Pick<Transaction, 'type' | 'categoryId'>, categories: Category[]): boolean {
  return t.type === 'income' && categories.some((c) => c.id === t.categoryId && c.type === 'expense')
}

function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    color: row.color,
    type: row.type as Category['type'],
  }
}

interface BudgetRow {
  id: string
  category_id: string
  limit_amount: number
  rollover_enabled: number
  created_at: string
  updated_at: string
}

interface RecurringRow {
  id: string
  account_id: string
  amount: number
  merchant: string
  type: string
  category_id: string | null
  frequency: string
  next_due_date: string
  paused: number
  previous_amount: number | null
  amount_changed_at: string | null
  created_at: string
  updated_at: string
}

function mapBudget(row: BudgetRow): Budget {
  return {
    id: row.id,
    categoryId: row.category_id,
    limitAmount: row.limit_amount,
    rolloverEnabled: !!row.rollover_enabled,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapRecurring(row: RecurringRow): RecurringTransaction {
  return {
    id: row.id,
    accountId: row.account_id,
    amount: row.amount,
    merchant: row.merchant ?? '',
    type: row.type as TransactionType,
    categoryId: row.category_id,
    frequency: row.frequency as RecurrenceFrequency,
    nextDueDate: row.next_due_date,
    paused: !!row.paused,
    previousAmount: row.previous_amount,
    amountChangedAt: row.amount_changed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// ── Input types ─────────────────────────────────────

interface AccountInput {
  name: string
  description?: string
  currency?: string
  type?: Account['type']
  color?: string
  icon?: string
  openingBalance?: number
  creditLimit?: number | null
  statementDay?: number | null
  last4?: string
}

interface TransactionInput {
  accountId: string
  destinationAccountId?: string | null
  date?: string
  merchant?: string
  description?: string
  amount: number
  type: TransactionType
  categoryId?: string | null
  tags?: string[]
  importHash?: string
  /** A rule's split the user chose to apply in TransactionForm — created right after the save. */
  ruleSplit?: RuleSplitInput | null
  /** BUG-040: set by hand-entry surfaces (form, composer, quick add). Undo and transfer legs leave it off. */
  applyRules?: boolean
}

/**
 * BUG-040: a hand-entered row with no category gets the first matching rule's
 * category and tags, as the Rules copy promises ("entered by hand"). A split
 * stays an explicit choice (the form's rule hint), because it involves someone
 * else. A failed rules fetch never blocks the save, but it is said out loud.
 */
async function withRules(data: Omit<TransactionInput, 'ruleSplit' | 'applyRules'>, categories: Category[]) {
  if (data.categoryId || data.type === 'transfer') return data
  let rules
  try {
    rules = (await api.get<Record<string, unknown>[]>('/rules')).map(mapRule)
  } catch (err) {
    useToastStore.getState().addToast({ message: errorMessage(err, "Couldn't check your rules — saved without them."), duration: 5000 })
    return data
  }
  const tags = data.tags ?? []
  const rule = matchRule(rules, { accountId: data.accountId, categoryId: null, merchant: data.merchant ?? '', description: data.description ?? '', tags })
  if (!rule) return data
  const changes = ruleChanges(rule, { type: data.type, categoryId: null, tags, alreadySplit: true }, categories)
  return { ...data, categoryId: changes.categoryId ?? data.categoryId, tags: changes.tags ?? data.tags }
}

export interface RuleSplitInput {
  userId: string
  percent: number
  ruleName: string
}

/**
 * Creates a rule-driven split on a just-saved transaction. Never throws: the
 * transaction is already saved, so a failed split must not keep the form open
 * (a retry would duplicate it) — it says so by name instead (rule 10).
 */
async function applyRuleSplit(transactionId: string, amount: number, merchant: string, split: RuleSplitInput) {
  try {
    await api.post(
      `/transactions/${transactionId}/split`,
      ruleSplitRequest(amount, split.userId, split.percent, `Auto-split by rule: ${split.ruleName}`),
    )
  } catch (err) {
    useToastStore.getState().addToast({
      message: `Saved, but the split for ${merchant || 'this transaction'} (${formatMYR(amount)}) couldn't be created — ${errorMessage(err, 'unknown error')}`,
      duration: 7000,
    })
  }
}

export interface CategoryInput {
  name: string
  type: 'income' | 'expense' | 'both'
  color?: string
  icon?: string
}

interface BudgetInput {
  categoryId: string
  limitAmount: number
  /** FEAT-066: only ever set via PATCH (roll-forward suggestion's "Enable") — never on create. */
  rolloverEnabled?: boolean
}

interface RecurringInput {
  accountId: string
  amount: number
  merchant?: string
  type?: TransactionType
  categoryId?: string | null
  frequency: RecurrenceFrequency
  nextDueDate: string
  /** FEAT-068: only ever set via PATCH (pause/resume) — never on create. */
  paused?: boolean
}

interface GoalInput {
  name: string
  targetAmount: number
  accountId: string
  targetDate?: string | null
  note?: string | null
}

interface GoalRow {
  id: string
  name: string
  target_amount: number
  account_id: string
  target_date: string | null
  note: string | null
  created_at: string
  updated_at: string
}

interface GoalFlowRow {
  accountId: string
  month: string
  net: number
}

function mapGoal(row: GoalRow): Goal {
  return {
    id: row.id,
    name: row.name,
    targetAmount: row.target_amount,
    accountId: row.account_id,
    targetDate: row.target_date,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

interface TransactionFilters {
  dateFrom?: string
  dateTo?: string
  type?: TransactionType[]
  categoryId?: string[]
  accountId?: string[]
  tags?: string[]
  view?: Array<'mine' | 'shared-with-me' | 'shared-with-others'>
  q?: string // B1: free-text search on merchant/description
}

// Guards the shared transaction list against out-of-order responses. Two loads
// overlap routinely — mounting /wallet issues one with the default filters, and
// any effect that adjusts the filters in the same commit (a ?view= / ?range=
// deep link, a restored account filter) immediately issues a second. If the
// first resolves last it overwrites the list with results for filters that are
// no longer active. This is module-scoped because the list it protects is: the
// counter has to be shared by every component holding the hook.
let transactionsRequestSeq = 0

// ── Hook ────────────────────────────────────────────

export function useWallet() {
  const store = useWalletStore()

  // ── Load operations ─────────────────────────────

  const loadAccounts = useCallback(async () => {
    const rows = await api.get<AccountRow[]>('/accounts')
    const accounts = rows.map(mapAccount)
    useWalletStore.getState().setAccounts(accounts)
    return accounts
  }, [])

  const loadCategories = useCallback(async () => {
    const rows = await api.get<CategoryRow[]>('/categories')
    const categories = rows.map(mapCategory)
    useWalletStore.getState().setCategories(categories)
    return categories
  }, [])

  const loadTags = useCallback(async (): Promise<string[]> => {
    const tags = await api.get<string[]>('/tags')
    useWalletStore.getState().setTags(tags)
    return tags
  }, [])

  // ── Category CRUD ────────────────────────────────

  const addCategory = useCallback(async (data: CategoryInput): Promise<Category> => {
    const row = await api.post<CategoryRow>('/categories', data)
    const category = mapCategory(row)
    useWalletStore.getState().setCategories([...useWalletStore.getState().categories, category])
    return category
  }, [])

  const deleteCategory = useCallback(async (id: string): Promise<void> => {
    await api.delete(`/categories/${id}`)
    const s = useWalletStore.getState()
    s.setCategories(s.categories.filter((c) => c.id !== id))
    // ON DELETE SET NULL on transactions.category_id — mirror in store
    s.setTransactions(s.transactions.map((t) => t.categoryId === id ? { ...t, categoryId: null, isRefund: false } : t))
    // ON DELETE CASCADE on budgets.category_id — remove from store
    s.setBudgets(s.budgets.filter((b) => b.categoryId !== id))
  }, [])

  const getCategoryUsage = useCallback(async (id: string): Promise<number> => {
    const { count } = await api.get<{ count: number }>(`/categories/${id}/usage`)
    return count
  }, [])

  const loadTransactions = useCallback(async (filters?: TransactionFilters) => {
    const seq = ++transactionsRequestSeq
    const qs = new URLSearchParams()
    if (filters?.dateFrom) qs.set('dateFrom', filters.dateFrom)
    if (filters?.dateTo) qs.set('dateTo', filters.dateTo)
    if (filters?.type?.length) {
      for (const t of filters.type) qs.append('type', t)
    }
    if (filters?.categoryId?.length) {
      for (const id of filters.categoryId) qs.append('categoryId', id)
    }
    if (filters?.accountId?.length) {
      for (const id of filters.accountId) qs.append('accountId', id)
    }
    if (filters?.tags?.length) {
      for (const t of filters.tags) qs.append('tags', t)
    }
    if (filters?.view?.length) {
      for (const v of filters.view) qs.append('view', v)
    }
    // B1: Search query
    if (filters?.q) qs.set('q', filters.q)

    const query = qs.toString()
    let rows: TransactionRow[]
    try {
      rows = await api.get<TransactionRow[]>(`/transactions${query ? `?${query}` : ''}`)
    } catch (err) {
      // BUG-036: the shared list now no longer matches the filters on screen. Say so.
      if (seq === transactionsRequestSeq) {
        useWalletStore.getState().setTransactionsError(errorMessage(err, "Couldn't load transactions."))
      }
      throw err
    }
    const transactions = rows.map((row) => mapTransaction(row))
    // Superseded by a later load — return the rows the caller asked for (the
    // Dashboard and Reports pages keep their own copy) but leave the shared
    // list to the newer request. See transactionsRequestSeq above.
    if (seq !== transactionsRequestSeq) return transactions
    useWalletStore.getState().setTransactions(transactions)
    useWalletStore.getState().setTransactionsError(null)
    return transactions
  }, [])

  // ── Account balance ─────────────────────────────

  const getAccountBalance = useCallback(async (accountId: string): Promise<number> => {
    const { balance } = await api.get<{ balance: number }>(`/accounts/${accountId}/balance`)
    return balance
  }, [])

  // C1: all visible account balances in one request, keyed by account id.
  const getAccountBalances = useCallback(async (): Promise<Record<string, number>> => {
    const rows = await api.get<{ id: string; balance: number }[]>('/accounts/balances')
    return Object.fromEntries(rows.map((r) => [r.id, r.balance]))
  }, [])

  // ── Account CRUD ────────────────────────────────

  const addAccount = useCallback(async (data: AccountInput): Promise<Account> => {
    const row = await api.post<AccountRow>('/accounts', data)
    const account = mapAccount(row)
    useWalletStore.getState().addAccount(account)
    return account
  }, [])

  const updateAccount = useCallback(async (id: string, data: Partial<AccountInput>): Promise<void> => {
    const row = await api.patch<AccountRow>(`/accounts/${id}`, data)
    const mapped = mapAccount(row)
    useWalletStore.getState().updateAccount(id, mapped)
  }, [])

  const deleteAccount = useCallback(async (id: string): Promise<void> => {
    // CASCADE will delete transactions automatically
    await api.delete(`/accounts/${id}`)
    const s = useWalletStore.getState()
    s.removeAccount(id)
    // B-17: mirror the DB cascade so store-derived summaries don't count ghost
    // rows before the next fetch — drop this account's transactions, and null
    // out any transfer that pointed at it (destination_account_id ON DELETE SET NULL).
    s.setTransactions(
      s.transactions
        .filter((t) => t.accountId !== id)
        .map((t) => (t.destinationAccountId === id ? { ...t, destinationAccountId: null } : t)),
    )
  }, [])

  // ── Transaction CRUD ────────────────────────────

  const addTransaction = useCallback(async ({ ruleSplit, applyRules, ...input }: TransactionInput): Promise<Transaction> => {
    const data = applyRules ? await withRules(input, useWalletStore.getState().categories) : input
    const row = await api.post<TransactionRow>('/transactions', {
      ...data,
      date: data.date ?? todayISO(),
      tag: JSON.stringify(data.tags ?? []),
    })
    const transaction = mapTransaction(row)
    // A write echo has no is_refund column; derive it as the list route does.
    transaction.isRefund = isRefundOf(transaction, useWalletStore.getState().categories)
    useWalletStore.getState().addTransaction(transaction)
    if (ruleSplit) await applyRuleSplit(transaction.id, transaction.amount, transaction.merchant, ruleSplit)
    return transaction
  }, [])

  const updateTransaction = useCallback(async (id: string, { ruleSplit, ...data }: Partial<TransactionInput>): Promise<void> => {
    const payload: Record<string, unknown> = { ...data }
    if ('tags' in data) {
      payload.tag = JSON.stringify(data.tags ?? [])
      delete payload.tags
    }
    const row = await api.patch<TransactionRow>(`/transactions/${id}`, payload)
    const updated = mapTransaction(row)
    updated.isRefund = isRefundOf(updated, useWalletStore.getState().categories)
    useWalletStore.getState().updateTransaction(id, updated)
    if (ruleSplit) await applyRuleSplit(id, updated.amount, updated.merchant, ruleSplit)
  }, [])

  const deleteTransaction = useCallback(async (id: string): Promise<void> => {
    await api.delete(`/transactions/${id}`)
    useWalletStore.getState().removeTransaction(id)
  }, [])

  /**
   * Apply a category and/or a tag change to many transactions in one request.
   * Returns what the server actually did — `skippedTransfers` is not an error:
   * transfers carry neither field (§9.2), so they are passed over rather than
   * failing a selection that happens to include one.
   *
   * The caller reloads the list afterwards; nothing is written to the store
   * here, because a bulk edit can move rows in or out of the active filter
   * (re-categorising is often done *while* filtered by category).
   */
  const bulkUpdateTransactions = useCallback(
    async (
      ids: string[],
      changes: { categoryId?: string | null; tags?: { mode: 'add' | 'replace' | 'remove'; values: string[] } },
    ): Promise<{ updated: number; skippedTransfers: number }> =>
      api.post<{ updated: number; skippedTransfers: number }>('/transactions/bulk-update', {
        ids,
        ...changes,
      }),
    [],
  )

  // Merge two rows (one expense + one matching income on another account) into
  // a single transfer. The server decides which row survives; both originals
  // are dropped from the store and the merged transfer added back.
  const linkTransfer = useCallback(async (id: string, twinId: string): Promise<Transaction> => {
    const row = await api.post<TransactionRow>(`/transactions/${id}/link-transfer`, { twinId })
    const merged = mapTransaction(row)
    const s = useWalletStore.getState()
    s.setTransactions(s.transactions.filter((t) => t.id !== id && t.id !== twinId))
    s.addTransaction(merged)
    return merged
  }, [])

  // ── Batch import ────────────────────────────────

  const importTransactions = useCallback(async (
    transactions: TransactionInput[],
    batch?: { sourceName: string; kind: 'csv' | 'photo' },
  ): Promise<Transaction[]> => {
    if (transactions.length === 0) return []

    const payload = transactions.map((data) => ({
      ...data,
      date: data.date ?? todayISO(),
      tag: JSON.stringify(data.tags ?? []),
    }))
    const rows = await api.post<TransactionRow[]>('/transactions/import', batch ? { rows: payload, batch } : payload)

    const { categories } = useWalletStore.getState()
    const mapped = rows.map((row) => { const t = mapTransaction(row); t.isRefund = isRefundOf(t, categories); return t })
    for (const t of mapped) {
      useWalletStore.getState().addTransaction(t)
    }

    // The batch preserves statement order (D1 `batch()` runs sequentially and
    // RETURNING rows back in the order submitted), so index i of the response
    // is the transaction created from inputs[i] — callers that need to attach
    // a side effect (e.g. a rule-driven split) per imported row rely on this.
    return mapped
  }, [])

  // ── Budget CRUD ─────────────────────────────────

  const loadBudgets = useCallback(async () => {
    const rows = await api.get<BudgetRow[]>('/budgets')
    const budgets = rows.map(mapBudget)
    useWalletStore.getState().setBudgets(budgets)
    return budgets
  }, [])

  const addBudget = useCallback(async (data: BudgetInput): Promise<Budget> => {
    const row = await api.post<BudgetRow>('/budgets', data)
    const budget = mapBudget(row)
    useWalletStore.getState().addBudget(budget)
    return budget
  }, [])

  const updateBudget = useCallback(async (id: string, data: Partial<BudgetInput>): Promise<void> => {
    const row = await api.patch<BudgetRow>(`/budgets/${id}`, data)
    useWalletStore.getState().updateBudget(id, mapBudget(row))
  }, [])

  const deleteBudget = useCallback(async (id: string): Promise<void> => {
    await api.delete(`/budgets/${id}`)
    useWalletStore.getState().removeBudget(id)
  }, [])

  // B-15 residual: server-computed spending per category for the given month
  // (YYYY-MM), using each transaction's EFFECTIVE amount (the caller's own
  // share_amount when split, else the full amount) instead of the raw amount,
  // which would double-count for a split expense.
  const getBudgetSpending = useCallback(async (month: string): Promise<Map<string, number>> => {
    const rows = await api.get<{ categoryId: string; spent: number }[]>(
      `/budgets/spending?month=${encodeURIComponent(month)}`,
    )
    return new Map(rows.map((r) => [r.categoryId, r.spent]))
  }, [])

  // FEAT-066: the Budgets page's "Rolling 30d" toggle — an explicit date
  // range instead of a calendar month. Same effective-amount accounting as
  // getBudgetSpending above, just a different window shape.
  const getBudgetSpendingRange = useCallback(async (from: string, to: string): Promise<Map<string, number>> => {
    const rows = await api.get<{ categoryId: string; spent: number }[]>(
      `/budgets/spending?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    )
    return new Map(rows.map((r) => [r.categoryId, r.spent]))
  }, [])

  // FEAT-018: per-category spend for each of the last `months` — the input
  // the suggestions engine (modules/wallet/budgets/insights.ts) and the
  // budget-vs-actual chart both need. Nested by category first, then month,
  // since every consumer asks "this category, across months" rather than
  // "this month, across categories" (that's what getBudgetSpending is for).
  const getBudgetSpendingHistory = useCallback(async (months = 6): Promise<Map<string, Map<string, number>>> => {
    const rows = await api.get<{ month: string; categoryId: string; spent: number }[]>(
      `/budgets/spending-history?months=${months}`,
    )
    const byCategory = new Map<string, Map<string, number>>()
    for (const r of rows) {
      if (!byCategory.has(r.categoryId)) byCategory.set(r.categoryId, new Map())
      byCategory.get(r.categoryId)!.set(r.month, r.spent)
    }
    return byCategory
  }, [])

  // ── Recurring CRUD ───────────────────────────────

  const loadRecurringTransactions = useCallback(async () => {
    const rows = await api.get<RecurringRow[]>('/recurring-transactions')
    const rts = rows.map(mapRecurring)
    useWalletStore.getState().setRecurringTransactions(rts)
    return rts
  }, [])

  const addRecurringTransaction = useCallback(async (data: RecurringInput): Promise<RecurringTransaction> => {
    const row = await api.post<RecurringRow>('/recurring-transactions', data)
    const rt = mapRecurring(row)
    useWalletStore.getState().addRecurringTransaction(rt)
    return rt
  }, [])

  const updateRecurringTransaction = useCallback(async (id: string, data: Partial<RecurringInput>): Promise<void> => {
    const row = await api.patch<RecurringRow>(`/recurring-transactions/${id}`, data)
    useWalletStore.getState().updateRecurringTransaction(id, mapRecurring(row))
  }, [])

  const deleteRecurringTransaction = useCallback(async (id: string): Promise<void> => {
    await api.delete(`/recurring-transactions/${id}`)
    useWalletStore.getState().removeRecurringTransaction(id)
  }, [])

  // Post a single rule immediately and advance its schedule one period.
  // `force` posts even when the server finds the same bill already in the ledger (BUG-029).
  const postRecurringNow = useCallback(async (id: string, force = false): Promise<void> => {
    const row = await api.post<RecurringRow>(`/recurring-transactions/${id}/post`, force ? { force: true } : {})
    useWalletStore.getState().updateRecurringTransaction(id, mapRecurring(row))
  }, [])

  // ── Goal CRUD ────────────────────────────────────

  const loadGoals = useCallback(async () => {
    const rows = await api.get<GoalRow[]>('/goals')
    const goals = rows.map(mapGoal)
    useWalletStore.getState().setGoals(goals)
    return goals
  }, [])

  const addGoal = useCallback(async (data: GoalInput): Promise<Goal> => {
    const row = await api.post<GoalRow>('/goals', data)
    const goal = mapGoal(row)
    useWalletStore.getState().addGoal(goal)
    return goal
  }, [])

  const updateGoal = useCallback(async (id: string, data: Partial<GoalInput>): Promise<void> => {
    const row = await api.patch<GoalRow>(`/goals/${id}`, data)
    useWalletStore.getState().updateGoal(id, mapGoal(row))
  }, [])

  // FEAT-067: monthly net inflow per goal-linked account, driving the funding
  // rate, paused state, "Added this month," and the trajectory chart. No
  // store slice — callers (GoalsPage) hold it locally and re-fetch on demand.
  // Throws on failure; the caller is responsible for toasting (CLAUDE.md §2
  // rule 10) and falling back to '—' rather than zeros.
  const loadGoalFlows = useCallback(async (): Promise<GoalFlow[]> => {
    return api.get<GoalFlowRow[]>('/goals/flows')
  }, [])

  const deleteGoal = useCallback(async (id: string): Promise<void> => {
    await api.delete(`/goals/${id}`)
    useWalletStore.getState().removeGoal(id)
  }, [])

  // ── Export ───────────────────────────────────────

  /**
   * Export a specific set of transactions (by ID) as CSV or JSON.
   * C4: fetches joined rows from the server export route with the active
   * filters (incl. `q`), so the file always matches the filtered view and
   * category/account names come from one query instead of store lookups.
   */
  const exportTransactions = useCallback(async (format: 'csv' | 'json', ids: string[]): Promise<void> => {
    if (ids.length === 0) return
    const { filters } = useWalletStore.getState()
    const qs = new URLSearchParams()
    if (filters.dateFrom) qs.set('dateFrom', filters.dateFrom)
    if (filters.dateTo) qs.set('dateTo', filters.dateTo)
    for (const t of filters.type) qs.append('type', t)
    for (const id of filters.categoryId) qs.append('categoryId', id)
    for (const id of filters.accountId) qs.append('accountId', id)
    for (const t of filters.tags) qs.append('tags', t)
    if (filters.q) qs.set('q', filters.q)
    // §1.2: pass the active view so shared-in rows visible on screen are not
    // silently dropped from the export by the server's own-rows-only default.
    for (const v of filters.view) qs.append('view', v)
    // Restrict to the user's selection within the filtered view (stale IDs
    // that no longer match the filters are excluded server-side).
    qs.set('ids', ids.join(','))

    const rows = await api.get<ExportRow[]>(`/transactions/export?${qs.toString()}`)
    const filename = `daybook-transactions-${todayISO()}.${format}`

    if (format === 'csv') {
      const header = 'date,merchant,description,amount,type,category,account,tags'
      const quote = (s: string) => `"${s.replace(/"/g, '""')}"`
      const csvRows = rows.map((r) =>
        [
          r.date,
          quote(r.merchant ?? ''),
          quote(r.description ?? ''),
          r.amount,
          r.type,
          quote(r.category_name ?? ''),
          quote(r.account_name ?? ''),
          quote(parseTags(r.tag).join(', ')),
        ].join(','),
      )
      triggerDownload([header, ...csvRows].join('\n'), filename, 'text/csv')
    } else {
      const json = rows.map((r) => ({
        date: r.date,
        merchant: r.merchant ?? '',
        description: r.description ?? '',
        amount: r.amount,
        type: r.type,
        category: r.category_name,
        account: r.account_name ?? '',
        tags: parseTags(r.tag),
      }))
      triggerDownload(JSON.stringify(json, null, 2), filename, 'application/json')
    }
  }, [])

  // ── Summary helpers ─────────────────────────────

  const getFilteredSummary = useCallback(() => {
    const { transactions } = useWalletStore.getState()
    let totalIncome = 0
    let totalExpense = 0

    for (const t of transactions) {
      // §3: countableAmount, not t.amount — it nets off what others have settled
      // and drops the creditor's incoming leg. t.amount remains the ledger truth
      // and is what balances are built from.
      // BUG-024: a refund lowers spending rather than counting as income.
      totalIncome += incomeAmount(t)
      totalExpense += spendAmount(t)
      // transfers excluded from totals
    }

    return {
      totalIncome,
      totalExpense,
      net: totalIncome - totalExpense,
    }
  }, [])

  return {
    // State
    accounts: store.accounts,
    transactions: store.transactions,
    categories: store.categories,
    budgets: store.budgets,
    recurringTransactions: store.recurringTransactions,
    goals: store.goals,
    tags: store.tags,
    filters: store.filters,
    setFilters: store.setFilters,

    // Load
    loadAccounts,
    loadTransactions,
    loadCategories,
    loadTags,
    loadBudgets,
    loadRecurringTransactions,
    loadGoals,

    // Balance
    getAccountBalance,
    getAccountBalances,

    // Account CRUD
    addAccount,
    updateAccount,
    deleteAccount,

    // Transaction CRUD
    addTransaction,
    updateTransaction,
    deleteTransaction,
    bulkUpdateTransactions,
    linkTransfer,

    // Batch
    importTransactions,

    // Budget CRUD
    addBudget,
    updateBudget,
    deleteBudget,
    getBudgetSpending,
    getBudgetSpendingRange,
    getBudgetSpendingHistory,

    // Recurring CRUD
    addRecurringTransaction,
    updateRecurringTransaction,
    deleteRecurringTransaction,
    postRecurringNow,

    // Goal CRUD
    addGoal,
    updateGoal,
    deleteGoal,
    loadGoalFlows,

    // Category CRUD
    addCategory,
    deleteCategory,
    getCategoryUsage,

    // Export
    exportTransactions,

    // Summary
    getFilteredSummary,
  }
}

export type { AccountInput, TransactionInput, TransactionFilters, BudgetInput, RecurringInput }

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
