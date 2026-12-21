import { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
import { LifeBuoy } from 'lucide-react'
import { api } from '@/lib/api'
import { currentPushEndpoint } from '@/lib/push'
import { errorMessage } from '@/lib/utils'
import { useToastStore } from '@/stores/toast.store'
import { Button } from '@/components/ui/Button'
import { ConfirmDeleteModal } from '@/components/ui/ConfirmDeleteModal'

interface Status {
  total: number
  remaining: number
  generated_at: number | null
}

/**
 * Settings → Security: the ten single-use recovery codes (FEAT-082). They are
 * shown once, here, straight after generating: the server keeps only hashes, so
 * they can never be viewed again, only replaced.
 */
export function RecoveryCodesCard() {
  const addToast = useToastStore((s) => s.addToast)
  const [status, setStatus] = useState<Status | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [genError, setGenError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  // Landed here from the enrolment screen after using a code.
  const justRecovered = window.location.hash === '#recovery'

  const load = useCallback(async () => {
    try {
      setStatus(await api.get<Status>('/auth/recovery-codes'))
      setLoadError(null)
    } catch (err: unknown) {
      setLoadError(errorMessage(err, 'Could not load your recovery codes — please try again.'))
    }
  }, [])

  useEffect(() => {
    api
      .get<Status>('/auth/recovery-codes')
      .then(setStatus)
      .catch((err: unknown) => setLoadError(errorMessage(err, 'Could not load your recovery codes — please try again.')))
  }, [])

  async function generate() {
    setConfirming(false)
    setBusy(true)
    setGenError(null)
    try {
      const res = await api.post<{ codes: string[] }>('/auth/recovery-codes', { pushEndpoint: await currentPushEndpoint() })
      setCodes(res.codes)
      setSaved(false)
      await load()
    } catch (err: unknown) {
      setGenError(errorMessage(err, 'Could not generate recovery codes — nothing was changed. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText((codes ?? []).join('\n'))
      addToast({ message: 'Codes copied.' })
    } catch {
      addToast({ message: 'Could not copy. Use Download instead, or write the codes down.' })
    }
  }

  function download() {
    const text = `Daybook recovery codes (${format(new Date(), 'dd MMM yyyy')})\nEach works once.\n\n${(codes ?? []).join('\n')}\n`
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'daybook-recovery-codes.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  const hasCodes = (status?.total ?? 0) > 0
  const low = hasCodes && (status?.remaining ?? 0) <= 3

  return (
    <section className="rounded-xl border border-line bg-surface p-5" data-testid="recovery-codes-card">
      <div className="mb-4 flex items-center gap-2">
        <LifeBuoy className="h-4 w-4 text-fg-faint" />
        <h3 className="text-sm font-semibold text-fg">Recovery codes</h3>
      </div>

      {loadError && (
        <p role="alert" className="text-sm text-red-600">
          {loadError}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            Retry
          </button>
        </p>
      )}

      {codes ? (
        <div data-testid="recovery-codes-shown">
          <p role="status" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Save these now. They will not be shown again. Each works once and replaces any earlier set.
          </p>
          <ul className="grid grid-cols-1 gap-2 rounded-lg bg-surface-sunken p-3 font-mono text-sm text-fg sm:grid-cols-2">
            {codes.map((c) => (
              <li key={c} data-testid="recovery-code">
                {c}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void copy()}>
              Copy
            </Button>
            <Button variant="secondary" size="sm" onClick={download}>
              Download
            </Button>
          </div>
          <label className="mt-4 flex items-start gap-2 text-sm text-fg">
            <input
              type="checkbox"
              data-testid="recovery-saved"
              className="mt-0.5 h-4 w-4"
              checked={saved}
              onChange={(e) => setSaved(e.target.checked)}
            />
            I have saved these codes somewhere safe
          </label>
          <Button className="mt-3" data-testid="recovery-done" disabled={!saved} onClick={() => setCodes(null)}>
            Done
          </Button>
        </div>
      ) : (
        <>
          {justRecovered && (
            <p role="status" data-testid="recovery-prompt" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              You signed in with a recovery code, so it is spent. Generate a fresh set now.
            </p>
          )}
          {status && !hasCodes && (
            <p className="text-sm text-fg-muted">
              No recovery codes yet. If you lose every passkey, a recovery code is the way back into your account. Generate a set
              and keep it somewhere away from your phone and computer.
            </p>
          )}
          {status && hasCodes && (
            <p data-testid="recovery-status" className="text-sm text-fg-muted">
              {status.remaining} of {status.total} codes left
              {status.generated_at ? ` · generated ${format(new Date(status.generated_at), 'dd MMM yyyy')}` : ''}.
            </p>
          )}
          {low && (
            <p role="status" className="mt-2 text-sm text-amber-700">
              {status?.remaining === 0 ? 'You have no codes left.' : 'You are running low.'} Generate a new set.
            </p>
          )}
          {genError && (
            <p role="alert" data-testid="recovery-error" className="mt-2 text-sm text-red-600">
              {genError}
            </p>
          )}
          <Button
            className="mt-4"
            variant={hasCodes ? 'secondary' : 'primary'}
            data-testid="recovery-generate"
            disabled={busy || !status}
            onClick={() => (hasCodes ? setConfirming(true) : void generate())}
          >
            {busy ? 'Generating…' : hasCodes ? 'Generate new codes' : 'Generate recovery codes'}
          </Button>
        </>
      )}

      <ConfirmDeleteModal
        open={confirming}
        onOpenChange={setConfirming}
        title="Replace your recovery codes?"
        description="The codes you have now will stop working. Only do this if you can save the new set."
        confirmLabel="Replace codes"
        confirmTestId="recovery-confirm"
        onConfirm={() => void generate()}
      />
    </section>
  )
}
