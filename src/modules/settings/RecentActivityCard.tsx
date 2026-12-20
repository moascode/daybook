import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { History } from 'lucide-react'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/utils'

interface AuthEvent {
  id: number
  type: string
  device: string | null
  country: string | null
  created_at: number
}

const LABELS: Record<string, string> = {
  login: 'Signed in',
  capture_token_minted: 'Capture token created',
  passkey_added: 'Passkey added',
  passkey_removed: 'Passkey removed',
  step_up: 'Identity re-confirmed',
  step_up_failed: 'Re-confirmation failed',
  recovery_codes_generated: 'Recovery codes generated',
  recovery_code_used: 'Recovery code used',
  recovery_cap_hit: 'Recovery attempts paused (daily limit reached)',
  session_revoked: 'Session revoked',
  signed_out_everywhere: 'Signed out everywhere',
}

/** The caller's most recent security events (GET /api/auth/events). */
export function RecentActivityCard() {
  const [events, setEvents] = useState<AuthEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .get<AuthEvent[]>('/auth/events')
      .then((e) => setEvents(e.slice(0, 10)))
      .catch((err: unknown) => setError(errorMessage(err, 'Could not load recent activity — please try again.')))
  }, [])

  return (
    <section className="rounded-xl border border-line bg-surface p-5" data-testid="recent-activity">
      <div className="mb-4 flex items-center gap-2">
        <History className="h-4 w-4 text-fg-faint" />
        <h3 className="text-sm font-semibold text-fg">Recent activity</h3>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {events?.length === 0 && <p className="text-sm text-fg-muted">Nothing yet.</p>}
      <ul className="divide-y divide-line">
        {events?.map((e) => (
          <li key={e.id} className="py-2 text-sm">
            <span className="font-medium text-fg">{LABELS[e.type] ?? e.type}</span>
            <span className="block text-xs text-fg-muted">
              {[e.device, e.country, format(new Date(e.created_at), 'dd MMM yyyy, HH:mm')].filter(Boolean).join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
