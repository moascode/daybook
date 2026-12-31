export interface Account {
  id: string
  name: string
  description: string
  currency: string
  type: 'cash' | 'card' | 'e-wallet' | 'bank' | 'investment' | 'other'
  color: string
  icon: string
  openingBalance: number
  /** Card accounts only — used for a utilization bar instead of a sparkline. null when not set. */
  creditLimit: number | null
  /** Card accounts only — day of month (1-31) the statement closes. Drives the "Statement <date>" foot-row label. null when not set. */
  statementDay: number | null
  /** Last 4 digits of the card/account number, or '' when unset. Used to auto-resolve a captured payment to this account by matching the end of the issuer's card string. */
  last4: string
  createdAt: string
  // Sharing — populated when the account is shared-in from another user
  isShared?: boolean
  sharedByUserId?: string | null
  sharedByUsername?: string | null
  canWrite?: number  // 0 | 1; only on shared-in accounts
}

export type TransactionType = 'income' | 'expense' | 'transfer'

export interface Transaction {
  id: string
  accountId: string
  destinationAccountId: string | null
  date: string
  merchant: string
  description: string
  amount: number
  type: TransactionType
  categoryId: string | null
  tags: string[]
  importHash: string
  createdAt: string
  updatedAt: string
  hasSplits?: boolean
  // What this transaction actually cost the viewer (docs/archive/split-settlement-plan.md
  // §3): the ledger `amount` less whatever others have settled on it, and 0 for
  // a transaction the viewer does not own. `amount` stays the ledger truth and
  // drives balances; `effectiveAmount` drives income/expense totals.
  effectiveAmount: number
  // The creditor's incoming settlement leg. Moves the balance, never counted as
  // income — their expense already fell by the settled amount, so counting the
  // arrival too would correct the same money twice. The debtor's outgoing
  // payment is NOT flagged: it is a normal expense (§3).
  isBalanceOnly: boolean
  // A real expense that moved no money: a debt discharged by netting rather than
  // by cash. Counts as spending everywhere EXCEPT the account balance.
  isNonCash: boolean
  // BUG-024: income filed under an expense category. It lowers that category's
  // spending and is never income. Optional: write echoes may not carry it.
  isRefund?: boolean
}

export interface Category {
  id: string
  name: string
  icon: string
  color: string
  type: 'income' | 'expense' | 'both'
}

export interface Budget {
  id: string
  categoryId: string
  limitAmount: number
  /** FEAT-066: fold last month's unused limit into this month's effective limit. See insights.ts effectiveLimit(). */
  rolloverEnabled: boolean
  createdAt: string
  updatedAt: string
}

export type RecurrenceFrequency = 'weekly' | 'monthly'

export interface RecurringTransaction {
  id: string
  accountId: string
  amount: number
  merchant: string
  type: TransactionType
  categoryId: string | null
  frequency: RecurrenceFrequency
  nextDueDate: string
  /** FEAT-068: paused rules post nothing, notify nothing and count in no total. */
  paused: boolean
  /** FEAT-068: the amount before the most recent edit that changed it, or null if never edited. */
  previousAmount: number | null
  /** FEAT-068: YYYY-MM-DD the amount was last changed via PATCH, or null if never edited. */
  amountChangedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface Goal {
  id: string
  name: string
  targetAmount: number
  accountId: string
  /** FEAT-067: optional target date (YYYY-MM-DD) driving On track / Behind / Ahead status. null when unset. */
  targetDate: string | null
  /** FEAT-067: optional card subtitle, trimmed, <= 80 chars. '' stored as null. */
  note: string | null
  createdAt: string
  updatedAt: string
}

/**
 * FEAT-067: one goal-linked account's net inflow for one calendar month.
 * `net` = income - expense - transfers out + transfers in, excluding
 * is_non_cash rows (the same arms GET /accounts/balances sums), bucketed
 * by month. Drives funding rate, paused state, "Added this month," and
 * the Total saved trajectory chart.
 */
export interface GoalFlow {
  accountId: string
  month: string // YYYY-MM
  net: number
}

export interface DailyGroup {
  date: string
  transactions: Transaction[]
  totalIncome: number
  totalExpense: number
}

/**
 * A caller's own ordered auto-categorise/auto-tag/auto-split rule
 * (worker/routes/rules.ts, migration 0033_account_last4_rules.sql). Matching
 * against an incoming/review-table row is pure client logic — see
 * `matchRule` in `src/lib/rules.ts`.
 */
export interface TransactionRule {
  id: string
  name: string
  position: number
  enabled: boolean
  matchAccountId: string | null
  matchCategoryId: string | null
  matchMerchant: string
  /** Case-insensitive "contains" on the transaction's description. '' = no condition. */
  matchDescription: string
  /** Matches when the transaction carries ANY of these tags. [] = no condition. */
  matchTags: string[]
  /** Skips a transaction in ANY of these categories. [] = excludes nothing. */
  excludeCategoryIds: string[]
  /** Skips a transaction carrying ANY of these tags. [] = excludes nothing. */
  excludeTags: string[]
  setCategoryId: string | null
  addTags: string[]
  splitUserId: string | null
  splitPercent: number | null
  createdAt: string
  updatedAt: string
}

/** One committed import (worker/routes/imports.ts, migration 0034_import_batches.sql). */
export interface ImportBatch {
  id: string
  accountId: string
  accountName: string
  accountColor: string
  accountLast4: string
  sourceName: string
  kind: 'csv' | 'photo'
  movedAt: string | null
  /** SQLite UTC `YYYY-MM-DD HH:MM:SS`. */
  createdAt: string
  rowCount: number
  /** Gross income minus expense, as on the statement — transfers excluded. */
  net: number
  dateFrom: string | null
  dateTo: string | null
}
