import { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
import { MonitorSmartphone } from 'lucide-react'
import { api } from '@/lib/api'
import { unsubscribePushForLogout } from '@/lib/push'
import { errorMessage } from '@/lib/utils'
import { useAppStore } from '@/stores/app.store'
import { useToastStore } from '@/stores/toast.store'
import { Button } from '@/components/ui/Button'
import { ConfirmDeleteModal } from '@/components/ui/ConfirmDeleteModal'

interface SessionRow {
  handle: string
  device: string | null
  country: string | null
  last_seen_at: number | null
  current: boolean
}

type Pending = { kind: 'one'; row: SessionRow } | { kind: 'all' } | null

/** Every live sign-in for this user, with revoke and sign-out-everywhere. */
export function SessionsCard() {
  const setUser = useAppStore((s) => s.setUser)
  const setDbReady = useAppStore((s) => s.setDbReady)
  const addToast = useToastStore((s) => s.addToast)
  const [rows, setRows] = useState<SessionRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending>(null)

  const load = useCallback(async () => {
    try {
      setRows(await api.get<SessionRow[]>('/auth/sessions'))
      setLoadError(null)
    } catch (err: unknown) {
      setLoadError(errorMessage(err, 'Could not load your sessions — please try again.'))
    }
  }, [])

  useEffect(() => {
    api
      .get<SessionRow[]>('/auth/sessions')
      .then(setRows)
      .catch((err: unknown) => setLoadError(errorMessage(err, 'Could not load your sessions — please try again.')))
  }, [])

  function signedOutHere() {
    setDbReady(false)
    setUser(null)
  }

  async function confirm() {
    const action = pending
    setPending(null)
    if (!action) return
    try {
      if (action.kind === 'all') {
        await api.post('/auth/sessions/revoke-all')
        await unsubscribePushForLogout()
        signedOutHere()
        return
      }
      const res = await api.delete<{ current: boolean }>(`/auth/sessions/${action.row.handle}`)
      if (res.current) {
        await unsubscribePushForLogout()
        signedOutHere()
        return
      }
      addToast({ message: 'Session signed out.' })
      await load()
    } catch (err: unknown) {
      addToast({ message: errorMessage(err, 'Could not sign that session out — please try again.') })
    }
  }

  const description =
    pending?.kind === 'all'
      ? 'This signs you out on every device, including this one.'
      : pending?.row.current
        ? 'This is the device you are using. You will be signed out here.'
        : 'That device will be signed out and must log in again.'

  return (
    <section className="rounded-xl border border-line bg-surface p-5" data-testid="sessions-card">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MonitorSmartphone className="h-4 w-4 text-fg-faint" />
          <h3 className="text-sm font-semibold text-fg">Where you are signed in</h3>
        </div>
        <Button variant="danger" size="sm" onClick={() => setPending({ kind: 'all' })} disabled={!rows?.length}>
          Sign out everywhere
        </Button>
      </div>

      {loadError && (
        <p role="alert" className="text-sm text-red-600">
          {loadError}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            Retry
          </button>
        </p>
      )}
      {!rows && !loadError && <p className="text-sm text-fg-muted">Loading…</p>}

      <ul className="divide-y divide-line">
        {rows?.map((r) => (
          <li key={r.handle} data-testid="session-row" className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-fg">
                {r.device ?? 'Unknown device'}
                {r.current && (
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                    This device
                  </span>
                )}
              </p>
              <p className="text-xs text-fg-muted">
                {r.country ?? 'Unknown location'}
                {r.last_seen_at ? ` · last seen ${format(new Date(r.last_seen_at), 'dd MMM yyyy, HH:mm')}` : ''}
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setPending({ kind: 'one', row: r })}>
              Revoke
            </Button>
          </li>
        ))}
      </ul>

      <ConfirmDeleteModal
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending?.kind === 'all' ? 'Sign out everywhere?' : 'Revoke this session?'}
        description={description}
        confirmLabel={pending?.kind === 'all' ? 'Sign out everywhere' : 'Revoke'}
        confirmTestId="sessions-confirm"
        onConfirm={() => void confirm()}
      />
    </section>
  )
}
