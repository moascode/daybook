> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P2 · **Size:** S

# FEAT-075 — Session cookie: `__Host-` prefix and `SameSite=Strict`

**What.** Rename the session cookie to `__Host-daybook_sid` (`Secure`,
`Path=/`, no `Domain`, `HttpOnly`) and set `SameSite=Strict`. The prefix stops a
sibling Worker under `moascode.workers.dev` planting a cookie on Daybook
([design §3.3](design.md#33-sessions)).

**Why now.** It is the first CSRF layer in [design §3.6](design.md#36-request-integrity-and-browser-hardening) and needs no schema, so it
ships ahead of the larger sessions rework (FEAT-076).

**Acceptance (e2e).**
- Login sets `__Host-daybook_sid` with exactly those attributes; the old cookie name is no longer set or accepted.
- Every module still loads and writes after login, including a launch from a push-notification link.

**Depends on.** None.
**Schema.** None.
**Packages.** None.

**Out of scope.** Session storage, lifetimes, revoke (FEAT-076, FEAT-078).

**Still needed?** **Yes** — logs both users out once on deploy; say so in the release notes.
