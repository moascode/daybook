import { useEffect, useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { setAccessExpiredHandler } from '@/lib/api'

/**
 * FEAT-073: the Cloudflare Access session expired, so every /api call is being
 * bounced to the Access login. Say so and offer the one fix — a full reload,
 * which navigates into the login. Fixed to the top so it shows on the auth
 * screen and the boot spinner too, not only inside AppShell. Stays up until
 * reload: a dismissable banner would let the next failed save look silent.
 */
export function AccessExpiredBanner() {
  const [expired, setExpired] = useState(false)

  useEffect(() => {
    setAccessExpiredHandler(() => setExpired(true))
    return () => setAccessExpiredHandler(null)
  }, [])

  if (!expired) return null

  return (
    <div
      role="alert"
      data-testid="access-expired-banner"
      className="fixed inset-x-0 top-0 z-[100] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-900 shadow"
    >
      <ShieldAlert className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
      <span>Your sign-in with Cloudflare Access has expired. Nothing new will save until you sign in again.</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-md bg-amber-900 px-3 py-1 text-xs font-semibold text-amber-50"
      >
        Reload and sign in
      </button>
    </div>
  )
}
