import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { useAppStore, type AuthUser } from '@/stores/app.store'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { passkeyErrorMessage, passkeysSupported, signInWithPasskey } from '@/lib/passkeys'

type Mode = 'login' | 'signup'

const MIN_PASSWORD_LENGTH = 6

/**
 * First screen when no session exists. Handles login + signup against the
 * Phase 4 backend; on success it stores the user, which lets App render the app.
 */
export function AuthPage() {
  const setUser = useAppStore((s) => s.setUser)
  const setEnrolmentOnly = useAppStore((s) => s.setEnrolmentOnly)

  const [mode, setMode] = useState<Mode>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [recoveryCode, setRecoveryCode] = useState('')

  async function handleRecovery(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!recoveryCode.trim()) {
      setError('Enter one of your recovery codes.')
      return
    }
    setSubmitting(true)
    try {
      const res = await api.post<{ user: AuthUser; enrolmentOnly: boolean }>('/auth/recovery-codes/redeem', { code: recoveryCode })
      setEnrolmentOnly(res.enrolmentOnly)
      setUser(res.user)
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? err.message
          : err instanceof ApiError && err.status === 401
            ? err.message
            : 'Something went wrong. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!username.trim() || !password) {
      setError('Enter a username and password.')
      return
    }
    // U-20: guard against a too-short or mistyped password at signup.
    if (mode === 'signup') {
      if (password.length < MIN_PASSWORD_LENGTH) {
        setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
        return
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.')
        return
      }
    }
    setSubmitting(true)
    try {
      const path = mode === 'signup' ? '/auth/signup' : '/auth/login'
      const { user } = await api.post<{ user: AuthUser }>(path, {
        username: username.trim(),
        password,
      })
      setEnrolmentOnly(false)
      setUser(user)
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('That username is already taken.')
      } else if (err instanceof ApiError && err.status === 401) {
        setError('Invalid username or password.')
      } else if (err instanceof ApiError && err.status === 429) {
        setError('Too many attempts. Wait a minute and try again.')
      } else {
        setError('Something went wrong. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function handlePasskey() {
    setError(null)
    setSubmitting(true)
    try {
      const user = await signInWithPasskey()
      setEnrolmentOnly(false)
      setUser(user)
    } catch (err) {
      setError(passkeyErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex h-screen items-center justify-center bg-surface-sunken px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8 shadow-sm">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-bold text-fg">Daybook</h1>
          <p className="mt-1 text-sm text-fg-subtle">
            {mode === 'login' ? 'Sign in to your account' : 'Create your account'}
          </p>
        </div>

        {recovering ? (
          <form onSubmit={handleRecovery} className="flex flex-col gap-4" data-testid="recovery-form">
            <Input
              label="Recovery code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
              className="font-mono"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
            />
            <p className="text-xs text-fg-subtle">
              Each code works once. It signs you in only to add a new passkey, and signs you out everywhere else.
            </p>
            {error && (
              <p role="alert" className="text-sm text-red-500">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" disabled={submitting}>
              {submitting ? 'Please wait…' : 'Continue'}
            </Button>
            <button
              type="button"
              className="text-sm font-medium text-brand-600 hover:text-brand-700"
              onClick={() => {
                setRecovering(false)
                setError(null)
              }}
            >
              Back to sign in
            </button>
          </form>
        ) : (
          <>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <Input
              label="Username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <div className="relative">
              <Input
                label="Password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-[30px] text-fg-faint hover:text-fg-muted"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            {mode === 'signup' && (
              <Input
                label="Confirm password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            )}

            {error && <p className="text-sm text-red-500">{error}</p>}

            <Button type="submit" size="lg" disabled={submitting}>
              {submitting
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </Button>
          </form>

          {/* Named "Use a passkey", not "Sign in with…": specs match the submit button by /Sign in/ substring. */}
          {mode === 'login' && passkeysSupported() && (
            <Button type="button" variant="secondary" size="lg" className="mt-3 w-full" disabled={submitting} onClick={() => void handlePasskey()}>
              Use a passkey
            </Button>
          )}

          {mode === 'login' && (
            <button
              type="button"
              data-testid="use-recovery-code"
              className="mt-4 w-full text-center text-sm font-medium text-brand-600 hover:text-brand-700"
              onClick={() => {
                setRecovering(true)
                setError(null)
              }}
            >
              Use a recovery code
            </button>
          )}

          <p className="mt-5 text-center text-sm text-fg-subtle">
            {mode === 'login' ? "Don't have an account?" : 'Already have an account?'}{' '}
            <button
              type="button"
              className="font-medium text-brand-600 hover:text-brand-700"
              onClick={() => {
                setMode((m) => (m === 'login' ? 'signup' : 'login'))
                setError(null)
              }}
            >
              {mode === 'login' ? 'Sign up' : 'Sign in'}
            </button>
          </p>
          </>
        )}
      </div>
    </div>
  )
}
