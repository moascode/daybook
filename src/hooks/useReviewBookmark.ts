import { useCallback, useEffect, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/utils'
import { useToastStore } from '@/stores/toast.store'

export interface ReviewBookmark {
  id: string
  /** The row's date, kept so a since-deleted row can still say where it was. */
  date: string
}

export const MARKER_ID = 'review-bookmark'

export function scrollToReviewBookmark() {
  document.getElementById(MARKER_ID)?.scrollIntoView({ block: 'center' })
}

export function bookmarkMissingMessage({ date }: ReviewBookmark) {
  return `The item you left off at${date ? ` (${format(parseISO(date), 'dd MMM yyyy')})` : ''} no longer exists. Mark a new one.`
}

/**
 * "Where I left off" on a review list: one row per page, stored as `date|id` in
 * the viewer's own settings, so it is private and follows them across devices.
 */
export function useReviewBookmark(settingKey: 'review_bookmark_transactions' | 'review_bookmark_shared') {
  const { addToast } = useToastStore()
  const [bookmark, setBookmark] = useState<ReviewBookmark | null>(null)

  useEffect(() => {
    api
      .get<{ key: string; value: string }[]>('/settings')
      .then((settings) => {
        const [date, id] = settings.find((s) => s.key === settingKey)?.value.split('|') ?? []
        if (id) setBookmark({ id, date })
      })
      .catch((err: unknown) => {
        addToast({ message: errorMessage(err, "Couldn't load where you left off — reload to try again.") })
      })
  }, [settingKey, addToast])

  const saveBookmark = useCallback(
    async ({ id, date }: ReviewBookmark) => {
      try {
        await api.put(`/settings/${settingKey}`, { value: `${date}|${id}` })
        setBookmark({ id, date })
        addToast({ message: 'Saved where you left off', duration: 4000 })
      } catch (err: unknown) {
        addToast({ message: errorMessage(err, "Couldn't save where you left off — please try again.") })
      }
    },
    [settingKey, addToast],
  )

  return { bookmark, saveBookmark }
}
