import { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
import { KeyRound } from 'lucide-react'
import { api } from '@/lib/api'
import { passkeyErrorMessage, passkeysSupported, registerPasskey, type PasskeyRow } from '@/lib/passkeys'
import { errorMessage } from '@/lib/utils'
import { useToastStore } from '@/stores/toast.store'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { ConfirmDeleteModal } from '@/components/ui/ConfirmDeleteModal'

/** Settings → Security: the passkeys that can sign you in, with add and remove. */
export function PasskeysCard() {
  const addToast = useToastStore((s) => s.addToast)
  const [rows, setRows] = useState<PasskeyRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [pending, setPending] = useState<PasskeyRow | null>(null)

  const load = useCallback(async () => {
    try {
      setRows(await api.get<PasskeyRow[]>('/auth/passkeys'))
      setLoadError(null)
    } catch (err: unknown) {
      setLoadError(errorMessage(err, 'Could not load your passkeys — please try again.'))
    }
  }, [])

  useEffect(() => {
    api
      .get<PasskeyRow[]>('/auth/passkeys')
      .then(setRows)
      .catch((err: unknown) => setLoadError(errorMessage(err, 'Could not load your passkeys — please try again.')))
  }, [])

  async function add() {
    setAdding(true)
    setAddError(null)
    try {
      await registerPasskey(name.trim())
      setName('')
      addToast({ message: 'Passkey added.' })
      await load()
    } catch (err: unknown) {
      setAddError(passkeyErrorMessage(err))
    } finally {
      setAdding(false)
    }
  }

  async function remove() {
    const target = pending
    setPending(null)
    if (!target) return
    try {
      await api.delete(`/auth/passkeys/${encodeURIComponent(target.id)}`)
      addToast({ message: 'Passkey removed.' })
      await load()
    } catch (err: unknown) {
      addToast({ message: errorMessage(err, 'Could not remove that passkey — please try again.') })
    }
  }

  const supported = passkeysSupported()

  return (
    <section className="rounded-xl border border-line bg-surface p-5" data-testid="passkeys-card">
      <div className="mb-4 flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-fg-faint" />
        <h3 className="text-sm font-semibold text-fg">Passkeys</h3>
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
      {rows?.length === 0 && (
        <p className="text-sm text-fg-muted">
          No passkeys yet. A passkey signs you in with your fingerprint, face or screen lock, with no password to type or phish.
        </p>
      )}

      {rows?.length === 1 && (
        <p
          role="status"
          data-testid="passkey-warning"
          className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
        >
          You have only one passkey. Add a second so losing this device does not lock you out. A hardware security key is a
          good choice, but any passkey works.
        </p>
      )}

      <ul className="divide-y divide-line">
        {rows?.map((r) => (
          <li key={r.id} data-testid="passkey-row" className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-fg">
                <span className="truncate">{r.name}</span>
                <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-xs font-medium text-fg-muted">
                  {r.synced ? 'Synced' : 'This device only'}
                </span>
              </p>
              <p className="text-xs text-fg-muted">
                Added {format(new Date(r.created_at), 'dd MMM yyyy')}
                {r.last_used_at ? ` · last used ${format(new Date(r.last_used_at), 'dd MMM yyyy, HH:mm')}` : ' · never used'}
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setPending(r)}>
              Remove
            </Button>
          </li>
        ))}
      </ul>

      {supported ? (
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void add()
          }}
        >
          <Input
            label="Passkey name (optional)"
            data-testid="passkey-name"
            placeholder="e.g. iPhone, YubiKey"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {addError && (
            <p role="alert" data-testid="passkey-add-error" className="text-sm text-red-600">
              {addError}
            </p>
          )}
          <Button type="submit" data-testid="passkey-add" disabled={adding}>
            {adding ? 'Waiting for your device…' : 'Add a passkey'}
          </Button>
        </form>
      ) : (
        <p className="mt-4 text-sm text-fg-muted">This browser does not support passkeys.</p>
      )}

      <ConfirmDeleteModal
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title="Remove this passkey?"
        description={`"${pending?.name ?? ''}" will no longer sign you in. You can still use your password.`}
        confirmLabel="Remove"
        confirmTestId="passkey-confirm-remove"
        onConfirm={() => void remove()}
      />
    </section>
  )
}
