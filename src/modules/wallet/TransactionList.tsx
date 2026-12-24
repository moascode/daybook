import { Fragment, useEffect, useMemo, useRef } from 'react'
import { format, parseISO } from 'date-fns'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Trash2, ArrowRightLeft, Bookmark, CircleDashed, Pencil, Scissors, Users, MoreHorizontal } from 'lucide-react'
import { cn, formatMYR } from '@/lib/utils'
import { CategoryIcon, categoryTint, resolveCategoryIconKey } from '@/lib/categoryIcon'
import { incomeAmount, spendAmount } from '@/hooks/useWallet'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ReviewBookmarkMarker } from '@/modules/wallet/ReviewBookmarkMarker'
import type { ReviewBookmarks } from '@/hooks/useReviewBookmark'
import type { Transaction, Account, Category, DailyGroup } from '@/types/wallet.types'

interface TransactionListProps {
  transactions: Transaction[]
  accounts: Account[]
  categories: Category[]
  onEdit?: (transaction: Transaction) => void
  onDelete?: (transaction: Transaction) => void
  onSplit?: (transaction: Transaction) => void
  selectedIds?: Set<string>
  onToggleSelect?: (id: string) => void
  /** Selects/clears every selectable transaction in one day at once — the
   *  day-header checkbox. Receives the day's own selectable id list so the
   *  caller doesn't need to recompute per-row write permissions itself. */
  onToggleDay?: (ids: string[]) => void
  /** Row to ring and scroll to — set by /wallet?txn=<id> deep links. */
  highlightId?: string
  /** Commented bookmarks, drawn as a line under their row. Offered on every row,
   *  read-only ones included: they change nothing on the transaction itself. */
  bookmarks?: ReviewBookmarks
  /** Forces every row read-only regardless of account permissions — for a
   *  summary surface (e.g. the dashboard's "Recent activity") that should
   *  never offer edit/delete/split. */
  readOnly?: boolean
  /** Set false to omit the day-net pill — for a truncated list (e.g. a
   *  5-row "recent activity" slice) where a partial day's total would
   *  disagree with the same date's total on the full /wallet list.
   *  Day headers (the date itself) still render either way. */
  showDayTotals?: boolean
  /** Day-group order — and, since groups are built by iterating `transactions`
   *  in the order given, the order of rows within each day too. Callers that
   *  want oldest-first must pass an already-reversed `transactions` array;
   *  this only controls which end of the date range groups sort to. */
  sortDir?: 'newest' | 'oldest'
}

// Mirrors TransactionRow's own readOnly check — a read-only shared-in row
// (viewer lacks canWrite) is never selectable, whole-list forcedReadOnly or not.
function isSelectableRow(transaction: Transaction, accounts: Account[], forcedReadOnly?: boolean): boolean {
  if (forcedReadOnly) return false
  const account = accounts.find((a) => a.id === transaction.accountId)
  return !(account?.isShared && account.canWrite !== 1)
}

function groupByDay(transactions: Transaction[], sortDir: 'newest' | 'oldest' = 'newest'): DailyGroup[] {
  const grouped = new Map<string, Transaction[]>()

  for (const t of transactions) {
    const existing = grouped.get(t.date)
    if (existing) {
      existing.push(t)
    } else {
      grouped.set(t.date, [t])
    }
  }

  const groups: DailyGroup[] = []
  for (const [date, txns] of grouped) {
    let totalIncome = 0
    let totalExpense = 0
    for (const t of txns) {
      // §3: day totals use the viewer's countable amount, matching the summary
      // row above the list. The per-row figure still shows the ledger amount.
      totalIncome += incomeAmount(t)
      totalExpense += spendAmount(t)
      // transfers excluded
    }
    groups.push({ date, transactions: txns, totalIncome, totalExpense })
  }

  groups.sort((a, b) => (sortDir === 'oldest' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)))
  return groups
}

