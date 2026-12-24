import { Bookmark } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { MARKER_ID } from '@/hooks/useReviewBookmark'

/** The line drawn directly under the last row the user reviewed. */
export function ReviewBookmarkMarker() {
  return (
    <div
      id={MARKER_ID}
      data-testid="review-bookmark"
      className="flex items-center gap-2 py-1 text-xs font-medium text-brand-600"
    >
      <span className="h-px flex-1 bg-brand-400" />
      <Bookmark className="h-3 w-3" />
      You left off here
      <span className="h-px flex-1 bg-brand-400" />
    </div>
  )
}

export function JumpToBookmarkButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="secondary" size="sm" onClick={onClick} data-testid="jump-to-bookmark">
      <Bookmark className="h-3.5 w-3.5" /> Where I left off
    </Button>
  )
}
