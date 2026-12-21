import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { passkeyErrorMessage, passkeysSupported, registerPasskey } from '@/lib/passkeys'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'

/**
 * FEAT-082: the whole app while the session came from a recovery code. The server
 * allows this session to add one passkey and nothing else; on success it swaps it
 * for a full session, so a reload lands in the app (on the Security page, where
 * fresh recovery codes are offered).
 */
export function EnrolmentPage() {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expired, setExpired] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)

  async function add() {
    setBusy(true)
    setError(null)
    try {
      await registerPasskey(name.trim())
      window.location.assign('/settings/security#recovery')
    } catch (err: unknown) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setExpired(true)
        setError('This recovery sign-in has expired (it lasts 10 minutes). Sign out and use another recovery code.')
      } else {
        setError(passkeyErrorMessage(err))
      }
      setBusy(false)
    }
  }

  async function signOut() {
    setSignOutError(null)
    try {
      await api.post('/auth/logout')
      window.location.assign('/')
    } catch {
      setSignOutError('Sign-out failed. This recovery sign-in will expire on its own within 10 minutes. Try again, or close this tab.')
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-sunken px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8" data-testid="enrolment-page">
        <div className="mb-5 text-center">
          <KeyRound className="mx-auto mb-2 h-6 w-6 text-brand-600" />
          <h1 className="text-xl font-bold text-fg">Add a passkey to finish</h1>
          <p className="mt-2 text-sm text-fg-subtle">
            You signed in with a recovery code, which can only be used to add a new passkey. Add one on this device and you
            will be signed in. This step expires in 10 minutes.
          </p>
        </div>

        {passkeysSupported() ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              void add()
            }}
          >
            <Input
              label="Passkey name (optional)"
              placeholder="e.g. New iPhone"
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {error && (
              <p role="alert" data-testid="enrolment-error" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" data-testid="enrolment-add" disabled={busy || expired}>
              {busy ? 'Waiting for your device…' : 'Add a passkey'}
            </Button>
          </form>
        ) : (
          <p role="alert" className="text-sm text-red-600">
            This browser cannot create passkeys. Sign out and open Daybook in a browser that can.
          </p>
        )}

        <button type="button" className="mt-5 w-full text-center text-sm font-medium text-brand-600 hover:text-brand-700" onClick={() => void signOut()}>
          Sign out
        </button>
        {signOutError && (
          <p role="alert" data-testid="enrolment-signout-error" className="mt-2 text-sm text-red-600">
            {signOutError}
          </p>
        )}
      </div>
    </div>
  )
}
