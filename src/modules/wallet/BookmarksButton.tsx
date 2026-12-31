import { useEffect, useRef, useState } from 'react'
import { Bookmark, X } from 'lucide-react'
import { bookmarkSource, type ReviewBookmark, type ReviewBookmarks } from '@/hooks/useReviewBookmark'

interface BookmarksButtonProps {
  controls: ReviewBookmarks
  /** Rows known to be deleted: their line can't be drawn, so they are removed from here. */
  isMissing: (id: string) => boolean
  onJump: (bookmark: ReviewBookmark) => void
}

/** Count of bookmarks on the page, opening a list to jump to any of them. */
export function BookmarksButton({ controls, isMissing, onJump }: BookmarksButtonProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const { bookmarks, removeBookmark } = controls

  useEffect(() => {
    if (!open) return
    function handleOutsideMouseDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutsideMouseDown)
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown)
  }, [open])

  if (bookmarks.length === 0) return null

  return (
    <div
      // ml-auto: where the row wraps on a phone, the list needs the right edge.
      className="relative ml-auto"
      ref={rootRef}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return
        setOpen(false)
        triggerRef.current?.focus()
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        data-testid="bookmarks-button"
        aria-expanded={open}
        aria-label={`Bookmarks (${bookmarks.length})`}
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 items-center gap-1.5 rounded-md bg-brand-50 px-2 text-sm font-medium text-brand-700 hover:bg-brand-100"
      >
        <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
        {bookmarks.length}
      </button>
      {open && (
        <div
          data-testid="bookmarks-list"
          className="absolute right-0 top-full z-30 mt-2 max-h-80 w-[min(80vw,280px)] overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface-raised p-1 shadow-xl shadow-line/60"
        >
          {[...bookmarks].sort((a, b) => b.date.localeCompare(a.date)).map((b) => (
            <div key={b.id} className="flex items-center gap-1">
              <button
                type="button"
                className="min-w-0 flex-1 rounded-lg px-2.5 py-2 text-left text-sm text-fg [overflow-wrap:anywhere] hover:bg-surface-sunken"
                onClick={() => {
                  setOpen(false)
                  onJump(b)
                }}
              >
                {b.comment || 'Bookmark'}
                <span className="block text-xs text-fg-subtle">
                  {bookmarkSource(b)}
                  {isMissing(b.id) && ' · no longer exists'}
                </span>
              </button>
              {isMissing(b.id) && (
                <button
                  type="button"
                  className="rounded p-2 text-fg-muted hover:bg-surface-hover"
                  aria-label="Remove bookmark"
                  onClick={() => void removeBookmark(b)}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
