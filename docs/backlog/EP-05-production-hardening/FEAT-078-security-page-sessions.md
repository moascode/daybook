> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P2 · **Size:** M

# FEAT-078 — Settings → Security: session list, revoke, sign out everywhere

**What.** A Security page listing every session (device label, country,
last seen, current-session marker) with per-row revoke and **Sign out
everywhere** ([design §3.3](design.md#33-sessions)). FEAT-080 adds passkeys to the same page.

**Why now.** Threat T3: the user's only remedy for a lost device.

Step-up before Sign out everywhere arrives with FEAT-081.

**Acceptance (e2e).**
- Two logged-in contexts for one user: the page lists both; revoking the other one makes its next request return 401 and show the login.
- Sign out everywhere ends every session including the current one.
- Each revoke writes an `auth_events` row.
- A failed revoke shows an error (CLAUDE.md rule 10).

**Depends on.** FEAT-076, FEAT-077.
**Schema.** None (uses FEAT-076's columns).
**Packages.** None.

**Out of scope.** Passkey management (FEAT-080).

**Still needed?** **Yes.**
