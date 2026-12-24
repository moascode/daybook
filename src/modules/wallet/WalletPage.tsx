import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useSearchParams, useLocation, useNavigate, Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { Wallet, TrendingUp, TrendingDown, Download, Trash2, SlidersHorizontal, ArrowUpDown, X, Users, Tag, Search } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { TagInput } from '@/components/ui/TagInput'
import { DateRangeControl } from '@/components/ui/DateRangeControl'
import { ConfirmDeleteModal } from '@/components/ui/ConfirmDeleteModal'
import { WelcomeCard } from '@/components/ui/WelcomeCard'
import { EmptyState } from '@/components/ui/EmptyState'
import { BulkActionBar } from '@/components/ui/BulkActionBar'
import { Tooltip } from '@/components/ui/Tooltip'
import { TransactionList } from '@/modules/wallet/TransactionList'
import { BookmarksButton } from '@/modules/wallet/BookmarksButton'
import { TransactionForm } from '@/modules/wallet/TransactionForm'
import { ExportModal } from '@/modules/wallet/ExportModal'
import { BulkSplitDialog } from '@/modules/wallet/BulkSplitDialog'
import { BulkEditDialog } from '@/modules/wallet/BulkEditDialog'
import { SplitDialog } from '@/modules/wallet/SplitDialog'
import { LinkTransferDialog } from '@/modules/wallet/LinkTransferDialog'
import type { TransferMatchCandidate } from '@/modules/wallet/TransferMatchHint'
import { Composer } from '@/modules/wallet/composer/Composer'
import type { ComposerPreviewDraft } from '@/modules/wallet/composer/ComposerPreview'
import { ImportModal, type ImportReadyMeta } from '@/modules/wallet/import/ImportModal'
import type { ImportRow } from '@/lib/csv'
import { useWallet, countableAmount } from '@/hooks/useWallet'
import { useWalletStore } from '@/stores/wallet.store'
import { useAppStore } from '@/stores/app.store'
import { useToastStore } from '@/stores/toast.store'
import { useCrudModal } from '@/hooks/useCrudModal'
import { bookmarkMissingMessage, scrollToReviewBookmark, useReviewBookmarks, type ReviewBookmark } from '@/hooks/useReviewBookmark'
import { api } from '@/lib/api'
import { cn, formatMYR, errorMessage, monthRange, dateRangePreset } from '@/lib/utils'
import { UNCATEGORISED } from '@/modules/wallet/dashboard/insights'
import type { Transaction, TransactionType } from '@/types/wallet.types'
import type { TransactionFormData } from '@/modules/wallet/TransactionForm'

