import { parseISO, format } from 'date-fns'
import { formatMYR } from '@/lib/utils'
import { useChartTip } from '@/modules/wallet/reports/useChartTip'
import { useIsMobile } from '@/modules/wallet/reports/useIsMobile'
import type { CategoryTrendRow, TrendMeasure } from '@/modules/wallet/reports/insights'

interface CategoryTrendsProps {
  hasEnoughHistory: boolean
  rows: CategoryTrendRow[]
  measure: TrendMeasure
  onMeasureChange: (measure: TrendMeasure) => void
  windowLabel: string
  /** The window's months, oldest first — one per sparkline value. */
  months: string[]
  /** All categories together, in RM whatever the measure; null without history. */
  totalRow: CategoryTrendRow | null
  /** The anchor month's name (BUG-021), heading the column that used to say "This month". */
  anchorName: string
  /** Opens the drill-down for one category. */
  onSelect: (key: string) => void
}

const ROW_COLUMNS = '160px minmax(0,1fr) 108px 108px 100px 100px 80px'
// The header row is hidden on phones, so each figure there carries its own label
// and the category name takes a line of its own.
const PHONE_COLUMNS = '1fr 1fr auto'
export function CategoryTrends({ hasEnoughHistory, rows, totalRow, measure, onMeasureChange, windowLabel, months, anchorName, onSelect }: CategoryTrendsProps) {
  // The seven columns need more room than a tablet beside the sidebar has.
  const isMobile = useIsMobile('(max-width: 1180px)')
  return (
    <section className="card card-pad c12" data-testid="category-trends">
      <div className="card-head">
        <div>
          <div className="card-title">Category trends</div>
          <div className="card-sub">Monthly spend per category, {windowLabel}</div>
        </div>
        <div className="segment" role="tablist" aria-label="Trend measure" style={{ marginLeft: 'auto' }}>
          <button type="button" role="tab" aria-selected={measure === 'amount'} onClick={() => onMeasureChange('amount')}>Amount</button>
          <button type="button" role="tab" aria-selected={measure === 'share'} onClick={() => onMeasureChange('share')}>Share</button>
        </div>
      </div>

      {!hasEnoughHistory ? (
        <p style={{ fontSize: 'var(--t-sm)', color: 'rgb(var(--fg-subtle))' }}>Needs 3 months of history</p>
      ) : (
        <>
          {!isMobile && <div className="lhead" style={{ gridTemplateColumns: ROW_COLUMNS }}>
            <span>Category</span>
            <span>{months.length}-month shape</span>
            <span className="num">Total</span>
            <span className="num">Peak</span>
            <span className="num">12-mo avg</span>
            <span className="num">{anchorName}</span>
            <span className="num">Change</span>
          </div>}
          {rows.map((row) => (
            <TrendRow key={row.key} onSelect={() => onSelect(row.key)} testId="category-trend-row" row={row} measure={measure} months={months} anchorName={anchorName} isMobile={isMobile} />
          ))}
          {totalRow && (
            <TrendRow testId="category-trend-total" row={measure === 'share' ? { ...totalRow, label: 'All spending (RM)' } : totalRow} measure="amount" months={months} anchorName={anchorName} isMobile={isMobile} />
          )}
        </>
      )}
    </section>
  )
}

interface TrendRowProps {
  testId: string
  row: CategoryTrendRow
  measure: TrendMeasure
  months: string[]
  anchorName: string
  isMobile: boolean
  /** Absent on the totals row. */
  onSelect?: () => void
}

function TrendRow({ testId, row, measure, months, anchorName, isMobile, onSelect }: TrendRowProps) {
  const show = (v: number) => (measure === 'amount' ? formatMYR(v) : `${v.toFixed(1)}%`)
  const monthName = (m: string) => format(parseISO(`${m}-01`), months.length > 12 ? 'MMM yy' : 'MMM')
  const peak = row.peak && `${show(row.peak.value)} · ${monthName(row.peak.month)}`
  return (
    <div
      className="lrow"
      style={{ gridTemplateColumns: isMobile ? PHONE_COLUMNS : ROW_COLUMNS, cursor: onSelect ? 'pointer' : undefined }}
      data-testid={testId}
      // The sparkline keeps its own tap for values; the name button below carries the keyboard path.
      onClick={onSelect && ((e) => { if (!(e.target as Element).closest('.chart')) onSelect() })}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s3)', minWidth: 0, gridColumn: isMobile ? '1 / -1' : undefined }}>
        <span className="cat-dot" style={{ background: row.color }} />
        <div style={{ minWidth: 0 }}>
          {onSelect ? (
            <button type="button" className="tname" style={{ fontSize: 'var(--t-sm)', display: 'block', textAlign: 'left' }}>{row.label}</button>
          ) : (
            <span className="tname" style={{ fontSize: 'var(--t-sm)', display: 'block' }}>{row.label}</span>
          )}
          {isMobile && peak && <span className="card-sub" style={{ display: 'block' }} data-testid="trend-peak">Peak {peak}</span>}
        </div>
      </div>
      {!isMobile && <Sparkline values={row.sparkline} color={row.color} months={months} show={show} />}
      <div className="num money" style={{ fontWeight: 600, textAlign: isMobile ? 'left' : undefined }}>
        {isMobile && <span className="card-sub" style={{ display: 'block' }}>Total</span>}
        <span data-testid="trend-total">{show(row.total)}</span>
      </div>
      {!isMobile && (
        <div className="num money" data-testid="trend-peak">
          {row.peak ? <>{show(row.peak.value)}<span className="card-sub" style={{ display: 'block' }}>{monthName(row.peak.month)}</span></> : '—'}
        </div>
      )}
      {!isMobile && <div className="num money">{show(row.average)}</div>}
      <div className="num money" style={{ textAlign: isMobile ? 'left' : undefined }}>
        {isMobile && <span className="card-sub" style={{ display: 'block' }}>{anchorName}</span>}
        {show(row.current)}
      </div>
      <div className="num">
        <span className={`chip ${row.chipClass}`} data-testid="trend-change">{row.changeLabel}</span>
      </div>
    </div>
  )
}

function Sparkline({ values, color, months, show }: { values: number[]; color: string; months: string[]; show: (v: number) => string }) {
  const { tip, hit } = useChartTip()
  const max = Math.max(1, ...values)
  const width = 300
  const height = 32
  const step = values.length > 1 ? width / (values.length - 1) : width
  const path = values
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${(height - (v / max) * height).toFixed(1)}`)
    .join(' ')
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ height, width: '100%' }}>
        <path d={path} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
        {/* shortcut: pointer only — a tab stop per month per category would bury the page; Total and Peak carry the figures as text. */}
        {values.map((v, i) => (
          <rect
            key={months[i]} data-testid="spark-hit" data-month={months[i]}
            x={i * step - step / 2} y={0} width={step} height={height}
            {...hit(<><div className="big">{format(parseISO(`${months[i]}-01`), 'MMM yyyy')}</div><div>{show(v)}</div></>)}
          />
        ))}
      </svg>
      {tip}
    </div>
  )
}