function TransactionRow({
  transaction,
  accounts,
  categories,
  onEdit,
  onSplit,
  onDelete,
  bookmarks,
  isSelected,
  onToggleSelect,
  highlighted,
  forcedReadOnly,
}: {
  transaction: Transaction
  accounts: Account[]
  categories: Category[]
  onEdit?: (t: Transaction) => void
  onSplit?: (t: Transaction) => void
  onDelete?: (t: Transaction) => void
  bookmarks?: ReviewBookmarks
  isSelected?: boolean
  onToggleSelect?: (id: string) => void
  highlighted?: boolean
  forcedReadOnly?: boolean
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const bookmarkPickedRef = useRef(false)

  // Bring a deep-linked row into view. Arriving from the Shared page the target
  // can be far down a list widened to all time, so landing at the top of it
  // looks the same as landing on the wrong page.
  useEffect(() => {
    if (highlighted) rowRef.current?.scrollIntoView({ block: 'center' })
  }, [highlighted])
  const account = accounts.find((a) => a.id === transaction.accountId)
  const destAccount = transaction.destinationAccountId
    ? accounts.find((a) => a.id === transaction.destinationAccountId)
    : null
  const category = transaction.categoryId
    ? categories.find((c) => c.id === transaction.categoryId)
    : null
  const isOnSharedAccount = account?.isShared
  // Read-only shared-in account: edit/delete/split would always 403, so the row
  // exposes no mutating affordances and isn't clickable-to-edit.
  const readOnly = forcedReadOnly || !!(account?.isShared && account.canWrite !== 1)

  // Only when the two genuinely differ, and never on transfers (excluded from
  // income/expense totals anyway, so "your share" would be meaningless). A
  // half-cent tolerance keeps rounding noise from adding a line to every row.
  const showsShare =
    transaction.type !== 'transfer' &&
    Math.abs(transaction.effectiveAmount - transaction.amount) > 0.005

  const amountColor =
    transaction.type === 'income'
      ? 'text-positive-600'
      : transaction.type === 'expense'
        ? 'text-red-600'
        : 'text-blue-600'

  const amountPrefix =
    transaction.type === 'income' ? '+' : transaction.type === 'expense' ? '-' : ''

  // The checkbox is always there and handles its own click (stopPropagation
  // below) — the row body's click is always "open Edit", never "toggle
  // select". Same split Gmail/Drive use: the row is the primary action, the
  // checkbox is a separate, deliberate target.
  function handleRowClick() {
    if (!readOnly) onEdit?.(transaction)
  }

  function handleRowKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    // Nested action buttons handle their own keys; only act on the row itself.
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      handleRowClick()
    }
  }

  return (
    <div
      ref={rowRef}
      data-testid="transaction-row"
      data-highlighted={highlighted ? 'true' : undefined}
      role={!readOnly ? 'button' : undefined}
      tabIndex={!readOnly ? 0 : undefined}
      aria-label={!readOnly ? `Edit transaction ${transaction.merchant || transaction.description || 'Untitled'}` : undefined}
      className={cn(
        'group trow',
        !readOnly && 'cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500',
        isSelected ? 'bg-brand-50' : 'hover:bg-surface-sunken',
        highlighted && 'ring-2 ring-inset ring-brand-400 bg-brand-50/40',
      )}
      onClick={!readOnly ? handleRowClick : undefined}
      onKeyDown={!readOnly ? handleRowKeyDown : undefined}
    >
      <div className="tlead">
        {/* Checkbox always present (not read-only) — clicking it selects,
            independent of the row's own click-to-edit. Sits beside the type
            avatar, not replacing it: income/expense/transfer stays glanceable
            regardless of selection state. */}
        {!readOnly && onToggleSelect && (
          <input
            type="checkbox"
            checked={isSelected ?? false}
            onChange={() => onToggleSelect(transaction.id)}
            onClick={(e) => e.stopPropagation()}
            className="h-4 w-4 flex-shrink-0 rounded border-line-strong text-brand-600 cursor-pointer"
            aria-label={`Select ${transaction.merchant || transaction.description || 'transaction'}`}
          />
        )}
        <CategoryAvatar transactionType={transaction.type} category={category} />

        {/* Name + secondary details */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="tname">
              {transaction.merchant || transaction.description || 'Untitled'}
            </span>
            {transaction.hasSplits && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600">
                <Users className="h-2.5 w-2.5" />
                Split
              </span>
            )}
          </div>
          <div className="tsub flex items-center gap-2">
            {isOnSharedAccount && account?.sharedByUsername && (
              <span className="rounded-full bg-purple-50 px-1.5 py-0.5 text-[10px] text-purple-600 font-medium">
                {account.sharedByUsername}
              </span>
            )}
            {destAccount && (
              <>
                <ArrowRightLeft className="h-3 w-3" />
                <span data-testid="transaction-row-dest-account">{destAccount.name}</span>
              </>
            )}
            {transaction.description && transaction.merchant && (
              <span className="truncate">- {transaction.description}</span>
            )}
            {transaction.tags.map((tag) => (
              <Badge key={tag} variant="default" className="text-[10px]">
                {tag}
              </Badge>
            ))}
          </div>
        </div>
      </div>

      {/* Category */}
      <div className="tmeta col-hide-md col-mobile-hide">
        {category && (
          <Badge color={category.color} data-testid="transaction-row-category">
            {category.name}
          </Badge>
        )}
      </div>

      {/* Account */}
      <div className="tmeta col-mobile-hide">
        {account && <span data-testid="transaction-row-account">{account.name}</span>}
      </div>

      {/* Amount — ledger figure, with what it actually cost you underneath when
          the two differ. The ledger amount is never hidden: it is what left the
          account, and reconciling against a statement needs it. The second line
          is what the summary, dashboard and budgets are counting (§3). */}
      <span data-testid="transaction-row-amount" className={cn('amt', amountColor)}>
        {amountPrefix}{formatMYR(transaction.amount)}
        {showsShare && (
          <span className="block text-[11px] font-normal text-fg-faint" data-testid="effective-amount">
            your share {formatMYR(transaction.effectiveAmount)}
          </span>
        )}
      </span>

      {/* Row actions — a read-only shared row offers only the bookmark.
          A single "More" trigger (mockup parity: proposal-v2/transactions.html
          uses one ⋯ icon-btn per row, not a row of separate icons) opening a
          dropdown with Split/Edit/Delete — same actions as before, one entry
          point instead of three always-visible buttons. */}
      {(!readOnly || bookmarks) && (
        <div
          className="trow-actions flex-shrink-0 items-center gap-0.5 text-fg-faint transition-colors group-hover:text-fg-muted"
          onClick={(e) => e.stopPropagation()}
        >
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="rounded text-fg-faint hover:bg-surface-hover hover:text-fg-muted md:h-[34px] md:w-[34px] transition-transform hover:scale-[1.08] active:scale-[0.94]"
                aria-label="Transaction options"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenu.Trigger>

            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className="z-50 min-w-[180px] overflow-hidden rounded-xl border border-line bg-surface-raised p-1 shadow-xl shadow-line/60 animate-in fade-in-0 zoom-in-95"
                sideOffset={4}
                align="end"
                onCloseAutoFocus={(e) => {
                  // Opened only now: the menu holds focus until it has closed,
                  // so a comment box opened any earlier would lose it.
                  if (!bookmarkPickedRef.current) return
                  bookmarkPickedRef.current = false
                  e.preventDefault()
                  void bookmarks?.openBookmark({
                    id: transaction.id,
                    date: transaction.date,
                    title: transaction.merchant || transaction.description || 'Untitled',
                  })
                }}
              >
                {bookmarks && (
                  <DropdownMenu.Item
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-fg-muted outline-none hover:bg-surface-sunken focus:bg-surface-sunken"
                    onSelect={() => {
                      bookmarkPickedRef.current = true
                    }}
                  >
                    <Bookmark className="h-3.5 w-3.5 text-fg-faint" />
                    {bookmarks.bookmarks.some((b) => b.id === transaction.id) ? 'Edit bookmark' : 'Bookmark'}
                  </DropdownMenu.Item>
                )}
                {/* U-6: hide split on transfers. U-07: hide it entirely when
                    the user has no household group to split with (onSplit is
                    undefined). */}
                {!readOnly && transaction.type !== 'transfer' && onSplit && (
                  <DropdownMenu.Item
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-fg-muted outline-none hover:bg-surface-sunken focus:bg-surface-sunken"
                    data-testid="split-transaction-btn"
                    onSelect={() => onSplit(transaction)}
                  >
                    <Scissors className="h-3.5 w-3.5 text-fg-faint" />
                    Split transaction
                  </DropdownMenu.Item>
                )}
                {!readOnly && <>
                <DropdownMenu.Item
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-fg-muted outline-none hover:bg-surface-sunken focus:bg-surface-sunken"
                  onSelect={() => onEdit?.(transaction)}
                >
                  <Pencil className="h-3.5 w-3.5 text-fg-faint" />
                  Edit transaction
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-red-600 outline-none hover:bg-red-50 focus:bg-red-50"
                  onSelect={() => onDelete?.(transaction)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete transaction
                </DropdownMenu.Item>
                </>}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      )}
    </div>
  )
}

