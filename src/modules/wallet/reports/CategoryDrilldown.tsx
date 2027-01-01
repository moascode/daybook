import { useState } from 'react'
import { Link } from 'react-router-dom'
import { parseISO, format, endOfMonth } from 'date-fns'
import { Modal } from '@/components/ui/Modal'
import { spendAmount } from '@/hooks/useWallet'
import { formatMYR } from '@/lib/utils'
import { UNCATEGORISED } from '@/modules/wallet/dashboard/insights'
import { transactionsLink } from '@/modules/wallet/dashboard/links'
import { tagBreakdown, sum, average, UNCATEGORISED_KEY, type CategoryLabelInfo } from '@/modules/wallet/reports/insights'
import type { Transaction } from '@/types/wallet.types'

interface CategoryDrilldownProps {
  categoryKey: string
  info: CategoryLabelInfo
  /** The report window, oldest first. */
  months: string[]
  /** This category's own-account rows, any month. */
  txns: Transaction[]
  onClose: () => void
}

const BAR_HEIGHT = 110
const SUBTLE = 'rgb(var(--fg-subtle))'

export function CategoryDrilldown({ categoryKey, info, months, txns, onClose }: CategoryDrilldownProps) {
  const [month, setMonth] = useState<number | null>(null)
  const [tag, setTag] = useState<string | null>(null)

  const inWindow = txns.filter((t) => months.includes(t.date.slice(0, 7)))
  // Month totals come from the rows, not the tags: tags overlap.
  const totals = months.map((m) => sum(inWindow.filter((t) => t.date.startsWith(m)).map(spendAmount)))
  const tags = tagBreakdown(inWindow, months)
  const picked = tags.find((t) => t.tag === tag)
  const max = Math.max(1, ...totals)
  const scopeTotal = month === null ? sum(totals) : totals[month]
  const label = (m: string, pattern = 'MMM yy') => format(parseISO(`${m}-01`), pattern)
  const name = (t: string) => t || 'Untagged'

  const from = months[month ?? 0]
  const to = months[month ?? months.length - 1]
  const link = `${transactionsLink({
    categoryId: categoryKey === UNCATEGORISED_KEY ? UNCATEGORISED : categoryKey,
    dateFrom: `${from}-01`,
    dateTo: format(endOfMonth(parseISO(`${to}-01`)), 'yyyy-MM-dd'),
  })}&view=mine`

  return (
    <Modal open onOpenChange={(open) => { if (!open) onClose() }} title={info.label} className="max-w-2xl">
      <div data-testid="category-drilldown">
        <p className="card-sub" aria-live="polite" data-testid="drill-summary">
          {picked
            ? `${name(picked.tag)}: ${formatMYR(picked.total)} in ${months.length} months`
            : `${formatMYR(sum(totals))} total, ${formatMYR(average(totals))} a month`}
        </p>

        {/* Scrolls sideways for long windows, opening on the newest month. */}
        <div
          className="overflow-x-auto"
          style={{ display: 'flex', gap: 'var(--s2)', margin: 'var(--s4) 0' }}
          ref={(el) => { if (el && month === null && tag === null) el.scrollLeft = el.scrollWidth }}
        >
          {months.map((m, i) => {
            const value = picked ? picked.values[i] : totals[i]
            return (
              <button
                key={m} type="button" aria-pressed={month === i} data-testid="drill-month" data-month={m}
                onClick={() => setMonth(month === i ? null : i)}
                className={`rounded-lg border p-1 ${month === i ? 'border-line-strong bg-surface-hover' : 'border-transparent'}`}
                style={{ flex: '1 0 76px' }}
              >
                <span className="money" style={{ display: 'block', fontSize: 11 }}>{formatMYR(value)}</span>
                <span style={{ display: 'flex', alignItems: 'flex-end', height: BAR_HEIGHT, margin: 'var(--s2) 0' }}>
                  <span className="rounded" style={{ position: 'relative', width: '100%', height: `${Math.max(0, totals[i] / max) * 100}%`, overflow: 'hidden' }}>
                    <span style={{ position: 'absolute', inset: 0, background: info.color, opacity: picked ? 0.25 : 1 }} />
                    {picked && totals[i] > 0 && (
                      <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${Math.max(0, Math.min(1, picked.values[i] / totals[i])) * 100}%`, background: info.color }} />
                    )}
                  </span>
                </span>
                <span className="card-sub" style={{ display: 'block' }}>{label(m)}</span>
              </button>
            )
          })}
        </div>

        <p className="card-sub">By tag, {month === null ? `all ${months.length} months` : `${label(months[month], 'MMMM yyyy')} only`}</p>
        {tags.map((t) => {
          const value = month === null ? t.total : t.values[month]
          if (month !== null && value === 0) return null
          const pct = scopeTotal > 0 ? (value / scopeTotal) * 100 : 0
          return (
            <button
              key={t.tag} type="button" aria-pressed={tag === t.tag} data-testid="drill-tag"
              onClick={() => setTag(tag === t.tag ? null : t.tag)}
              className={`w-full rounded-lg border p-2 text-left text-sm ${tag === t.tag ? 'border-line-strong bg-surface-hover' : 'border-transparent'}`}
              style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) auto 44px', gap: 'var(--s3)', alignItems: 'center' }}
            >
              <span className="truncate">{name(t.tag)}</span>
              <span className="rounded-full bg-surface-hover" style={{ height: 6 }}>
                <span className="rounded-full" style={{ display: 'block', height: 6, width: `${Math.max(0, Math.min(100, pct))}%`, background: info.color }} />
              </span>
              <span className="money">{formatMYR(value)}</span>
              <span style={{ color: SUBTLE, textAlign: 'right' }}>{Math.round(pct)}%</span>
            </button>
          )
        })}
        {tags.some((t) => t.tag !== '') && <p className="card-sub">A transaction with several tags counts under each.</p>}

        <Link to={link} className="mt-3 inline-block text-sm underline">View these transactions</Link>
      </div>
    </Modal>
  )
}
