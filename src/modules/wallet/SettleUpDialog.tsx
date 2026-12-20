import { useState, useEffect, useCallback } from 'react'
import { format, parseISO } from 'date-fns'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { api } from '@/lib/api'
import { formatMYR } from '@/lib/utils'
import type { GroupBalance } from '@/types/household.types'

interface PreviewLine {
  splitId: string
  merchant: string
  date: string
  applied: number
  /** Cleared by cancelling a debt running the other way, rather than by cash. */
  netted: number
  paid: number
  clears: boolean
}

interface Preview {
  theyOweYou: number
  youOweThem: number
  /** min(each direction) — discharged on both sides, no money. */
  offset: number
  /** Positive when they owe you; negative when you owe them. */
  net: number
  payerId: string | null
  outstanding: number
  requested: number
  applied: number
  capped: boolean
  lines: PreviewLine[]
}

interface SettleAccount {
  id: string
  name: string
  isShared?: boolean
  sharedByUsername?: string
}

interface SettleUpDialogProps {
  groupId: string
  balance: GroupBalance | null
  currentUserId: string
  accounts: SettleAccount[]
  /** The period on screen. Inherited so the dialog settles what you were looking at. */
  range?: { dateFrom: string; dateTo: string }
  /**
   * Bulk-settle mode (FEAT: multi-select settle from Shared activity):
   * settles exactly these splits — debtor-side only, since the caller picked
   * specific owed rows. When set, the netting preview and date-scope are
   * skipped (a fixed id list needs neither — the splits are already named),
   * and the amount is capped at `totalOutstanding` rather than freely typed.
   */
  shareIds?: string[]
  totalOutstanding?: number
  onClose: () => void
  onSettled: () => void
}

/**
 * Records a settlement between the current user and a counterparty: creates
 * real transfer transactions on both ledgers (their side only when a shared
 * account is chosen).
 */