export function TransactionList({
  transactions,
  accounts,
  categories,
  onEdit,
  onDelete,
  onSplit,
  selectedIds,
  onToggleSelect,
  onToggleDay,
  highlightId,
  bookmarks,
  readOnly,
  showDayTotals = true,
  sortDir = 'newest',
}: TransactionListProps) {
  const dailyGroups = useMemo(() => groupByDay(transactions, sortDir), [transactions, sortDir])

  if (dailyGroups.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-fg-faint">
        No transactions found for the selected filters.
      </div>
    )
  }

  return (
    <div className="tlist">
      {dailyGroups.map((group) => {
        // Rounded to cents before the sign check: raw float subtraction can
        // leave residue like -4.4e-17 on an exactly-zero day, which would
        // print "-RM 0.00" in the neutral (non-.pos) style — a wrong sign
        // on a live money page.
        const dayNet = Math.round((group.totalIncome - group.totalExpense) * 100) / 100
        const d = parseISO(group.date)
        // Only rows the viewer can actually act on count toward "select all
        // for this day" — a read-only shared row (below) is never included.
        const daySelectableIds =
          onToggleSelect && onToggleDay
            ? group.transactions.filter((t) => isSelectableRow(t, accounts, readOnly)).map((t) => t.id)
            : []
        const daySelectedCount = selectedIds ? daySelectableIds.filter((id) => selectedIds.has(id)).length : 0
        const allDaySelected = daySelectableIds.length > 0 && daySelectedCount === daySelectableIds.length
        const someDaySelected = daySelectedCount > 0 && !allDaySelected
        return (
          <Fragment key={group.date}>
            {/* Day header */}
            <div className="tgroup-head" data-testid="day-header">
              <span className="tg-date flex items-center gap-2">
                {daySelectableIds.length > 0 && (
                  <input
                    type="checkbox"
                    checked={allDaySelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someDaySelected
                    }}
                    onChange={() => onToggleDay!(daySelectableIds)}
                    className="h-3.5 w-3.5 flex-shrink-0 rounded border-line-strong text-brand-600 cursor-pointer"
                    aria-label={`Select all transactions on ${format(d, 'dd MMM yyyy')}`}
                    data-testid="day-select-all"
                  />
                )}
                <span><b>{format(d, 'EEE')}</b>, {format(d, 'dd MMM yyyy')}</span>
              </span>
              {showDayTotals && (
                <span
                  className={cn('tg-total', dayNet >= 0 && 'pos')}
                  data-testid="day-header-net"
                >
                  {dayNet >= 0 ? '+' : '-'}{formatMYR(Math.abs(dayNet))}
                </span>
              )}
            </div>

            {/* Transactions in this day */}
            {group.transactions.map((t) => (
              <Fragment key={t.id}>
                <TransactionRow
                  transaction={t}
                  accounts={accounts}
                  categories={categories}
                  onEdit={onEdit}
                  onSplit={onSplit}
                  onDelete={onDelete}
                  bookmarks={bookmarks}
                  isSelected={selectedIds?.has(t.id)}
                  onToggleSelect={onToggleSelect}
                  highlighted={highlightId === t.id}
                  forcedReadOnly={readOnly}
                />
                {bookmarks && <ReviewBookmarkMarker rowId={t.id} controls={bookmarks} />}
              </Fragment>
            ))}
          </Fragment>
        )
      })}
    </div>
  )
}