export function WalletPage() {
  const currentUserId = useAppStore((s) => s.user?.id ?? '')
  const hasAnthropicKey = useAppStore((s) => s.hasAnthropicKey)
  const {
    accounts,
    transactions,
    categories,
    tags,
    filters,
    setFilters,
    loadAccounts,
    loadCategories,
    loadTags,
    loadTransactions,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    bulkUpdateTransactions,
    linkTransfer,
    exportTransactions,
  } = useWallet()
  const { addToast, removeToast } = useToastStore()

  const dataVersion = useWalletStore((s) => s.dataVersion)
  const transactionsError = useWalletStore((s) => s.transactionsError)
  const [searchParams] = useSearchParams()
  const crud = useCrudModal<Transaction>()
  const [exportOpen, setExportOpen] = useState(false)

  // List footer (mockup: "Showing X of Y" + Load more) — a client-side reveal
  // over the already-fetched filtered set, not server pagination (the API has
  // none). Resets whenever the filtered set or sort direction changes.
  const PAGE_SIZE = 20
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [sortDir, setSortDir] = useState<'newest' | 'oldest'>('newest')

  // The sticky filter bar's real rendered height (it wraps to two lines on
  // narrow viewports), fed to the list's day-header sticky offset below —
  // measured rather than guessed, since a fixed px guess would either gap or
  // overlap the moment the row wraps or the font scale changes.
  const filterBarRef = useRef<HTMLDivElement>(null)
  const [filterBarHeight, setFilterBarHeight] = useState(58)
  useEffect(() => {
    const el = filterBarRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height
      if (h) setFilterBarHeight(Math.round(h))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Composer (R7): the composer's shortcut row / preview-Edit / parse-fallback
  // paths all open the SAME TransactionForm instance the row-edit flow uses,
  // just pre-filled — composerDraft carries that pre-fill, cleared whenever
  // the form closes so a stray draft can't leak into an unrelated open.
  const composerInputRef = useRef<HTMLInputElement>(null)
  const [composerDraft, setComposerDraft] = useState<Partial<TransactionFormData> | null>(null)

  // Unified import modal (CSV only today — see ImportModal.tsx). Opened from
  // the composer's "Import" shortcut, or by navigating back here with
  // `{ state: { openImport: true } }` (the review page's "Import Another" /
  // "Go to Transactions" empty-state actions).
  const location = useLocation()
  const navigate = useNavigate()
  const [importModalOpen, setImportModalOpen] = useState(false)
  // A navigation to this SAME route (e.g. re-opening the menu while already
  // on /wallet) updates `location` without remounting the component, so a
  // lazy useState initializer alone would miss it. Tracked by `location.key`
  // (unique per navigation) rather than an effect + setState, matching the
  // "converging conditional adjusted during render" pattern already used
  // elsewhere in this file — avoids react-hooks/set-state-in-effect.
  const [handledImportKey, setHandledImportKey] = useState<string | null>(null)
  if ((location.state as { openImport?: boolean } | null)?.openImport && location.key !== handledImportKey) {
    setImportModalOpen(true)
    setHandledImportKey(location.key)
  }
  // Quick add (R17) navigates here with a transaction type to open the create
  // form pre-set. Same one-shot nav-state mechanism and the same location.key
  // guard as the import flag above — a navigation to the route we are already
  // on updates `location` without remounting, so a lazy initializer misses it.
  const quickAddType = (location.state as { quickAddType?: TransactionType } | null)?.quickAddType
  const [handledQuickAddKey, setHandledQuickAddKey] = useState<string | null>(null)
  if (quickAddType && location.key !== handledQuickAddKey) {
    setHandledQuickAddKey(location.key)
    setComposerDraft({ type: quickAddType } as Partial<TransactionFormData>)
    crud.openCreate()
  }
  // Clears the one-shot nav state (a side effect on the router, not local
  // state) so navigating back here again doesn't reopen the modal.
  useEffect(() => {
    const st = location.state as { openImport?: boolean; quickAddType?: string } | null
    if (st?.openImport || st?.quickAddType) {
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location, navigate])
  const handleImportReady = useCallback(
    (rows: ImportRow[], meta?: ImportReadyMeta) => {
      navigate('/wallet/import', { state: { rows, ...meta } })
    },
    [navigate],
  )

  // §6.4 filter bar: the occasional filters live in a popup; the
  // sharing view only renders for users who are actually in a group (it stays
  // deep-linkable via ?view= either way).
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filterPanelRef = useRef<HTMLDivElement>(null)

  // Click-outside-to-close, the standard popup convention this page's own
  // row "⋯" menus already follow. `mousedown`, not `click`: closing on
  // mousedown means the panel has already unmounted by the time the
  // subsequent `click` event fires at that same screen position, so a click
  // meant for something the panel happened to be covering (e.g. Export in
  // the select-mode bar, which sits right below this popup and was getting
  // physically obscured by it) lands on THAT element instead of being eaten
  // by the panel. Closing on `click` instead would still intercept the
  // click meant for whatever was underneath.
  useEffect(() => {
    if (!filtersOpen) return
    function handleOutsideMouseDown(e: MouseEvent) {
      if (filterPanelRef.current && !filterPanelRef.current.contains(e.target as Node)) {
        setFiltersOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideMouseDown)
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown)
  }, [filtersOpen])

  const [hasGroups, setHasGroups] = useState(false)

  useEffect(() => {
    api.get<unknown[]>('/groups')
      .then((groups) => setHasGroups(groups.length > 0))
      .catch((err: unknown) => {
        addToast({ message: errorMessage(err, "Couldn't check sharing status — try again.") })
      })
  }, [addToast])

  // Multi-select state — no explicit "mode" anymore. Every row has an
  // always-visible checkbox (industry convention: Gmail, Drive, Notion never
  // gate selection behind a separate mode toggle); the floating bulk-action
  // bar simply appears whenever selectedIds is non-empty.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [bulkSplitOpen, setBulkSplitOpen] = useState(false)
  const [bulkEditOpen, setBulkEditOpen] = useState(false)

  // Split transaction state
  const [splitTarget, setSplitTarget] = useState<Transaction | null>(null)

  // Link-as-transfer picker state
  const [linkTarget, setLinkTarget] = useState<Transaction | null>(null)


  // Keep the latest filters in a ref so the load-on-mutation handlers below can
  // read them without depending on `filters` (which would recreate them).
  // Also track previous filters to detect changes and clear the selection.
  const filtersRef = useRef(filters)
  const prevFiltersRef = useRef(filters)

  useEffect(() => {
    // Re-filtering while rows are selected can move some out of view —
    // clear the selection rather than leave it pointed at hidden rows.
    if (selectedIds.size > 0 && JSON.stringify(prevFiltersRef.current) !== JSON.stringify(filters)) {
      setSelectedIds(new Set())
    }
    filtersRef.current = filters
    prevFiltersRef.current = filters
  }, [filters, selectedIds.size])

  // B1: free-text search — keep keystrokes local, push to filters.q debounced
  // so each character doesn't fire a server round-trip.
  const [searchDraft, setSearchDraft] = useState(filters.q)
  // Collapses to an icon by default to keep the row compact; expands (and
  // auto-focuses) on click, and stays expanded on its own whenever there's
  // an active query — so an in-progress search is never hidden behind an
  // icon a user has to remember to click again.
  const [searchExpanded, setSearchExpanded] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const handle = setTimeout(() => {
      if (searchDraft !== filtersRef.current.q) setFilters({ q: searchDraft })
    }, 300)
    return () => clearTimeout(handle)
  }, [searchDraft, setFilters])

  // Income/expense/net for the currently loaded transactions — derived state,
  // recomputed whenever the transaction list changes (transfers excluded).
  //
  // §3: countableAmount, not t.amount — the same figure the day headers below,
  // the dashboard and the budgets all report. Summing the ledger amount here
  // double-counted splits (a RM30 expense split entirely onto someone else reads
  // "your share RM 0.00" on its own row while adding RM30 to the total directly
  // above it) and counted the creditor's balance-only settlement leg as income.
  const summary = useMemo(() => {
    let totalIncome = 0
    let totalExpense = 0
    let depositsCount = 0
    let paymentsCount = 0
    const expenseAmounts: number[] = []
    for (const t of transactions) {
      const amt = countableAmount(t)
      // BUG-037: a row that is none of your money (another person's spend on a
      // shared account, your share RM0) is not a payment or deposit of yours.
      if (amt <= 0.005) continue
      // BUG-024: a refund nets against spending; it is neither a deposit nor a payment.
      if (t.isRefund) {
        totalExpense -= amt
      } else if (t.type === 'income') {
        totalIncome += amt
        depositsCount += 1
      } else if (t.type === 'expense') {
        totalExpense += amt
        paymentsCount += 1
        expenseAmounts.push(amt)
      }
    }
    // Footnote medians — honest, derived-from-the-filtered-set figures only.
    // No period-over-period comparison here (the mockup's "+4.2% vs July" /
    // "Best month since March"): that needs a prior period this page never
    // fetches, and CLAUDE.md rule 13 says drop a metric rather than fake it.
    expenseAmounts.sort((a, b) => a - b)
    const mid = Math.floor(expenseAmounts.length / 2)
    const medianExpense =
      expenseAmounts.length === 0
        ? 0
        : expenseAmounts.length % 2
          ? expenseAmounts[mid]
          : (expenseAmounts[mid - 1] + expenseAmounts[mid]) / 2
    return {
      totalIncome,
      totalExpense,
      net: totalIncome - totalExpense,
      depositsCount,
      paymentsCount,
      medianExpense,
    }
  }, [transactions])

  // Page-head subtitle: "{N} in range · {date label}" — the label mirrors
  // Overview's headerSub treatment (docs: PR #157) but without the "Wallet ·"
  // prefix, since this page IS Wallet.
  const dateRangeSubtitle = useMemo(() => {
    const preset = dateRangePreset({ dateFrom: filters.dateFrom, dateTo: filters.dateTo })
    if (preset === 'all-time') return 'All time'
    if (!filters.dateFrom || !filters.dateTo) return '…'
    const from = parseISO(filters.dateFrom)
    const to = parseISO(filters.dateTo)
    const sameMonth = format(from, 'yyyy-MM') === format(to, 'yyyy-MM')
    return sameMonth
      ? `${format(from, 'd')}–${format(to, 'd MMMM')}`
      : `${format(from, 'd MMM')} – ${format(to, 'd MMM yyyy')}`
  }, [filters.dateFrom, filters.dateTo])

  // Reset the "Load more" reveal whenever the filtered set or sort direction
  // changes — otherwise a narrower re-filter could leave visibleCount pointed
  // past the end of a shorter list (harmless — slice clamps — but the counter
  // should read like a fresh view, not a carried-over one). Adjusted during
  // render (ExportModal.tsx's own pattern) rather than in an effect, so it
  // doesn't trigger a second, cascading render.
  const visibleCountResetKey = `${JSON.stringify(filters)}|${dataVersion}|${sortDir}`
  const [prevVisibleCountResetKey, setPrevVisibleCountResetKey] = useState(visibleCountResetKey)
  if (visibleCountResetKey !== prevVisibleCountResetKey) {
    setPrevVisibleCountResetKey(visibleCountResetKey)
    setVisibleCount(PAGE_SIZE)
  }

  const orderedTransactions = useMemo(
    () => (sortDir === 'oldest' ? [...transactions].reverse() : transactions),
    [transactions, sortDir],
  )

  // Bookmarks. `before` is the list as it stood at the click: a jump that had to
  // clear the filters waits for a different one before giving up. Settled during
  // render, so the effect below runs once per jump.
  const bookmarks = useReviewBookmarks('review_bookmark_transactions')
  const [missingIds, setMissingIds] = useState<string[]>([])
  const [jump, setJump] = useState<{ target: ReviewBookmark; before?: Transaction[]; found?: boolean } | null>(null)
  if (jump?.before) {
    const { target, before } = jump
    if (transactions.some((t) => t.id === target.id)) {
      setJump({ target, found: true })
    } else if (transactions !== before) {
      setJump({ target, found: false })
      setMissingIds([...missingIds, target.id])
    }
  }

  // A row being jumped to (bookmark, or a ?txn= deep link) can sit past the
  // "Load more" cut, so reveal at least that far.
  const revealId = jump?.target.id ?? searchParams.get('txn')
  const shownCount = Math.max(visibleCount, orderedTransactions.findIndex((t) => t.id === revealId) + 1)
  const visibleTransactions = useMemo(
    () => orderedTransactions.slice(0, shownCount),
    [orderedTransactions, shownCount],
  )

  useEffect(() => {
    if (jump?.found === true) scrollToReviewBookmark(jump.target.id)
    if (jump?.found === false) addToast({ message: bookmarkMissingMessage(jump.target) })
  }, [jump, addToast])

  useEffect(() => {
    const accountParam = searchParams.get('account')
    // U-10: arriving via ?account= applies a filter that lives in the collapsed
    // panel — open it so the narrowing is visible (the chip below also shows it).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (accountParam) { setFilters({ accountId: [accountParam] }); setFiltersOpen(true) }
    // Deep link from the Shared page (and elsewhere): /wallet?view=shared-with-me
    const viewParam = searchParams.get('view')
    if (viewParam === 'mine' || viewParam === 'shared-with-me' || viewParam === 'shared-with-others') {
      setFilters({ view: [viewParam] })
    } else if (viewParam === 'all') {
      setFilters({ view: [] })
    }
    // ?range=all widens to all time. A caller that links to a specific set of
    // rows cannot know which month they fall in, and the default current-month
    // range would silently hide them.
    if (searchParams.get('range') === 'all') {
      setFilters({ dateFrom: '', dateTo: '' })
    }
    // ?dateFrom=&dateTo= pin an explicit window. The dashboard links here for a
    // month that is not necessarily the current one, so it states the range
    // rather than relying on the default.
    const from = searchParams.get('dateFrom')
    const to = searchParams.get('dateTo')
    if (from && to) {
      setFilters({ dateFrom: from, dateTo: to })
    }
    // ?category=<id> narrows to one category, from a dashboard breakdown row.
    // Like ?account= it lives in the collapsed panel, so open it — otherwise
    // the list is filtered with no visible reason why.
    const categoryParam = searchParams.get('category')
    if (categoryParam) {
      setFilters({ categoryId: [categoryParam] })
      setFiltersOpen(true)
    }
    // ?txn=<id> rings and scrolls to one row (see TransactionList). It is a
    // highlight, not a filter: links that use it pair it with view=all&range=all
    // so the row is inside the result set to begin with.
    // ?split=1 alongside it opens the split dialog once the row has loaded —
    // that is the Re-split action on a rejected claim, which has to reach a
    // dialog that lives here and needs a whole Transaction to open.
  }, [searchParams, setFilters])

  useEffect(() => {
    loadAccounts()
    loadCategories()
    loadTags()
  }, [loadAccounts, loadCategories, loadTags])

  // Deferred until the transactions arrive: the dialog needs the row, not just
  // its id, and on a cold load the list is still empty when the params are read.
  const splitParam = searchParams.get('split')
  const txnParam = searchParams.get('txn')
  useEffect(() => {
    if (splitParam !== '1' || !txnParam) return
    const target = transactions.find((t) => t.id === txnParam)
    if (target) setSplitTarget(target) // eslint-disable-line react-hooks/set-state-in-effect
  }, [splitParam, txnParam, transactions])

  useEffect(() => {
    // dataVersion: re-fetch when data changed out-of-band. A failure is shown
    // from the store's transactionsError (BUG-036), not swallowed.
    loadTransactions({ ...filters, view: filters.view }).catch(() => {})
  }, [filters, loadTransactions, dataVersion])

  // Not the total-balance hero anymore (that lived in NetWorthBanner, dropped
  // per the mockup — Transactions shows only the filtered range's in/out/net,
  // never a whole-account-book total). `ownAccounts` still feeds the composer
  // below: shared-in accounts (`accounts` carries co-members' too) can't be
  // parsed/matched by the composer's own account lookup.
  const ownAccounts = useMemo(() => accounts.filter((a) => !a.isShared), [accounts])

  const handleAddTransaction = useCallback(async (data: TransactionFormData) => {
    try {
      await addTransaction({ ...data, applyRules: true })
    } catch (err) {
      addToast({ message: errorMessage(err, 'Could not save transaction — please try again.'), duration: 4000 })
      throw err // keep the form open so the user can retry
    }
    await loadTransactions(filtersRef.current)
    await loadTags()
  }, [addTransaction, loadTransactions, loadTags, addToast])

  // Composer's shortcut row / Edit / no-match fallback all funnel through
  // here — opens the same create-mode TransactionForm, just pre-filled.
  const openComposerForm = useCallback((initialDraft?: Partial<TransactionFormData>) => {
    setComposerDraft(initialDraft ?? null)
    crud.openCreate()
  }, [crud])

  // Composer's Confirm button: post directly, bypassing the modal entirely —
  // this IS the "preview the user confirms" write path (flow plan criterion
  // #9). Reuses handleAddTransaction's own submit/refresh/error-toast logic
  // rather than duplicating it.
  const handleComposerConfirm = useCallback(async (draft: ComposerPreviewDraft) => {
    await handleAddTransaction({ ...draft, description: '', tags: [] })
  }, [handleAddTransaction])

  // `N` anywhere on the page focuses the composer — guarded so it never
  // steals focus while the user is typing into an input/textarea/select/
  // contenteditable elsewhere on the page (a literal "n" keystroke there
  // must behave normally), and never fires alongside a modifier key (so
  // e.g. Cmd+N is left to the browser).
  useEffect(() => {
    function handleGlobalKeyDown(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      if (crud.formOpen) return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return
      e.preventDefault()
      composerInputRef.current?.focus()
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [crud.formOpen])

  const handleUpdateTransaction = useCallback(async (data: TransactionFormData) => {
    if (!crud.editingItem) return
    try {
      await updateTransaction(crud.editingItem.id, data)
      crud.closeForm(false)
    } catch (err) {
      addToast({ message: errorMessage(err, 'Could not save transaction — please try again.'), duration: 4000 })
      throw err
    }
    await loadTransactions(filtersRef.current)
    await loadTags()
  }, [crud, updateTransaction, loadTransactions, loadTags, addToast])

  // Single-transaction delete: no confirm dialog — delete immediately and offer
  // a 5-second undo toast, matching the tasks module. The row object is captured
  // in the closure, so the restore doesn't depend on the post-delete refetch.
  const undoToastIdRef = useRef<string | null>(null)
  const handleDeleteTransaction = useCallback(async (transaction: Transaction) => {
    try {
      await deleteTransaction(transaction.id)
    } catch (err) {
      addToast({ message: errorMessage(err, 'Could not delete transaction — please try again.'), duration: 4000 })
      return
    }
    await loadTransactions(filtersRef.current)

    if (undoToastIdRef.current) removeToast(undoToastIdRef.current)
    undoToastIdRef.current = addToast({
      message: 'Transaction deleted',
      action: {
        label: 'Undo',
        onClick: async () => {
          undoToastIdRef.current = null
          try {
            await addTransaction({
              accountId: transaction.accountId,
              destinationAccountId: transaction.destinationAccountId,
              date: transaction.date,
              merchant: transaction.merchant,
              description: transaction.description,
              amount: transaction.amount,
              type: transaction.type,
              categoryId: transaction.categoryId,
              tags: transaction.tags,
              importHash: transaction.importHash,
            })
          } catch (err) {
            addToast({ message: errorMessage(err, 'Could not restore transaction — please try again.'), duration: 4000 })
          }
          await loadTransactions(filtersRef.current)
        },
      },
      duration: 5000,
    })
  }, [deleteTransaction, addTransaction, loadTransactions, addToast, removeToast])

  const handleLinkTransfer = useCallback(async (twinId: string) => {
    if (!linkTarget) return
    try {
      await linkTransfer(linkTarget.id, twinId)
    } catch (err) {
      addToast({ message: errorMessage(err, 'Could not link the transactions — please try again.'), duration: 4000 })
      return // keep the picker open so the user can pick another candidate
    }
    setLinkTarget(null)
    addToast({ message: 'Linked as one transfer', duration: 4000 })
    await loadTransactions(filtersRef.current)
  }, [linkTarget, linkTransfer, loadTransactions, addToast])

  // TransferLinkHint's one-click pick, from the EDIT form: it already found the
  // twin itself, so this skips the manual LinkTransferDialog picker entirely —
  // link straight away and close the edit form, same end state as
  // handleLinkTransfer above.
  const handleQuickLinkTransfer = useCallback(async (candidateId: string) => {
    if (!crud.editingItem) return
    try {
      await linkTransfer(crud.editingItem.id, candidateId)
    } catch (err) {
      addToast({ message: errorMessage(err, 'Could not link the transactions — please try again.'), duration: 4000 })
      throw err // keep the form open so the user can retry
    }
    crud.closeForm(false)
    addToast({ message: 'Linked as one transfer', duration: 4000 })
    await loadTransactions(filtersRef.current)
  }, [crud, linkTransfer, loadTransactions, addToast])

  // TransferMatchHint's pick, from the CREATE form: the candidate is already
  // one real leg (an unlinked expense on the source account, or an unlinked
  // income on the destination account) — only the other leg is missing. Create
  // it from the form's own fields, then merge exactly like the edit-form path
  // above. If the candidate is the moneyOut leg it survives the merge as-is
  // (its own merchant/description), so what the user typed only ends up on the
  // surviving row when the candidate was the moneyIn leg.
  const handleLinkExistingTransfer = useCallback(async (
    candidate: TransferMatchCandidate,
    data: TransactionFormData,
  ) => {
    try {
      const legType = candidate.type === 'income' ? 'expense' : 'income'
      const legAccountId = candidate.type === 'income' ? data.accountId : data.destinationAccountId!
      const leg = await addTransaction({
        accountId: legAccountId,
        date: data.date,
        merchant: data.merchant,
        description: data.description,
        amount: data.amount,
        type: legType,
        categoryId: null,
        tags: [],
      })
      await linkTransfer(leg.id, candidate.id)
    } catch (err) {
      addToast({ message: errorMessage(err, 'Could not link the transactions — please try again.'), duration: 4000 })
      throw err // keep the form open so the user can retry
    }
    addToast({ message: 'Linked as one transfer', duration: 4000 })
    await loadTransactions(filtersRef.current)
    await loadTags()
  }, [addTransaction, linkTransfer, loadTransactions, loadTags, addToast])

  const handleBulkDelete = useCallback(async () => {
    try {
      for (const id of Array.from(selectedIds)) {
        await deleteTransaction(id)
      }
    } catch (err) {
      addToast({ message: errorMessage(err, 'Could not delete all selected transactions — please try again.'), duration: 4000 })
    }
    setSelectedIds(new Set())
    setBulkDeleteOpen(false)
    await loadTransactions(filtersRef.current)
  }, [selectedIds, deleteTransaction, loadTransactions, addToast])

  const handleBulkEdit = useCallback(
    async (changes: {
      categoryId?: string | null
      tags?: { mode: 'add' | 'replace' | 'remove'; values: string[] }
    }) => {
      // Errors propagate to the dialog, which shows them inline and stays open
      // so the selection is not lost — unlike a toast, which would leave the
      // user looking at a closed dialog wondering whether anything happened.
      const { updated, skippedTransfers } = await bulkUpdateTransactions(Array.from(selectedIds), changes)

      setSelectedIds(new Set())
        // A re-category can move rows out of the active filter, so reload rather
      // than patching the store.
      await loadTransactions(filtersRef.current)
      await loadTags()

      addToast({
        message:
          `Updated ${updated} transaction${updated !== 1 ? 's' : ''}` +
          (skippedTransfers > 0
            ? ` — ${skippedTransfers} transfer${skippedTransfers !== 1 ? 's' : ''} skipped`
            : ''),
        duration: 4000,
      })
    },
    [selectedIds, bulkUpdateTransactions, loadTransactions, loadTags, addToast],
  )

  // One bulk-update call per distinct suggested category (typically 2-5
  // requests, not one per row) — docs/archive/auto-categorisation-plan.md §4.2.
  const handleApplySuggestions = useCallback(
    async (groups: Array<{ categoryId: string; transactionIds: string[] }>) => {
      let updated = 0
      let skippedTransfers = 0
      let failedGroups = 0
      // Each group is its own request, so a failure part-way through leaves the
      // earlier groups already written. Never rethrow: the refresh below has to
      // run either way, or the list keeps showing rows that HAVE been
      // categorised as though nothing happened.
      for (const g of groups) {
        try {
          const res = await bulkUpdateTransactions(g.transactionIds, { categoryId: g.categoryId })
          updated += res.updated
          skippedTransfers += res.skippedTransfers
        } catch {
          failedGroups += 1
        }
      }

      setSelectedIds(new Set())
        await loadTransactions(filtersRef.current)
      await loadTags()

      addToast({
        message:
          `Updated ${updated} transaction${updated !== 1 ? 's' : ''}` +
          (skippedTransfers > 0
            ? ` — ${skippedTransfers} transfer${skippedTransfers !== 1 ? 's' : ''} skipped`
            : '') +
          (failedGroups > 0
            ? ` — ${failedGroups} merchant group${failedGroups !== 1 ? 's' : ''} failed`
            : ''),
        duration: 4000,
      })
    },
    [bulkUpdateTransactions, loadTransactions, loadTags, addToast],
  )

  function openSplitDialog(transaction: Transaction) {
    setSplitTarget(transaction)
  }

  function clearSelection() {
    setSelectedIds(new Set())
  }

  function handleToggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function handleToggleDay(ids: string[]) {
    setSelectedIds((prev) => {
      const allSelected = ids.length > 0 && ids.every((id) => prev.has(id))
      const next = new Set(prev)
      for (const id of ids) {
        if (allSelected) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }

  // Selects/clears only the currently VISIBLE (loaded) rows, not the whole
  // filtered set behind "Load more" — matching the reference pattern's own
  // scope (its own selection never reached past what was on screen either).
  function handleSelectAll() {
    if (selectedIds.size === visibleTransactions.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(visibleTransactions.map((t) => t.id)))
    }
  }

  const handleExport = useCallback((format: 'csv' | 'json', ids: string[]) => {
    void exportTransactions(format, ids)
  }, [exportTransactions])

  const typeOptions = [
    { value: 'income', label: 'Income' },
    { value: 'expense', label: 'Expense' },
    { value: 'transfer', label: 'Transfer' },
  ]

  const accountOptions = accounts.map((a) => ({ value: a.id, label: a.name }))

  // Category management lives at Settings → Wallet now, not here.
  const categoryOptions = [
    { value: UNCATEGORISED, label: 'Uncategorised' },
    ...categories.map((c) => ({ value: c.id, label: c.name })),
  ]

  const viewOptions = [
    { value: 'mine', label: 'Mine' },
    { value: 'shared-with-me', label: 'Shared with me' },
    { value: 'shared-with-others', label: 'Shared with others' },
  ]

  // Count of active occasional filters — shown on the Filters toggle so
  // URL-driven narrowing (?account=, ?view=) stays visible even collapsed.
  // Date range only counts here when it's in its "hidden inside the popup"
  // state (All time/Custom) — This month/Last month stay visible in the
  // sticky row itself, so badging them would be redundant.
  const hiddenDateRangeActive = ['all-time', 'custom'].includes(dateRangePreset(filters))
  const activeFilterCount = [
    hiddenDateRangeActive,
    filters.type.length > 0,
    filters.accountId.length > 0,
    filters.categoryId.length > 0,
    filters.tags.length > 0,
    filters.view.length > 0,
  ].filter(Boolean).length

  const anyFilterActive =
    activeFilterCount > 0 || filters.q !== '' || dateRangePreset(filters) !== 'this-month'

  const clearAllFilters = useCallback(() => {
    setSearchDraft('')
    setFilters({
      ...monthRange(0),
      type: [],
      categoryId: [],
      accountId: [],
      tags: [],
      view: [],
      q: '',
    })
  }, [setFilters])

  function jumpToBookmark(target: ReviewBookmark) {
    if (!transactions.some((t) => t.id === target.id)) {
      clearAllFilters()
      setFilters({ dateFrom: '', dateTo: '' })
    }
    setJump({ target, before: transactions })
  }

  function viewOptionLabel(v: string) {
    if (v === 'shared-with-me') return 'Shared with me'
    if (v === 'shared-with-others') return 'Shared with others'
    return 'Mine'
  }

  // U-10: surface the occasional (collapsed) filters as removable chips so a
  // deep-link like ?account= doesn't silently narrow the list with no visible,
  // clearable indicator. Date range and search have their own always-visible
  // controls, so they're intentionally not chipped here. Each selected value
  // gets its own chip (not one combined "Type: Income, Expense" chip) so a
  // single value can be cleared without reopening the multi-select panel.
  const filterChips = useMemo(() => {
    const chips: { key: string; label: string; onClear: () => void }[] = []
    for (const t of filters.type) {
      chips.push({
        key: `type:${t}`,
        label: `Type: ${t.charAt(0).toUpperCase() + t.slice(1)}`,
        onClear: () => setFilters({ type: filters.type.filter((v) => v !== t) }),
      })
    }
    for (const id of filters.accountId) {
      const name = accounts.find((a) => a.id === id)?.name ?? 'Account'
      chips.push({
        key: `account:${id}`,
        label: `Account: ${name}`,
        onClear: () => setFilters({ accountId: filters.accountId.filter((v) => v !== id) }),
      })
    }
    for (const id of filters.categoryId) {
      const name = id === UNCATEGORISED ? 'Uncategorised' : (categories.find((c) => c.id === id)?.name ?? 'Category')
      chips.push({
        key: `category:${id}`,
        label: `Category: ${name}`,
        onClear: () => setFilters({ categoryId: filters.categoryId.filter((v) => v !== id) }),
      })
    }
    for (const tag of filters.tags) {
      chips.push({ key: `tag:${tag}`, label: `Tag: ${tag}`, onClear: () => setFilters({ tags: filters.tags.filter((t) => t !== tag) }) })
    }
    for (const v of filters.view) {
      chips.push({
        key: `view:${v}`,
        label: `View: ${viewOptionLabel(v)}`,
        onClear: () => setFilters({ view: filters.view.filter((x) => x !== v) }),
      })
    }
    return chips
  }, [filters, accounts, categories, setFilters])

  // An empty list is ambiguous: no data, or data hidden by a narrowing filter?
  // Two filters are on by default or arrive via deep link and are therefore the
  // usual culprits — the date range and the sharing view. Name whichever are
  // actually narrowing and offer the matching escape; naming only the date range
  // actively misleads when the view is what is hiding the rows.
  const dateRangeLabel = useMemo(() => {
    const preset = dateRangePreset({ dateFrom: filters.dateFrom, dateTo: filters.dateTo })
    if (preset === 'all-time') return null
    if (preset === 'this-month') return 'this month'
    if (preset === 'last-month') return 'last month'
    return `${filters.dateFrom || '…'} to ${filters.dateTo || '…'}`
  }, [filters.dateFrom, filters.dateTo])

  const viewLabel = useMemo(() => {
    if (filters.view.length === 0) return null
    if (filters.view.length === 1) return viewOptionLabel(filters.view[0])
    return filters.view.map(viewOptionLabel).join(', ')
  }, [filters.view])

  const allSelected = visibleTransactions.length > 0 && selectedIds.size === visibleTransactions.length

  return (
    <div
      className="content wallet-transactions"
      style={{ '--tx-filterbar-h': `${filterBarHeight}px` } as React.CSSProperties}
    >
      {/* Literal port of proposal-v2/transactions.html's page-head: a plain
          title/subtitle, no page-level actions. "Select" lives in the filter
          row instead — it acts on the list, not the page, so it belongs in
          the list's own toolbar (Gmail/Drive convention), not up here.
          Categories moved to Settings → Wallet; Export moved into the
          select-mode bar below; Import CSV was already reachable via the
          composer's own shortcut row (removed here as a redundant second
          entry point). */}
      <div className="page-head">
        <h1 className="page-title">Transactions</h1>
        <span className="page-sub hide-mobile">
          {transactions.length} in range · {dateRangeSubtitle}
        </span>
      </div>

      {/* R7: the composer replaces the old "Add Transaction" button as the
          primary action — the first and largest interactive element on the
          page. Hidden during bulk-select (composing a new row while
          selecting existing ones for a bulk action would overlap two
          different flows). Visibility is gated on ANY account (`accounts`,
          own or shared-in) — a member with only writable shared-in accounts
          is a supported case (the server allows writing to them) and must
          still have an add-transaction entry point, even though the
          composer's own smart-parsing can't help them: `ownAccounts` (not
          `accounts`) is what's handed to the parser/AI matching below,
          matching the parse-composer-ai route's restriction to owned
          accounts only, so with zero own accounts every submission falls
          through to the blank TransactionForm — which lists shared accounts
          in its own dropdown regardless. */}
      {accounts.length > 0 && (
        <div className="mb-4">
          <Composer
            ref={composerInputRef}
            accounts={ownAccounts}
            categories={categories}
            activeAccountId={filters.accountId.length === 1 ? filters.accountId[0] : null}
            hasAnthropicKey={hasAnthropicKey}
            onConfirm={handleComposerConfirm}
            onOpenBlankForm={openComposerForm}
            onOpenImport={() => setImportModalOpen(true)}
          />
        </div>
      )}

      <ImportModal
        open={importModalOpen}
        onOpenChange={setImportModalOpen}
        accounts={accounts.filter((a) => !a.isShared || a.canWrite === 1)}
        categories={categories}
        hasAnthropicKey={hasAnthropicKey}
        onReady={handleImportReady}
      />

      {/* U-16: first-run orientation for a wallet with no accounts yet. */}
      {accounts.length === 0 && (
        <WelcomeCard
          settingKey="onboarding_dismissed_wallet"
          icon={<Wallet className="h-5 w-5" />}
          title="Track your money"
          className="mb-4"
        >
          Start by creating an <span className="font-medium">account</span> (cash, bank, card,
          e-wallet…), then record income and expenses against it. The Dashboard charts your cash
          flow, and CSV import brings in bank statements automatically.
        </WelcomeCard>
      )}

      {/* Filter bar + summary — hidden until there's an account to work with
          (or a group: members can view shared transactions with no accounts). */}
      {transactionsError && (
        <div role="alert" data-testid="transactions-load-error" className="card mb-4 flex flex-wrap items-center gap-3 border-red-200 px-4 py-3 text-sm">
          <span className="flex-1">
            {transactionsError} The figures and list below are from the last successful load and may be out of date.
          </span>
          <Button size="sm" variant="secondary" onClick={() => { loadTransactions(filtersRef.current).catch(() => {}) }}>
            Retry
          </Button>
        </div>
      )}
      {(accounts.length > 0 || hasGroups) && (
      <>
      {/* Three stat cards reading off the filtered set — literal port of the
          mockup's Money in / Money out / Net row (replaces the old
          whole-account-book NetWorthBanner, which the mockup doesn't show on
          this page at all). Footnotes are honestly computed from this page's
          own data only; no period-over-period comparison (see summary
          useMemo's comment). Rendered ABOVE the filter bar per owner
          request — the mockup put stats above the list too. Selection no
          longer has a "mode" to hide these for — it's just a set of checked
          row ids, communicated separately by the floating bulk-action bar
          below, so there's nothing to make room for up here. */}
      <div className={cn('grid g3 g-1-on-mobile mb-4', transactionsError && 'opacity-50')} aria-hidden={transactionsError ? true : undefined}>
        <div className="card stat-card">
          <div className="stat-topline">
            <span className="stat-icon bg-pos-bg text-pos-fg">
              <TrendingUp className="h-3.5 w-3.5" />
            </span>
            <span className="stat-label">Money in</span>
          </div>
          <p className={cn('stat-value', 'pos')} data-testid="summary-income">{formatMYR(summary.totalIncome)}</p>
          <div className="stat-foot">
            <span>{summary.depositsCount} deposit{summary.depositsCount !== 1 ? 's' : ''}</span>
          </div>
        </div>
        <div className="card stat-card">
          <div className="stat-topline">
            <span className="stat-icon bg-neg-bg text-neg-fg">
              <TrendingDown className="h-3.5 w-3.5" />
            </span>
            <span className="stat-label">Money out</span>
          </div>
          <p className={cn('stat-value', 'neg')} data-testid="summary-expense">{formatMYR(summary.totalExpense)}</p>
          <div className="stat-foot">
            <span>
              {summary.paymentsCount} payment{summary.paymentsCount !== 1 ? 's' : ''} · {formatMYR(summary.medianExpense)} median
            </span>
          </div>
        </div>
        <div className="card stat-card">
          <div className="stat-topline">
            <span className={cn('stat-icon', summary.net >= 0 ? 'bg-pos-bg text-pos-fg' : 'bg-neg-bg text-neg-fg')}>
              <Wallet className="h-3.5 w-3.5" />
            </span>
            <span className="stat-label">Net</span>
          </div>
          <p className={cn('stat-value', summary.net >= 0 ? 'pos' : 'neg')} data-testid="summary-net">
            {summary.net >= 0 ? '+' : ''}
            {formatMYR(summary.net)}
          </p>
          <div className="stat-foot">
            <span>
              {summary.depositsCount + summary.paymentsCount} transaction{summary.depositsCount + summary.paymentsCount !== 1 ? 's' : ''} counted
            </span>
          </div>
        </div>
      </div>

      {/* Sticky under the app bar (mirrors .tgroup-head's own top:56px
          convention below — .wallet-transactions bumps that offset in
          data.css so the two don't overlap while scrolling). Only the
          single-row search/date/filters/sort stays pinned; chips and
          the collapsible advanced panel scroll away normally.
          Date range is split (owner call): This month/Last month — the two
          everyday presets — stay always-visible here; All time/Custom… move
          into the Filters popup below alongside Type/Account/Category/Tags.
          Both DateRangeControl instances share the same filters.dateFrom/To,
          so picking either half updates the same state. */}
      <div className="tx-filterbar-sticky" ref={filterBarRef}>
        <div className="filters">
          <DateRangeControl
            value={{ dateFrom: filters.dateFrom, dateTo: filters.dateTo }}
            onChange={(range) => setFilters(range)}
            presets={['this-month', 'last-month']}
          />
          <div className="ml-auto flex items-center gap-2">
          {anyFilterActive && (
            <button
              type="button"
              onClick={clearAllFilters}
              data-testid="filter-clear-all"
              className="btn btn-quiet"
            >
              <X className="h-3.5 w-3.5" />
              Clear all
            </button>
          )}
          {/* Icon-only by default; expands into the SAME `.search` class the
              app-bar's own "Search Daybook…" box uses (border, focus ring,
              hover) rather than a bespoke look — one element throughout, not
              a conditional icon↔input swap, so the width genuinely animates
              instead of instantly snapping. Stays expanded whenever there's
              an active query, same reasoning as before. */}
          <Tooltip label="Search transactions">
            <div
              className={cn(
                'search flex-none overflow-hidden',
                searchExpanded || searchDraft ? 'max-w-[240px] cursor-text' : 'max-w-[34px] cursor-pointer',
              )}
              style={{
                transition:
                  'max-width 200ms var(--ease, ease-out), border-color 120ms var(--ease, ease-out), transform 120ms var(--ease, ease-out)',
              }}
              onClick={() => {
                if (!searchExpanded) {
                  setSearchExpanded(true)
                  requestAnimationFrame(() => searchInputRef.current?.focus())
                }
              }}
            >
              <Search className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
              <input
                ref={searchInputRef}
                id="transaction-search"
                type="search"
                aria-label="Search transactions"
                data-testid="transaction-search"
                placeholder="Search by merchant, description, tags…"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                onBlur={() => { if (!searchDraft) setSearchExpanded(false) }}
                tabIndex={searchExpanded || searchDraft ? 0 : -1}
              />
            </div>
          </Tooltip>
          {/* Occasional filters (Type/Account/Category/Tags + Sharing) live in
              a popup — owner request to keep the sticky row itself minimal
              rather than growing it downward on every Filters click.
              Deliberately a plain conditionally-rendered <div>, NOT a Radix
              Dialog/Popover: both were tried and both fight this page's own
              other dialogs (TransactionForm, Export, bulk actions, Split) in
              ways that are hard to fully pin down —
              a Dialog's full-page overlay blocks every other click while
              open; a Popover's dismissable-layer stack sets pointer-events:
              none on this panel once a second Radix overlay opens on top,
              and doesn't reliably restore it once that overlay closes,
              leaving the panel visible but permanently unclickable. A plain
              div has none of that machinery: no outside-dismiss, no layer
              stacking, no focus trapping — it just shows and hides on
              `filtersOpen`, exactly like the collapsible section it
              replaces, positioned as a floating panel instead of pushing
              the row's own height around. Escape or re-clicking "Filters"
              are the only ways to close it (no click-outside-to-dismiss),
              matching what most of the existing filter e2e coverage
              assumes. Filters still apply live as each control changes;
              there's no separate Apply step. */}
          <div className="relative" ref={filterPanelRef}>
            <Tooltip label="Filters">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setFiltersOpen((o) => !o)}
                onKeyDown={(e) => { if (e.key === 'Escape') setFiltersOpen(false) }}
                data-testid="filter-toggle"
                aria-expanded={filtersOpen}
                aria-label="Filters"
                className={cn(
                  'relative rounded-md md:h-8 md:w-8',
                  filtersOpen || activeFilterCount > 0
                    ? 'bg-brand-50 text-brand-700 hover:bg-brand-100'
                    : 'text-fg-faint hover:bg-surface-hover hover:text-fg-muted',
                )}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {activeFilterCount > 0 && (
                  <span
                    className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-bg px-1 text-[10px] font-semibold text-accent-fg"
                    data-testid="filter-count"
                  >
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            </Tooltip>
            {filtersOpen && (
              // z-20 — comfortably below Modal.tsx's overlay (z-40): if a
              // dialog opens on top, its own overlay fully covers and dims
              // this panel, same as the old collapsible section being
              // ordinary page content underneath a centered modal's
              // backdrop. It's exactly where it was, fully interactive,
              // once that dialog closes.
              <div
                data-testid="filter-panel"
                className="absolute right-0 top-full z-20 mt-2 w-[min(90vw,420px)] rounded-xl border border-line bg-surface-raised p-4 shadow-xl shadow-line/60"
              >
                <div className="mb-3">
                  <DateRangeControl
                    value={{ dateFrom: filters.dateFrom, dateTo: filters.dateTo }}
                    onChange={(range) => setFilters(range)}
                    presets={['all-time', 'custom']}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <MultiSelect
                    label="Type"
                    testId="filter-type"
                    allLabel="All Types"
                    options={typeOptions}
                    selected={filters.type}
                    onChange={(values) => setFilters({ type: values as typeof filters.type })}
                  />
                  <MultiSelect
                    label="Account"
                    testId="filter-account"
                    allLabel="All Accounts"
                    searchPlaceholder="Search accounts…"
                    options={accountOptions}
                    selected={filters.accountId}
                    onChange={(values) => setFilters({ accountId: values })}
                  />
                  <MultiSelect
                    label="Category"
                    testId="filter-category"
                    allLabel="All Categories"
                    searchPlaceholder="Search categories…"
                    options={categoryOptions}
                    selected={filters.categoryId}
                    onChange={(values) => setFilters({ categoryId: values })}
                  />
                  <TagInput
                    id="filter-tags"
                    testId="filter-tags"
                    label="Tags"
                    value={filters.tags}
                    onChange={(tags) => setFilters({ tags })}
                    suggestions={tags}
                    allowCreate={false}
                    placeholder="Filter by tags..."
                  />
                  {hasGroups && (
                    <MultiSelect
                      label="Sharing"
                      testId="filter-view"
                      allLabel="All"
                      options={viewOptions}
                      selected={filters.view}
                      onChange={(values) => setFilters({ view: values as typeof filters.view })}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
          {/* Real toggle (not a decorative mockup button — CLAUDE.md rule 13:
              a click that changes nothing is the worst outcome a handler can
              produce). Flips both the day-group order and each day's row
              order. Icon rotates 180° for oldest-first as the only visual
              cue — title covers the rest, matching the other icon-only
              controls in this row. */}
          <Tooltip label={`Sort by date: ${sortDir === 'newest' ? 'Newest first' : 'Oldest first'}`}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setSortDir((d) => (d === 'newest' ? 'oldest' : 'newest'))}
              data-testid="sort-direction-toggle"
              aria-label={sortDir === 'newest' ? 'Newest first' : 'Oldest first'}
              className="hide-mobile rounded-md text-fg-faint hover:bg-surface-hover hover:text-fg-muted md:h-8 md:w-8"
            >
              <ArrowUpDown className={cn('h-3.5 w-3.5 transition-transform', sortDir === 'oldest' && 'rotate-180')} />
            </Button>
          </Tooltip>
          <BookmarksButton controls={bookmarks} isMissing={(id) => missingIds.includes(id)} onJump={jumpToBookmark} />
          </div>
        </div>
      </div>

      {/* U-10: removable chips for the active occasional filters */}
      {filterChips.length > 0 && (
        <div className="filters mb-4" data-testid="active-filter-chips">
          {filterChips.map((chip) => (
            <span
              key={chip.key}
              data-testid="filter-chip"
              className="chip chip-mute"
            >
              {chip.label}
              <button
                type="button"
                onClick={chip.onClear}
                aria-label="Remove filter"
                title={`Remove ${chip.label}`}
                className="ml-0.5 rounded-full p-0.5 hover:bg-surface-hover"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      </>
      )}

      {/* Transaction list — selection has no separate "mode" anymore: every
          row carries its own always-visible checkbox (see TransactionList),
          and the bulk-action bar floats fixed to the bottom of the viewport
          once anything is checked, rather than living in a header here. */}
      <div className="card overflow-hidden px-4 py-2 sm:px-5">
        {/* "Create an account first" is onboarding advice, and it is only true
            for a user who has nothing at all. A group member with no account of
            their own still has other people's splits to read, so for them the
            date-range hint below is the useful message. */}
        {transactions.length === 0 && accounts.length === 0 && !hasGroups ? (
          <EmptyState
            icon={<Wallet className="h-10 w-10" />}
            title="No transactions yet"
            description="Create an account first, then start recording transactions."
            action={
              <Link to="/wallet/accounts">
                <Button size="sm">Go to Accounts</Button>
              </Link>
            }
          />
        ) : transactions.length === 0 ? (
          <div className="py-16 text-center text-sm text-fg-faint" data-testid="transactions-empty">
            {dateRangeLabel || viewLabel ? (
              <>
                <p>
                  No transactions
                  {viewLabel && (
                    <> under <span className="font-medium text-fg-subtle">{viewLabel}</span></>
                  )}
                  {dateRangeLabel && (
                    <> in <span className="font-medium text-fg-subtle">{dateRangeLabel}</span></>
                  )}
                  .
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1">
                  {dateRangeLabel && (
                    <button
                      type="button"
                      onClick={() => setFilters({ dateFrom: '', dateTo: '' })}
                      data-testid="empty-show-all-time"
                      className="rounded-lg px-3 py-1.5 text-sm font-medium text-brand-600 hover:bg-brand-50 hover:underline"
                    >
                      Search all time instead
                    </button>
                  )}
                  {viewLabel && (
                    <button
                      type="button"
                      onClick={() => setFilters({ view: [] })}
                      data-testid="empty-show-all-views"
                      className="rounded-lg px-3 py-1.5 text-sm font-medium text-brand-600 hover:bg-brand-50 hover:underline"
                    >
                      Show all transactions
                    </button>
                  )}
                </div>
              </>
            ) : (
              'No transactions match your current filters.'
            )}
          </div>
        ) : (
          <>
            {/* Select-all (in the floating bulk bar) only ever covers what's
                actually rendered — the currently-loaded page, same as the
                reference pattern this was modeled on. */}
            <TransactionList
              transactions={visibleTransactions}
              accounts={accounts}
              categories={categories}
              onEdit={crud.openEdit}
              onDelete={handleDeleteTransaction}
              onSplit={hasGroups ? openSplitDialog : undefined}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleSelect}
              onToggleDay={handleToggleDay}
              highlightId={searchParams.get('txn') ?? undefined}
              bookmarks={bookmarks}
              sortDir={sortDir}
            />
            <div className="divider" />
            <div className="flex items-center gap-3 pb-3">
              <span className="text-sm text-fg-subtle">
                Showing {visibleTransactions.length} of {transactions.length}
              </span>
              {shownCount < transactions.length && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="ml-auto"
                  onClick={() => setVisibleCount(shownCount + PAGE_SIZE)}
                  data-testid="load-more-transactions"
                >
                  Load more
                </Button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Floating bulk-action bar — fixed to the bottom of the viewport
          (not the list), so it stays reachable regardless of scroll
          position, the same way the reference design's own selection bar
          sits near the pagination controls rather than up in a header that
          scrolls out of view. Appears purely because selectedIds is
          non-empty; no separate "mode" gates it. */}
      {selectedIds.size > 0 && (
        <BulkActionBar
          testId="bulk-action-bar"
          count={selectedIds.size}
          onClear={clearSelection}
          selectAll={
            !allSelected ? (
              <button
                type="button"
                onClick={handleSelectAll}
                className="whitespace-nowrap text-sm font-medium text-brand-600 hover:underline"
              >
                Select all {visibleTransactions.length}
              </button>
            ) : undefined
          }
        >
          <Button data-testid="bulk-edit-btn" variant="secondary" size="sm" onClick={() => setBulkEditOpen(true)}>
            <Tag className="h-3.5 w-3.5" /> Categorise {selectedIds.size}
          </Button>
          <Button data-testid="bulk-split-btn" variant="primary" size="sm" onClick={() => setBulkSplitOpen(true)}>
            <Users className="h-3.5 w-3.5" /> Split
          </Button>
          <Button data-testid="bulk-delete-btn" variant="danger" size="sm" onClick={() => setBulkDeleteOpen(true)}>
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </Button>
          <Button data-testid="bulk-export-btn" variant="secondary" size="sm" onClick={() => setExportOpen(true)}>
            <Download className="h-3.5 w-3.5" /> Export
          </Button>
        </BulkActionBar>
      )}

      <TransactionForm
        open={crud.formOpen}
        onOpenChange={(open) => { crud.closeForm(open); if (!open) setComposerDraft(null) }}
        transaction={crud.editingItem}
        accounts={accounts}
        categories={categories}
        defaultAccountId={filters.accountId.length === 1 ? filters.accountId[0] : null}
        availableTags={tags}
        initialDraft={composerDraft ?? undefined}
        onSubmit={crud.editingItem ? handleUpdateTransaction : handleAddTransaction}
        onLinkTransfer={
          crud.editingItem && !crud.editingItem.hasSplits
            ? () => { setLinkTarget(crud.editingItem); crud.closeForm(false) }
            : undefined
        }
        onQuickLinkTransfer={crud.editingItem && !crud.editingItem.hasSplits ? handleQuickLinkTransfer : undefined}
        onLinkExistingTransfer={crud.editingItem ? undefined : handleLinkExistingTransfer}
      />

      <LinkTransferDialog
        open={!!linkTarget}
        onOpenChange={(open) => { if (!open) setLinkTarget(null) }}
        transaction={linkTarget}
        accounts={accounts}
        onLink={handleLinkTransfer}
      />

      <SplitDialog
        open={!!splitTarget}
        onOpenChange={(open) => { if (!open) setSplitTarget(null) }}
        transaction={splitTarget}
        currentUserId={currentUserId}
        onSaved={() => { setSplitTarget(null); loadTransactions(filtersRef.current).catch(() => {}) }}
      />

      <ExportModal
        open={exportOpen}
        onOpenChange={setExportOpen}
        transactions={transactions}
        accounts={accounts}
        categories={categories}
        onExport={handleExport}
      />

      {/* Bulk delete confirmation */}
      <ConfirmDeleteModal
        open={bulkDeleteOpen}
        onOpenChange={(open) => { if (!open) setBulkDeleteOpen(false) }}
        title={`Delete ${selectedIds.size} transaction${selectedIds.size !== 1 ? 's' : ''}?`}
        description="This cannot be undone."
        onConfirm={handleBulkDelete}
        confirmLabel={`Delete ${selectedIds.size}`}
        confirmTestId="confirm-bulk-delete"
      />

      {/* Mounted only while open, so the dialog's fields reset by unmounting
          rather than via a state-resetting effect. */}
      {bulkEditOpen && (
        <BulkEditDialog
          open
          onOpenChange={setBulkEditOpen}
          selectedTransactionIds={Array.from(selectedIds)}
          transactions={transactions}
          categories={categories}
          availableTags={tags}
          hasAiKey={hasAnthropicKey}
          onApply={handleBulkEdit}
          onApplySuggestions={handleApplySuggestions}
        />
      )}

      <BulkSplitDialog
        open={bulkSplitOpen}
        onOpenChange={setBulkSplitOpen}
        selectedTransactionIds={Array.from(selectedIds)}
        transactions={transactions}
        currentUserId={currentUserId}
        onSave={() => {
          setBulkSplitOpen(false)
          setSelectedIds(new Set())
                loadTransactions(filtersRef.current).catch(() => {})
        }}
      />
    </div>
  )
}
