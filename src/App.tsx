import { useEffect, useState } from 'react'
import { RouterProvider } from 'react-router-dom'
import { router } from './router'
import { api, ApiError, setEnrolmentOnlyHandler, setStepUpHandler, setUnauthorizedHandler } from '@/lib/api'
import { StepUpModal } from '@/components/auth/StepUpModal'
import { useStepUpStore } from '@/stores/step-up.store'
import { useAppStore, type AuthUser } from '@/stores/app.store'
import { useWalletStore } from '@/stores/wallet.store'
import { useToastStore } from '@/stores/toast.store'
import { AccessExpiredBanner } from '@/components/layout/AccessExpiredBanner'
import { AuthPage } from '@/components/auth/AuthPage'
import { EnrolmentPage } from '@/components/auth/EnrolmentPage'
import { applyTheme } from '@/lib/theme'

export default function App() {
  return (
    <>
      <AccessExpiredBanner />
      <AppContent />
      <StepUpModal />
    </>
  )
}

function AppContent() {
  const [error, setError] = useState<string | null>(null)
  // Status 0 = the request never reached the server (see api.ts).
  const [networkError, setNetworkError] = useState(false)
  const [authChecked, setAuthChecked] = useState(false)
  const dbReady = useAppStore((s) => s.dbReady)
  const setDbReady = useAppStore((s) => s.setDbReady)
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const setResolvedTheme = useAppStore((s) => s.setResolvedTheme)
  const user = useAppStore((s) => s.user)
  const setUser = useAppStore((s) => s.setUser)
  const enrolmentOnly = useAppStore((s) => s.enrolmentOnly)
  const setEnrolmentOnly = useAppStore((s) => s.setEnrolmentOnly)

  // If the session expires mid-use, any data request 401s — return to login.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setDbReady(false)
      setUser(null)
    })
    return () => setUnauthorizedHandler(null)
  }, [setDbReady, setUser])

  // FEAT-082: the server says this sign-in may only add a passkey.
  useEffect(() => {
    setEnrolmentOnlyHandler(() => setEnrolmentOnly(true))
    return () => setEnrolmentOnlyHandler(null)
  }, [setEnrolmentOnly])

  // FEAT-081: a guarded action asks the person to re-confirm, then retries.
  useEffect(() => {
    setStepUpHandler((method) => useStepUpStore.getState().ask(method))
    return () => setStepUpHandler(null)
  }, [])

  // Boot: is there a session? Determines whether we show the app or AuthPage.
  useEffect(() => {
    api
      .get<{ user: AuthUser; enrolmentOnly?: boolean }>('/auth/me')
      .then(({ user, enrolmentOnly }) => {
        setEnrolmentOnly(enrolmentOnly === true)
        setUser(user)
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) {
          setUser(null) // not logged in — AuthPage will render
        } else {
          const message = err instanceof Error ? err.message : 'Unknown error'
          console.error('Server connection failed:', err)
          setNetworkError(err instanceof ApiError && err.status === 0)
          setError(message)
        }
      })
      .finally(() => setAuthChecked(true))
  }, [setUser, setEnrolmentOnly])

  // Once authenticated, load the user's saved theme and unblock the app.
  useEffect(() => {
    if (!user || enrolmentOnly) {
      setDbReady(false)
      return
    }
    api
      .get<{ key: string; value: string }[]>('/settings')
      .then((settings) => {
        const saved = settings.find((s) => s.key === 'theme')?.value
        if (saved === 'light' || saved === 'dark' || saved === 'system') {
          setTheme(saved)
        }
        // U-16: capture which first-run WelcomeCards were already dismissed so
        // they never flash for a returning user.
        const dismissed: Record<string, boolean> = {}
        for (const s of settings) {
          if (s.key.startsWith('onboarding_dismissed_') && s.value === '1') {
            dismissed[s.key] = true
          }
        }
        useAppStore.getState().setOnboardingDismissed(dismissed)
        // GET /settings masks the key itself to 'set'/'' — this is only ever
        // a presence flag, gating the bulk-edit "Ask AI" button.
        useAppStore
          .getState()
          .setHasAnthropicKey(settings.some((s) => s.key === 'anthropic_api_key' && s.value === 'set'))
        setDbReady(true)
        // Post any recurring rules that have come due since the last visit.
        // Fire-and-forget: a failure here must never block the app. When it
        // posts anything, tell the user and invalidate wallet data so any
        // mounted page re-fetches the new transactions/balances.
        api
          .post<{ posted: number }>('/recurring-transactions/process')
          .then(({ posted }) => {
            if (posted > 0) {
              useWalletStore.getState().invalidate()
              useToastStore.getState().addToast({
                message: `Posted ${posted} due recurring transaction${posted === 1 ? '' : 's'}`,
                duration: 5000,
              })
            }
          })
          .catch((err: unknown) => {
            console.error('Failed to process recurring transactions:', err)
          })
        // FEAT-028 (docs/backlog/EP-07-tasks-depth/FEAT-028-task-recurrence.md):
        // materialize the next occurrence of any completed recurring task.
        // Fire-and-forget, same shape as the recurring-transactions call
        // above. Unlike Wallet, Tasks has no store `invalidate()` — every
        // Tasks page fetches fresh on mount, so the toast alone is enough.
        api
          .post<{ created: number }>('/tasks/recurring/process')
          .then(({ created }) => {
            if (created > 0) {
              useToastStore.getState().addToast({
                message: `Created ${created} new recurring task${created === 1 ? '' : 's'}`,
                duration: 5000,
              })
            }
          })
          .catch((err: unknown) => {
            console.error('Failed to process recurring tasks:', err)
          })
        // Surface pending sharing invitations once per login so they aren't
        // missed now that invites live under Settings → Sharing.
        api
          .get<Record<string, unknown>[]>('/invites')
          .then((invites) => {
            if (invites.length > 0) {
              useToastStore.getState().addToast({
                message: `You have ${invites.length} pending sharing invitation${invites.length === 1 ? '' : 's'} — see Settings → Sharing`,
                duration: 8000,
              })
            }
          })
          .catch((err: unknown) => {
            console.error('Failed to check pending invites:', err)
          })
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : 'Unknown error'
        console.error('Failed to load settings:', err)
        setNetworkError(err instanceof ApiError && err.status === 0)
        setError(message)
      })
  }, [user, enrolmentOnly, setDbReady, setTheme])

  // Apply the theme to the document, mirror it to localStorage for the
  // pre-paint script, and publish the resolved value for chart colours.
  useEffect(() => {
    setResolvedTheme(applyTheme(theme))
    if (theme !== 'system') return

    // Only 'system' needs to follow the OS afterwards.
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = () => setResolvedTheme(applyTheme('system'))
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [theme, setResolvedTheme])

  if (error) {
    return (
      <div className="flex h-screen items-center justify-center bg-surface-sunken">
        <div className="max-w-md rounded-xl bg-surface p-8 shadow-lg">
          {/* BUG-036: a network failure is not a database error. */}
          <h1 className="text-lg font-bold text-red-600">{networkError ? "Can't reach Daybook" : "Couldn't load Daybook"}</h1>
          <p className="mt-2 text-sm text-fg-muted">{error}</p>
          <button
            className="mt-4 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-fg-on-accent hover:bg-brand-600"
            onClick={() => window.location.reload()}
          >
            Retry
          </button>
        </div>
      </div>
    )
  }

  if (!authChecked || (user && !enrolmentOnly && !dbReady)) {
    return (
      <div className="flex h-screen items-center justify-center bg-surface-sunken">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
          <p className="text-sm text-fg-subtle">Loading Daybook...</p>
        </div>
      </div>
    )
  }

  if (!user) {
    return <AuthPage />
  }

  if (enrolmentOnly) return <EnrolmentPage />

  return <RouterProvider router={router} />
}
