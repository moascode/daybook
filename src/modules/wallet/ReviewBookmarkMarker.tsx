import { useEffect, useRef, useState } from 'react'
import { Bookmark, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { BOOKMARK_COMMENT_MAX, markerId, type ReviewBookmark, type ReviewBookmarks } from '@/hooks/useReviewBookmark'

/** The line drawn directly under a bookmarked row, carrying its comment. */
export function ReviewBookmarkMarker({ rowId, controls }: { rowId: string; controls: ReviewBookmarks }) {
  const bookmark = controls.bookmarks.find((b) => b.id === rowId)
  const editing = controls.editingId === rowId
  const commentRef = useRef<HTMLButtonElement>(null)
  const wasEditingRef = useRef(false)

  // Closing the editor hands focus back to the comment it replaced.
  useEffect(() => {
    if (wasEditingRef.current && !editing) commentRef.current?.focus()
    wasEditingRef.current = editing
  }, [editing])

  if (!bookmark) return null

  return (
    <div
      id={markerId(rowId)}
      tabIndex={-1}
      data-testid="review-bookmark"
      className="flex items-center gap-2 rounded py-1 text-xs font-medium text-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
    >
      <span className="h-px min-w-4 flex-1 bg-brand-400" />
      <Bookmark className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
      {editing ? (
        <CommentEditor bookmark={bookmark} controls={controls} />
      ) : (
        <>
          <button
            ref={commentRef}
            type="button"
            className="min-w-0 max-w-[75%] rounded px-1 py-1 [overflow-wrap:anywhere] hover:underline"
            aria-label={bookmark.comment ? `Edit comment: ${bookmark.comment}` : 'Add a comment'}
            onClick={() => void controls.openBookmark(bookmark)}
          >
            {bookmark.comment || 'Bookmark'}
          </button>
          <button
            type="button"
            className="flex-shrink-0 rounded p-1 hover:bg-surface-hover"
            aria-label="Remove bookmark"
            onClick={() => void controls.removeBookmark(bookmark)}
          >
            <X className="h-3 w-3" />
          </button>
        </>
      )}
      <span className="h-px min-w-4 flex-1 bg-brand-400" />
    </div>
  )
}

function CommentEditor({ bookmark, controls }: { bookmark: ReviewBookmark; controls: ReviewBookmarks }) {
  const [comment, setComment] = useState(bookmark.comment)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => inputRef.current?.select(), [])

  return (
    <form
      className="flex min-w-0 items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void controls.saveComment(bookmark, comment)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') controls.cancelEdit()
      }}
    >
      <div className="w-64 min-w-0">
        <Input
          ref={inputRef}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={BOOKMARK_COMMENT_MAX}
          placeholder="Add a comment (optional)"
          aria-label="Bookmark comment"
          className="w-full py-1 font-normal text-fg"
        />
      </div>
      <Button type="submit" variant="secondary" size="sm">Save</Button>
    </form>
  )
}
