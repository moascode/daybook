import { useEffect, useRef, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/utils'
import { useToastStore } from '@/stores/toast.store'

export interface ReviewBookmark {
  id: string
  /** Date and title are copies, so a filtered-out or deleted row can still be listed. */
  date: string
  title: string
  comment: string
}

type SettingKey = 'review_bookmark_transactions' | 'review_bookmark_shared'

export type ReviewBookmarks = ReturnType<typeof useReviewBookmarks>

export const BOOKMARK_COMMENT_MAX = 120

export const markerId = (id: string) => `review-bookmark-${id}`

export function scrollToReviewBookmark(id: string) {
  const marker = document.getElementById(markerId(id))
  marker?.scrollIntoView({ block: 'center' })
  marker?.focus({ preventScroll: true })
}

export function bookmarkSource({ title, date }: ReviewBookmark) {
  return [title, date && format(parseISO(date), 'dd MMM yyyy')].filter(Boolean).join(' · ')
}

export function bookmarkMissingMessage(bookmark: ReviewBookmark) {
  return `The bookmarked item (${bookmarkSource(bookmark)}) no longer exists. You can remove it from the Bookmarks list.`
}

function parseBookmarks(value: string | undefined): ReviewBookmark[] {
  if (!value) return []
  if (value.startsWith('[')) return JSON.parse(value) as ReviewBookmark[]
  // The first version stored a single `date|id`.
  const [date, id] = value.split('|')
  return id ? [{ id, date, title: '', comment: '' }] : []
}

async function fetchBookmarks(settingKey: SettingKey) {
  const settings = await api.get<{ key: string; value: string }[]>('/settings')
  return parseBookmarks(settings.find((s) => s.key === settingKey)?.value)
}

/**
 * Commented bookmarks on a review list, stored as JSON in the viewer's own
 * settings, so they are private and follow them across devices.
 */
export function useReviewBookmarks(settingKey: SettingKey) {
  const { addToast } = useToastStore()
  const [bookmarks, setBookmarks] = useState<ReviewBookmark[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())

  useEffect(() => {
    fetchBookmarks(settingKey)
      .then(setBookmarks)
      .catch((err: unknown) => {
        addToast({ message: errorMessage(err, "Couldn't load your bookmarks — reload to try again.") })
      })
  }, [settingKey, addToast])

  /** Changes the saved list rather than the one on screen, one write at a time:
   *  a failed load or another device must not cost the bookmarks not shown here. */
  function update(change: (saved: ReviewBookmark[]) => ReviewBookmark[]): Promise<boolean> {
    const run = async () => {
      try {
        const next = change(await fetchBookmarks(settingKey))
        await api.put(`/settings/${settingKey}`, { value: JSON.stringify(next) })
        setBookmarks(next)
        return true
      } catch (err: unknown) {
        addToast({ message: errorMessage(err, "Couldn't save your bookmarks — please try again.") })
        return false
      }
    }
    const result = queueRef.current.then(run)
    queueRef.current = result
    return result
  }

  const put = (bookmark: ReviewBookmark) =>
    update((saved) => [...saved.filter((b) => b.id !== bookmark.id), bookmark])

  /** Bookmarks the row, or reopens its comment if it already has one. */
  async function openBookmark(row: Omit<ReviewBookmark, 'comment'>) {
    if (bookmarks.some((b) => b.id === row.id) || (await put({ ...row, comment: '' }))) setEditingId(row.id)
  }

  async function saveComment(bookmark: ReviewBookmark, comment: string) {
    if (await put({ ...bookmark, comment: comment.trim() })) setEditingId(null)
  }

  async function removeBookmark(bookmark: ReviewBookmark) {
    if (await update((saved) => saved.filter((b) => b.id !== bookmark.id))) {
      addToast({
        message: 'Bookmark removed',
        duration: 5000,
        action: { label: 'Undo', onClick: () => void put(bookmark) },
      })
    }
  }

  return { bookmarks, editingId, openBookmark, saveComment, cancelEdit: () => setEditingId(null), removeBookmark }
}
