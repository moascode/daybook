import { create } from 'zustand'
import { monthRange } from '@/lib/utils'
import type { Account, Transaction, Category, Budget, RecurringTransaction, Goal } from '@/types/wallet.types'

interface WalletFilters {
  dateFrom: string
  dateTo: string
  // Multi-select: empty array = no restriction ("All"). Each may also carry
  // the '__uncategorised__' sentinel (categoryId only) alongside real ids.
  type: Array<'income' | 'expense' | 'transfer'>
  categoryId: string[]
  accountId: string[]
  tags: string[]
  view: Array<'mine' | 'shared-with-me' | 'shared-with-others'>
  q: string // B1: free-text search on merchant/description
}

interface WalletState {
  accounts: Account[]
  transactions: Transaction[]
  categories: Category[]
  budgets: Budget[]
  recurringTransactions: RecurringTransaction[]
  goals: Goal[]
  tags: string[]
  filters: WalletFilters
  // Bumped to signal that server-side data changed out-of-band (e.g. recurring
  // rules auto-posted on boot) so mounted pages re-fetch.
  dataVersion: number
  /** BUG-036: the last transactions load failed — `transactions` is stale. */
  transactionsError: string | null

  invalidate: () => void
  setTransactionsError: (message: string | null) => void
  setAccounts: (accounts: Account[]) => void
  setTransactions: (transactions: Transaction[]) => void
  setCategories: (categories: Category[]) => void
  setTags: (tags: string[]) => void
  setBudgets: (budgets: Budget[]) => void
  setRecurringTransactions: (rts: RecurringTransaction[]) => void
  setGoals: (goals: Goal[]) => void
  setFilters: (filters: Partial<WalletFilters>) => void
  addAccount: (account: Account) => void
  updateAccount: (id: string, updates: Partial<Account>) => void
  removeAccount: (id: string) => void
  addTransaction: (transaction: Transaction) => void
  updateTransaction: (id: string, updates: Partial<Transaction>) => void
  removeTransaction: (id: string) => void
  addBudget: (budget: Budget) => void
  updateBudget: (id: string, updates: Partial<Budget>) => void
  removeBudget: (id: string) => void
  addRecurringTransaction: (rt: RecurringTransaction) => void
  updateRecurringTransaction: (id: string, updates: Partial<RecurringTransaction>) => void
  removeRecurringTransaction: (id: string) => void
  addGoal: (goal: Goal) => void
  updateGoal: (id: string, updates: Partial<Goal>) => void
  removeGoal: (id: string) => void
}

function getDefaultFilters(): WalletFilters {
  return {
    ...monthRange(0),
    type: [],
    categoryId: [],
    accountId: [],
    tags: [],
    view: [],
    q: '', // B1: search query
  }
}

export const useWalletStore = create<WalletState>((set) => ({
  accounts: [],
  transactions: [],
  categories: [],
  budgets: [],
  recurringTransactions: [],
  goals: [],
  tags: [],
  filters: getDefaultFilters(),
  dataVersion: 0,
  transactionsError: null,

  invalidate: () => set((s) => ({ dataVersion: s.dataVersion + 1 })),
  setTransactionsError: (transactionsError) => set({ transactionsError }),
  setAccounts: (accounts) => set({ accounts }),
  setTransactions: (transactions) => set({ transactions }),
  setCategories: (categories) => set({ categories }),
  setTags: (tags) => set({ tags }),
  setBudgets: (budgets) => set({ budgets }),
  setRecurringTransactions: (rts) => set({ recurringTransactions: rts }),
  setGoals: (goals) => set({ goals }),
  setFilters: (updates) =>
    set((s) => ({ filters: { ...s.filters, ...updates } })),

  addAccount: (account) =>
    set((s) => ({ accounts: [...s.accounts, account] })),
  updateAccount: (id, updates) =>
    set((s) => ({
      accounts: s.accounts.map((a) => (a.id === id ? { ...a, ...updates } : a)),
    })),
  removeAccount: (id) =>
    set((s) => ({ accounts: s.accounts.filter((a) => a.id !== id) })),

  addTransaction: (transaction) =>
    set((s) => ({ transactions: [...s.transactions, transaction] })),
  updateTransaction: (id, updates) =>
    set((s) => ({
      transactions: s.transactions.map((t) =>
        t.id === id ? { ...t, ...updates } : t,
      ),
    })),
  removeTransaction: (id) =>
    set((s) => ({
      transactions: s.transactions.filter((t) => t.id !== id),
    })),

  addBudget: (budget) =>
    set((s) => ({ budgets: [...s.budgets, budget] })),
  updateBudget: (id, updates) =>
    set((s) => ({
      budgets: s.budgets.map((b) => (b.id === id ? { ...b, ...updates } : b)),
    })),
  removeBudget: (id) =>
    set((s) => ({ budgets: s.budgets.filter((b) => b.id !== id) })),

  addRecurringTransaction: (rt) =>
    set((s) => ({ recurringTransactions: [...s.recurringTransactions, rt] })),
  updateRecurringTransaction: (id, updates) =>
    set((s) => ({
      recurringTransactions: s.recurringTransactions.map((r) =>
        r.id === id ? { ...r, ...updates } : r,
      ),
    })),
  removeRecurringTransaction: (id) =>
    set((s) => ({
      recurringTransactions: s.recurringTransactions.filter((r) => r.id !== id),
    })),

  addGoal: (goal) =>
    set((s) => ({ goals: [...s.goals, goal] })),
  updateGoal: (id, updates) =>
    set((s) => ({
      goals: s.goals.map((g) => (g.id === id ? { ...g, ...updates } : g)),
    })),
  removeGoal: (id) =>
    set((s) => ({ goals: s.goals.filter((g) => g.id !== id) })),
}))