/**
 * The row's leading glyph. Transfers keep the existing blue swap icon (no
 * category applies). Otherwise renders the category's own icon on its own
 * colour tint; an uncategorised or unresolved category falls back to a
 * neutral glyph rather than a blank avatar (CLAUDE.md §2 rule 10).
 *
 * `data-category-icon` stamps the RESOLVED icon key, not the category's raw
 * `icon` string — a custom category's free-text icon name that isn't in
 * `categoryIcon.tsx`'s map still renders (and should test as) `tag`.
 */
function CategoryAvatar({
  transactionType,
  category,
}: {
  transactionType: Transaction['type']
  category: Category | null | undefined
}) {
  if (transactionType === 'transfer') {
    return (
      <div className="tavatar flex-shrink-0 bg-blue-50 text-blue-600" aria-hidden="true" data-testid="tx-avatar" data-category-icon="transfer">
        <ArrowRightLeft className="h-3.5 w-3.5" />
      </div>
    )
  }
  if (category) {
    const tint = category.color ? categoryTint(category.color) : undefined
    return (
      <div
        className={cn('tavatar flex-shrink-0', !tint && 'bg-surface-sunken text-fg-faint')}
        style={tint}
        aria-hidden="true"
        data-testid="tx-avatar"
        data-category-icon={resolveCategoryIconKey(category.icon)}
      >
        <CategoryIcon name={category.icon} className="h-3.5 w-3.5" />
      </div>
    )
  }
  return (
    <div className="tavatar flex-shrink-0 bg-surface-sunken text-fg-faint" aria-hidden="true" data-testid="tx-avatar" data-category-icon="none">
      <CircleDashed className="h-3.5 w-3.5" />
    </div>
  )
}
