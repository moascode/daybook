import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  HelpCircle,
  LogOut,
  Settings,
  Tag,
  Upload,
  Users,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { unsubscribePushForLogout } from '@/lib/push'
import { useAppStore } from '@/stores/app.store'
import { useHouseholdStore } from '@/stores/household.store'
import { useToastStore } from '@/stores/toast.store'
import { settingsSections, SETTINGS_GROUP_ORDER } from '@/modules/settings/sections'
import { InvitationsBadge } from '@/modules/settings/InvitationsBadge'

type Pane = 'root' | 'settings'

/**
 * Two-pane account menu (design spec §5) — root pane (profile card, groups,
 * flat actions) and a settings pane that slides in with a back arrow.
 *
 * Owns its own trigger (the avatar button) rather than taking an open/onClose
 * prop, so the outside-click listener can watch one `.pop-anchor` ref that
 * contains both the trigger and the panel: clicking the trigger while open is
 * then "inside" that ref and only the trigger's own onClick toggles it, instead
 * of the click both closing (outside-click) and reopening (toggle) on the same
 * mousedown/click pair.
 */
export function AccountMenu() {
  const [open, setOpen] = useState(false)
  const [pane, setPane] = useState<Pane>('root')
  const containerRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const addToast = useToastStore((s) => s.addToast)
  const user = useAppStore((s) => s.user)
  const setUser = useAppStore((s) => s.setUser)
  const setDbReady = useAppStore((s) => s.setDbReady)
  const groups = useHouseholdStore((s) => s.groups)

  const close = useCallback(() => {
    setOpen(false)
    setPane('root')
  }, [])

  useEffect(() => {
    if (!open) return
    function handlePointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) close()
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, close])

  const goTo = useCallback(
    (path: string, state?: Record<string, unknown>) => {
      navigate(path, state ? { state } : undefined)
      close()
    },
    [navigate, close],
  )

  const handleLogout = useCallback(async () => {
    // Same call Settings → Profile & security's logout button makes — one
    // logout path, not two.
    await unsubscribePushForLogout()
    await api.post('/auth/logout')
    setDbReady(false)
    setUser(null)
  }, [setDbReady, setUser])

  const handleReportProblem = useCallback(() => {
    // No report-a-problem flow exists yet (out of scope for R2) — a toast beats
    // a click that silently does nothing (CLAUDE.md §2 rule 13).
    addToast({ message: "Reporting a problem isn't wired up yet — please reach out directly for now." })
    close()
  }, [addToast, close])

  const initial = (user?.username ?? '?').charAt(0).toUpperCase()

  return (
    <div className="pop-anchor" ref={containerRef}>
      <button
        type="button"
        className="avatar-btn"
        onClick={() => setOpen((v) => !v)}
        aria-label="Account menu"
        aria-expanded={open}
        aria-haspopup="true"
        data-testid="account-menu-button"
      >
        <span className="avatar">{initial}</span>
        <span className="caret">
          <ChevronDown />
        </span>
      </button>

      {/* Mounted only while open — not just CSS-hidden. This panel mirrors
          live state (the user's groups) as plain text with no scoping
          wrapper, and getByText() doesn't filter by visibility, so an
          always-in-the-DOM-but-CSS-hidden version collided with
          33-household.spec.ts's own getByText('Family Group') the moment
          this menu started mirroring the group Alice had just created.
          Same fix shape as the old Sidebar.tsx's mobile drawer
          ({open && <div>...}). */}
      {open && (
      <div className="menu-panel open">
        {/* ── Root pane ─────────────────────────────────────────── */}
        <div className={cn('pane', pane === 'root' && 'show')}>
          <div className="menu-card">
            {/* Profile page doesn't exist yet — Settings is the closest real
                destination, so this never dead-ends. */}
            <button type="button" className="menu-you" onClick={() => goTo('/settings')}>
              <span className="avatar">{initial}</span>
              <div>
                <div className="menu-you-name">{user?.username ?? 'You'}</div>
                <div className="menu-you-sub">View your profile</div>
              </div>
            </button>

            {groups.length > 0 && (
              <>
                <div className="menu-hr" />
                {groups.map((g) => (
                  <div key={g.id} className="menu-wide">
                    <span className="bubble">
                      <Users className="icon" />
                    </span>
                    <div>
                      <div>{g.name}</div>
                      <div className="sub">{g.role === 'owner' ? 'Owner' : 'Member'}</div>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>

          <div className="menu-hr" />

          <button
            type="button"
            className="menu-wide"
            onClick={() => setPane('settings')}
            data-testid="account-menu-settings"
          >
            <span className="bubble">
              <Settings className="icon" />
            </span>
            Settings &amp; privacy
            <ChevronRight className="chev" size={16} />
          </button>
          <button type="button" className="menu-wide" onClick={() => goTo('/help')}>
            <span className="bubble">
              <HelpCircle className="icon" />
            </span>
            Help &amp; support
          </button>
          <button type="button" className="menu-wide" onClick={() => setPane('settings')}>
            <span className="bubble">
              <Eye className="icon" />
            </span>
            Display &amp; accessibility
            <ChevronRight className="chev" size={16} />
          </button>
          <button type="button" className="menu-wide" onClick={handleReportProblem}>
            <span className="bubble">
              <Flag className="icon" />
            </span>
            Report a problem
          </button>
          <button type="button" className="menu-wide" onClick={handleLogout}>
            <span className="bubble">
              <LogOut className="icon" />
            </span>
            Log out
          </button>

          {/* release.yml bakes VITE_APP_VERSION into the build from the
              triggering tag — see ModuleSidebar.tsx's identical footer. */}
          <div className="menu-foot">Daybook · {import.meta.env.VITE_APP_VERSION ?? 'dev'}</div>
        </div>

        {/* ── Settings pane ─────────────────────────────────────── */}
        <div className={cn('pane', pane === 'settings' && 'show')}>
          <div className="menu-head">
            <button type="button" className="icon-btn" onClick={() => setPane('root')} aria-label="Back">
              <ChevronLeft className="icon" size={18} />
            </button>
            <span className="title">Settings &amp; privacy</span>
          </div>

          {SETTINGS_GROUP_ORDER.map((group) => (
            <div key={group}>
              <div className="menu-label">{group}</div>
              {settingsSections
                .filter((s) => s.group === group)
                .map((section) => {
                  const Icon = section.icon
                  return section.disabled ? (
                    // Trips has no settings page yet — a description, not a
                    // link to a page, same allowance as its own disabled nav
                    // items (ModuleSidebar, AppBar's disabled module tab).
                    <div key={section.id} className="menu-wide opacity-60" aria-disabled="true">
                      <span className="bubble">
                        <Icon className="icon" />
                      </span>
                      <div>
                        <div>{section.label}</div>
                        <div className="sub">{section.blurb}</div>
                      </div>
                    </div>
                  ) : (
                    <button
                      key={section.id}
                      type="button"
                      className="menu-wide"
                      onClick={() => goTo(section.path)}
                      data-testid={`account-menu-settings-${section.id}`}
                    >
                      <span className="bubble">
                        <Icon className="icon" />
                      </span>
                      {section.blurb ? (
                        <div>
                          <div>{section.label}</div>
                          <div className="sub">{section.blurb}</div>
                        </div>
                      ) : (
                        section.label
                      )}
                      {section.id === 'sharing' && <InvitationsBadge />}
                    </button>
                  )
                })}
            </div>
          ))}

          <div className="menu-hr" />
          {/* D-14 + design spec §4: "Import CSV leaves the sidebar... becomes
              a button on the Transactions page and *Import & export data* in
              the profile menu" — the Transactions-page button is a separate,
              out-of-scope-for-R2 page change, but without this group
              /wallet/import and /wallet/canonicalize-merchants would have NO
              UI entry point at all once the sidebar link is gone. Kept last,
              after the registry-driven groups above. */}
          <div className="menu-label">Import &amp; export data</div>
          {/* Opens the unified Import modal from Transactions (R2's own note
              above: /wallet/import is now review-only, reached from within
              that modal — see ImportModal.tsx) rather than navigating there
              directly, which would show "No import in progress" today. */}
          <button type="button" className="menu-wide" onClick={() => goTo('/wallet', { openImport: true })} data-testid="account-menu-import-csv">
            <span className="bubble">
              <Upload className="icon" />
            </span>
            Import CSV
          </button>
          <button type="button" className="menu-wide" onClick={() => goTo('/wallet/canonicalize-merchants')}>
            <span className="bubble">
              <Tag className="icon" />
            </span>
            Merchant names
          </button>
        </div>
      </div>
      )}
    </div>
  )
}