export function SettleUpDialog({ groupId, balance, currentUserId, accounts, range, shareIds, totalOutstanding, onClose, onSettled }: SettleUpDialogProps) {
  const [form, setForm] = useState({ myAccountId: '', amount: '', note: '' })
  const [settling, setSettling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const isBulkSelection = !!shareIds && shareIds.length > 0
  const selectionCap = Math.round((totalOutstanding ?? 0) * 100) / 100
  // BUG-038: what can actually be paid — the selection, else the net once the preview knows it, else the balance.
  const payCap = isBulkSelection
    ? selectionCap
    : Math.round(Math.abs(preview?.net ?? balance?.amount ?? 0) * 100) / 100

  useEffect(() => {
    if (balance) {
      setError(null) // eslint-disable-line react-hooks/set-state-in-effect
      setNotice(null)
      setForm({
        myAccountId: '',
        amount: String(isBulkSelection ? selectionCap : Math.round(balance.amount * 100) / 100),
        note: '',
      })
    }
  }, [balance, isBulkSelection, selectionCap])

  // balance semantics: fromUserId owes toUserId. Direction from the caller's view:
  const iAmCreditor = !!balance && balance.toUserId === currentUserId
  const counterpartyUsername = balance ? (iAmCreditor ? balance.fromUsername : balance.toUsername) : ''

  // Only my own accounts. The counterparty's selector is gone: when I am the
  // debtor they book their own leg on confirmation, and when I am the creditor
  // I am recording receipt, which needs only my side. That selector was filtered
  // to accounts the other person had shared into the group — which nobody had —
  // so it silently dropped the other half of every settlement.
  const myAccounts = accounts.filter((a) => !a.isShared)

  // What this amount would actually clear, computed server-side by the same
  // functions the commit uses — a preview that reimplemented the FIFO spread
  // would be a promise the commit does not have to keep.
  const counterpartyId = balance ? (iAmCreditor ? balance.fromUserId : balance.toUserId) : ''
  // Pulled out of the optional prop: an optional-chained member in a dependency
  // list is not something the compiler can prove stable, so it gives up on the
  // memoization entirely.
  const dateFrom = range?.dateFrom
  const dateTo = range?.dateTo

  const loadPreview = useCallback(async () => {
    // Bulk selection already names its exact splits — there is nothing for a
    // FIFO/netting preview to say that "Settling N selected transactions"
    // doesn't, and the date range is deliberately ignored in this mode.
    if (!balance || isBulkSelection) { setPreview(null); return }
    try {
      // No amount floor any more: a zero-net pair is a real settlement — the two
      // piles cancel and nothing moves — so the preview has to load for it too.
      const res = await api.post<Preview>('/settlements/preview', {
        groupId,
        counterpartyId,
        amount: form.amount === '' ? undefined : Number(form.amount),
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      })
      setPreview(res)
      // BUG-038: the default (the gross balance) can exceed what is payable once netting or a date scope is known.
      const cap = Math.round(Math.abs(res.net) * 100) / 100
      setForm((f) => (f.amount !== '' && Number(f.amount) > cap ? { ...f, amount: String(cap) } : f))
    } catch {
      // A preview is an aid, not a gate: if it fails the dialog still settles.
      setPreview(null)
    }
  }, [balance, counterpartyId, form.amount, groupId, dateFrom, dateTo, isBulkSelection])

  useEffect(() => {
    // Debounced so typing an amount does not fire a request per keystroke.
    const t = setTimeout(loadPreview, 300)
    return () => clearTimeout(t)
  }, [loadPreview])

  const handleSettle = async () => {
    if (!balance) return
    setSettling(true)
    setError(null)
    try {
      // The debtor-side leg is an expense on fromAccountId; the creditor-side leg
      // is an income on toAccountId. Map "my"/"their" account onto those roles by
      // direction, and tell the server who the debtor is (B-01).
      // My account fills whichever role I am in; the other side is left for the
      // other person.
      const res = await api.post<{ id: string; message?: string }>('/settlements', {
        groupId,
        ...(iAmCreditor ? { fromUserId: balance.fromUserId } : { toUserId: balance.toUserId }),
        amount: Number(form.amount),
        note: form.note,
        // The scope the figures above were computed over. Sending it is what
        // makes "settle this month" mean the month you were looking at — not
        // meaningful for a fixed selection, which ignores date scope entirely.
        dateFrom: isBulkSelection ? undefined : (dateFrom || undefined),
        dateTo: isBulkSelection ? undefined : (dateTo || undefined),
        ...(isBulkSelection ? { shareIds } : {}),
        ...(iAmCreditor
          ? { toAccountId: form.myAccountId }
          : { fromAccountId: form.myAccountId }),
      })
      // B-18: surface a capped-amount notice; the settlement is already recorded.
      if (res?.message) {
        setNotice(res.message)
        setSettling(false)
        return
      }
      onSettled()
    } catch (err: unknown) {
      setError((err as Error)?.message ?? 'Failed to record settlement')
    } finally {
      setSettling(false)
    }
  }

  if (!balance) return null

  return (
    <Modal open={!!balance} onOpenChange={onClose} title="Settle Up">
      <div className="space-y-4">
        <p className="text-sm text-fg-muted" data-testid="settle-description">
          {isBulkSelection
            ? <>Settling {shareIds!.length} selected transaction{shareIds!.length === 1 ? '' : 's'} with <strong>{balance.toUsername}</strong></>
            : iAmCreditor
              ? <>Recording that <strong>{balance.fromUsername}</strong> paid you</>
              : <>Recording your payment to <strong>{balance.toUsername}</strong></>
          }
        </p>
        {/* The netting, stated rather than hidden. Only when there is any: with
            debt in one direction only this is three lines saying one number. */}
        {preview && preview.offset > 0.005 && (
          <div className="rounded-lg border border-line-subtle bg-surface-sunken p-3 text-xs" data-testid="settle-netting">
            <div className="flex justify-between">
              <span className="text-fg-muted">{counterpartyUsername} owes you</span>
              <span className="tabular-nums text-fg-muted">{formatMYR(preview.theyOweYou)}</span>
            </div>
            <div className="mt-1 flex justify-between">
              <span className="text-fg-muted">You owe {counterpartyUsername}</span>
              <span className="tabular-nums text-fg-muted">{formatMYR(preview.youOweThem)}</span>
            </div>
            <div className="mt-1 flex justify-between">
              <span className="text-fg-muted">Netted off</span>
              <span className="tabular-nums text-fg-muted">−{formatMYR(preview.offset)}</span>
            </div>
            <div className="mt-1.5 flex justify-between border-t border-line pt-1.5 font-medium">
              <span className="text-fg">
                {Math.abs(preview.net) < 0.005
                  ? 'Nothing left to pay'
                  : preview.payerId === currentUserId
                    ? `You pay ${counterpartyUsername}`
                    : `${counterpartyUsername} pays you`}
              </span>
              <span className="tabular-nums text-fg">{formatMYR(Math.abs(preview.net))}</span>
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-fg-muted mb-1">Amount</label>
          <Input
            type="number"
            step="0.01"
            max={payCap}
            value={form.amount}
            onChange={(e) => {
              const raw = e.target.value
              // Capped, not just validated-on-submit: a selection names exact
              // splits, so there is nothing for an amount above their total to
              // mean (CLAUDE.md §2 rule 10 — a cap enforced only server-side
              // would read as accepted until the submit failed).
              if (raw !== '' && Number(raw) > payCap) {
                setForm((f) => ({ ...f, amount: String(payCap) }))
                return
              }
              setForm((f) => ({ ...f, amount: raw }))
            }}
          />
          <p className="mt-1 text-xs text-fg-faint">
            {isBulkSelection ? `Capped at ${formatMYR(selectionCap)}, the selected total.` : `Up to ${formatMYR(payCap)}. Pay less to settle part of it.`}
          </p>
        </div>

        {preview && preview.lines.length > 0 && (
          <div className="rounded-lg border border-line-subtle bg-surface-sunken p-3" data-testid="settle-preview">
            <p className="mb-1.5 text-xs font-medium text-fg-muted">
              {preview.capped
                ? `More than is owed — ${formatMYR(preview.applied)} will be applied, clearing:`
                : 'This clears:'}
            </p>
            <ul className="space-y-1">
              {preview.lines.map((l) => (
                <li key={l.splitId} className="flex items-center justify-between text-xs" data-testid="settle-preview-line">
                  <span className="min-w-0 truncate text-fg-muted">
                    {l.merchant || '(no merchant)'}
                    <span className="ml-1.5 text-fg-faint">
                      {l.date && format(parseISO(l.date), 'dd MMM')}
                    </span>
                  </span>
                  <span className="ml-3 shrink-0 tabular-nums text-fg-muted">
                    {formatMYR(l.applied)}
                    {/* How it was cleared, when it was not simply paid. Netting
                        and paying leave the same claim settled but very
                        different marks in the ledger. */}
                    {l.netted > 0.005 && (
                      <span className="ml-1 text-fg-faint">
                        {l.paid > 0.005 ? `(${formatMYR(l.netted)} netted)` : 'netted'}
                      </span>
                    )}
                    {/* Says which of these the payment finishes off. Chipping at
                        a claim and clearing it look identical in a list of
                        amounts, and only one of them removes it from the queue. */}
                    {!l.clears && <span className="ml-1 text-fg-faint">part</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Select
          label={iAmCreditor ? 'Deposit into (your account)' : 'Pay from (your account)'}
          id="settle-my-account"
          options={[
            { value: '', label: '— select account —' },
            ...myAccounts.map((a) => ({ value: a.id, label: a.name })),
          ]}
          value={form.myAccountId}
          onChange={(e) => setForm((f) => ({ ...f, myAccountId: e.target.value }))}
        />
        {/* Says what happens next. Recording a payment does not clear the debt
            on its own — the other person has to say it arrived. */}
        <p className="text-xs text-fg-faint" data-testid="settle-explainer">
          {iAmCreditor
            ? `This records that ${counterpartyUsername} paid you, and books the money into your account.`
            : `This books the payment out of your account. ${counterpartyUsername} confirms it arrived before the balance clears.`}
        </p>
        <div>
          <label className="block text-xs font-medium text-fg-muted mb-1">Note (optional)</label>
          <Input
            placeholder="e.g. cash settlement"
            value={form.note}
            onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
          />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {notice ? (
          <>
            <p className="text-sm text-amber-700">{notice}</p>
            <div className="flex justify-end gap-2 pt-2">
              <Button onClick={onSettled}>Done</Button>
            </div>
          </>
        ) : (
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button
              onClick={handleSettle}
              disabled={settling || !form.myAccountId || !form.amount}
            >
              {settling ? 'Recording…' : 'Record Settlement'}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  )
}
