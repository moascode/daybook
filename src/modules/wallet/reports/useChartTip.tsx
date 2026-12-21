import { useEffect, useState, type ReactNode, type PointerEvent, type FocusEvent } from 'react'

interface Tip { x: number; y: number; content: ReactNode }

/**
 * Hover/tap values for the Reports charts. Spread `hit(content)` on an SVG
 * target inside a `.chart` element and render `tip` in that same element.
 * Position comes from the target's own box, so a letterboxed viewBox is fine.
 */
export function useChartTip() {
  const [state, setState] = useState<Tip | null>(null)
  const open = state !== null

  // A finger never "leaves", so the next touch anywhere dismisses the tip.
  useEffect(() => {
    if (!open) return
    const close = () => setState(null)
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  const show = (target: Element, content: ReactNode) => {
    const box = target.closest('.chart')!.getBoundingClientRect()
    const rect = target.getBoundingClientRect()
    setState({ x: rect.left + rect.width / 2 - box.left, y: rect.top - box.top, content })
  }

  const hit = (content: ReactNode) => ({
    fill: 'transparent',
    onPointerEnter: (e: PointerEvent<SVGElement>) => show(e.currentTarget, content),
    onPointerDown: (e: PointerEvent<SVGElement>) => show(e.currentTarget, content),
    onPointerLeave: (e: PointerEvent<SVGElement>) => { if (e.pointerType === 'mouse') setState(null) },
    onFocus: (e: FocusEvent<SVGElement>) => show(e.currentTarget, content),
    onBlur: () => setState(null),
  })

  const tip = state && (
    <div
      className="tip"
      data-testid="chart-tip"
      aria-hidden="true"
      style={{ left: state.x, top: state.y, zIndex: 10 }}
      // Keep the tip inside the chart at its first and last month.
      ref={(el) => {
        if (!el) return
        const half = el.offsetWidth / 2
        const width = el.parentElement!.clientWidth
        el.style.left = `${Math.max(half, Math.min(width - half, state.x))}px`
      }}
    >
      {state.content}
    </div>
  )

  return { tip, hit }
}
