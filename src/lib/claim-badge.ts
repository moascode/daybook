import { api } from '@/lib/api'
import { useAppStore } from '@/stores/app.store'
import { useHouseholdStore } from '@/stores/household.store'

/**
 * Recomputes the Shared nav badge: everything waiting on the current user.
 *
 * One definition, deliberately. This used to be computed in two places that
 * disagreed — the sidebar counted unresolved claims *plus* payments awaiting the
 * user's confirmation, while the review queue counted claims alone and wrote the
 * result to the same store field. Whichever ran last won, so the badge changed
 * meaning depending on which page you were on.
 *
 * Callers are the sidebar's poll and any action that resolves a claim; the poll
 * is only every 60s, so an action that clears the last claim has to say so
 * itself or the badge sits there stale.
 */
export async function refreshClaimBadge(): Promise<void> {
  try {
    type Row = { owner_id?: string; debtor_id?: string; proposed_amount?: number | null }
    const [claims, counterOffers, settlements] = await Promise.all([
      // Derived state, not the raw column: a claim already paid (awaiting
      // confirmation) or settled is not something to review (BUG-038).
      api.get<Row[]>('/transactions/splits/mine?state=pending'),
      // A counter-offer on a claim I made waits on me (BUG-038).
      api.get<Row[]>('/transactions/splits/mine?role=creditor&state=rejected'),
      api.get<{ status?: string; to_user?: string }[]>('/settlements'),
    ])
    const me = useAppStore.getState().user?.id
    // My own share of my own transaction is not a claim against me (BUG-018).
    const toReview = claims.filter((c) => c.owner_id !== c.debtor_id).length
    const toAnswer = counterOffers.filter((c) => c.proposed_amount != null).length
    const toConfirm = settlements.filter(
      (x) => x.status === 'awaiting_confirmation' && x.to_user === me,
    ).length
    useHouseholdStore.getState().setPendingClaimCount(toReview + toAnswer + toConfirm)
  } catch {
    // A failed refresh leaves the previous count standing; the poll retries.
  }
}
