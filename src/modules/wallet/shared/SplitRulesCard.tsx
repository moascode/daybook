import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { useRules } from '@/hooks/useRules'
import { useToastStore } from '@/stores/toast.store'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/utils'
import { mapMember } from '@/lib/household.mappers'
import { settingsPathForModule } from '@/modules/settings/sections'

/** One row of GET /rules/split-suggestions (worker/lib/split-suggestions.ts). */
interface SplitSuggestion {
  id: string
  label: string
  matchMerchant: string | null
  matchCategoryId: string | null
  splitUserId: string
  splitPercent: number
  matchCount: number
  totalCount: number
  /** An existing rule for these expenses that should gain the split. */
  ruleId: string | null
  /** A category rule the new one has to go ahead of. */
  beforeRuleId: string | null
}

/**
 * Wallet → Shared "Split rules": the caller's enabled rules that carry a split
 * (worker/routes/rules.ts), plus one-click suggestions from how they split
 * past expenses. Editing stays in Settings → Wallet → Rules.
 */
export function SplitRulesCard() {
  const { rules, loadRules, createRule, updateRule } = useRules()
  const { addToast } = useToastStore()
  const [names, setNames] = useState<Record<string, string>>({})
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [membersError, setMembersError] = useState(false)
  const [suggestions, setSuggestions] = useState<SplitSuggestion[]>([])
  const [suggestError, setSuggestError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const loadSuggestions = useCallback(
    () =>
      api.get<SplitSuggestion[]>('/rules/split-suggestions')
        .then((rows) => { setSuggestions(rows); setSuggestError(null) })
        .catch((err: unknown) => setSuggestError(errorMessage(err, "Couldn't check your past splits for suggestions."))),
    [],
  )

  useEffect(() => {
    loadRules()
      .then(() => setLoaded(true))
      .catch((err: unknown) => setLoadError(errorMessage(err, "Couldn't load your split rules.")))
    // A members failure only costs the partner's name — rows fall back to "partner" and say why.
    api.get<Record<string, unknown>[]>('/groups/members')
      .then((rows) => setNames(Object.fromEntries(rows.map(mapMember).map((m) => [m.userId, m.username]))))
      .catch(() => setMembersError(true))
    void loadSuggestions()
  }, [loadRules, loadSuggestions])

  async function addSuggestion(s: SplitSuggestion) {
    setBusyId(s.id)
    const split = { splitUserId: s.splitUserId, splitPercent: s.splitPercent }
    try {
      if (s.ruleId) await updateRule(s.ruleId, split)
      else {
        await createRule({
          name: s.label.slice(0, 80),
          matchMerchant: s.matchMerchant,
          matchCategoryId: s.matchCategoryId,
          beforeRuleId: s.beforeRuleId,
          ...split,
        })
      }
      // Drop it here first, so a failed reload below cannot offer it twice.
      setSuggestions((prev) => prev.filter((p) => p.id !== s.id))
      addToast({ message: s.ruleId ? 'Split added to your existing rule.' : 'Split rule added.' })
      // The new rule can cover, or change the placing of, what is left.
      await loadSuggestions()
    } catch (err) {
      addToast({ message: errorMessage(err, "Couldn't add that split rule."), duration: 4000 })
    } finally {
      setBusyId(null)
    }
  }

  async function setDismissed(s: SplitSuggestion, dismissed: boolean) {
    setBusyId(s.id)
    try {
      await api.put(`/settings/${encodeURIComponent(`split_suggestion_dismissed:${s.id}`)}`, { value: dismissed ? '1' : '' })
      if (dismissed) {
        setSuggestions((prev) => prev.filter((p) => p.id !== s.id))
        addToast({
          message: `${s.label} won't be suggested again.`,
          duration: 5000,
          action: { label: 'Undo', onClick: () => void setDismissed(s, false) },
        })
      }
      await loadSuggestions()
    } catch (err) {
      addToast({
        message: errorMessage(err, dismissed ? "Couldn't dismiss that suggestion." : "Couldn't bring that suggestion back."),
        duration: 4000,
      })
    } finally {
      setBusyId(null)
    }
  }

  const splitRules = rules
    .filter((r) => r.enabled && r.splitUserId && r.splitPercent != null)
    .sort((a, b) => a.position - b.position)

  return (
    <section className="card card-pad c6" data-testid="split-rules">
      <div className="card-head">
        <div>
          <div className="card-title">Split rules</div>
          <div className="card-sub">Offered on matching expenses — nothing is split until you choose it</div>
        </div>
        <Link to={settingsPathForModule('wallet')} className="section-action" style={{ marginLeft: 'auto' }} data-testid="split-rules-manage">
          Manage
        </Link>
      </div>
      {loadError ? (
        <p className="text-sm text-red-600" role="alert">{loadError}</p>
      ) : !loaded ? (
        <p className="text-sm text-fg-subtle" role="status">Loading split rules…</p>
      ) : splitRules.length === 0 ? (
        <div style={{ fontSize: 'var(--t-sm)', color: 'rgb(var(--fg-subtle))' }} data-testid="split-rules-empty">
          No split rules yet — every split is set per transaction. Add one in Settings → Wallet → Rules.
        </div>
      ) : (
        splitRules.map((r) => (
          <div className="kv" key={r.id} data-testid="split-rule-row">
            <span className="k">{r.name}</span>
            <span className="v">{names[r.splitUserId ?? ''] ?? 'partner'} pays {r.splitPercent}%</span>
          </div>
        ))
      )}
      {suggestions.length > 0 && (
        <div className="mt-4" data-testid="split-suggestions">
          <div className="text-xs font-semibold text-fg-muted">Suggested from your past splits</div>
          {suggestions.map((s) => (
            <div className="kv" key={s.id} data-testid="split-suggestion-row">
              <span className="k min-w-0">
                {s.matchCategoryId ? `All ${s.label}` : s.label}
                <span className="block text-xs text-fg-subtle">
                  {names[s.splitUserId] ?? 'partner'} paid {s.splitPercent}% on {s.matchCount} of {s.totalCount} expenses
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <Button
                  variant="secondary"
                  size="sm"
                  className="whitespace-nowrap"
                  loading={busyId === s.id}
                  disabled={busyId !== null}
                  aria-label={`Add split rule for ${s.label}`}
                  onClick={() => void addSuggestion(s)}
                  data-testid="split-suggestion-add"
                >
                  Add rule
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busyId !== null}
                  aria-label={`Dismiss suggestion for ${s.label}`}
                  onClick={() => void setDismissed(s, true)}
                  data-testid="split-suggestion-dismiss"
                >
                  <X className="h-4 w-4" />
                </Button>
              </span>
            </div>
          ))}
        </div>
      )}
      {suggestError && <p className="text-xs text-red-600" role="alert">{suggestError}</p>}
      {membersError && (splitRules.length > 0 || suggestions.length > 0) && (
        <p className="text-xs text-red-600">Couldn't load who you split with — names are hidden. Reload to retry.</p>
      )}
    </section>
  )
}
