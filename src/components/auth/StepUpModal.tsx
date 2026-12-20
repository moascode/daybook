import { useState, type FormEvent } from 'react'
import { startAuthentication, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser'
import { api, type StepUpMethod } from '@/lib/api'
import { passkeyErrorMessage } from '@/lib/passkeys'
import { useStepUpStore } from '@/stores/step-up.store'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'

// FEAT-081 — the prompt behind a `step_up_required` response. Passkey users
// must use the passkey; a user with none confirms with their password.
export function StepUpModal() {
  const method = useStepUpStore((s) => s.method)
  const settle = useStepUpStore((s) => s.settle)
  return (
    <Modal
      open={method !== null}
      onOpenChange={(open) => { if (!open) settle(false) }}
      title="Confirm it's you"
      description="This is a sensitive change. Confirm to continue; it stays confirmed for five minutes."
      className="max-w-sm"
    >
      {method && <StepUpBody method={method} settle={settle} />}
    </Modal>
  )
}

// Mounted only while the prompt is open, so its state starts clean every time.
function StepUpBody({ method, settle }: { method: StepUpMethod; settle: (ok: boolean) => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function confirm(send: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await send()
      settle(true)
    } catch (err) {
      setError(passkeyErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const withPasskey = () =>
    confirm(async () => {
      const optionsJSON = await api.post<PublicKeyCredentialRequestOptionsJSON>('/auth/step-up/options')
      const response = await startAuthentication({ optionsJSON })
      await api.post('/auth/step-up/verify', { response })
    })

  const withPassword = (e: FormEvent) => {
    e.preventDefault()
    return confirm(() => api.post('/auth/step-up/verify', { password }))
  }

  return (
    <>
      {method === 'passkey' ? (
        <div className="flex flex-col gap-3">
          {error && <p role="alert" className="text-sm text-red-500" data-testid="step-up-error">{error}</p>}
          <Button onClick={withPasskey} loading={busy} data-testid="step-up-passkey">Use your passkey</Button>
          <Button variant="ghost" onClick={() => settle(false)}>Cancel</Button>
        </div>
      ) : (
        <form onSubmit={withPassword} className="flex flex-col gap-3">
          <Input
            label="Your password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            data-testid="step-up-password"
          />
          {error && <p role="alert" className="text-sm text-red-500" data-testid="step-up-error">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => settle(false)}>Cancel</Button>
            <Button type="submit" loading={busy} disabled={!password} data-testid="step-up-submit">Confirm</Button>
          </div>
        </form>
      )}
    </>
  )
}
