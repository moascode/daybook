> **Status:** Open · **Filed:** 2026-09-16 · **Last verified:** 2026-11-29

# EP-05 — Production hardening

**What.** Operational risk on a live, publicly reachable deployment, and the
cleanup left behind by the migration to it.

**Is this epic still worth doing?** **Yes** — the owner adopted the security
design on 2026-11-29, and most of the epic is now its items. The two original
items still differ sharply and should be judged separately:

- **BUG-001 is the oldest open risk on the project**, now P0's login
  rate-limit item. Mitigated in part by signup being
  disabled and `requireAuth` guarding the whole `/api` surface, so what remains
  exposed is mainly login itself.
- **BUG-004 is cleanup on a retired machine.** It is a reasonable candidate for
  `Dropped`.

## Design

[design.md](design.md) is the authentication and access security design
(owner decision, 2026-11-29): stay on Cloudflare, put Cloudflare Access in
front of the app, use passkeys only, and roll out in phases P0–P5. Its P0 phase
absorbs BUG-001, which is kept as P0's login rate-limit item rather than
duplicated. The items below are cut from it, one PR each; the design stays the
source of truth for *how*.

## Items

Phase is the design's rollout phase ([§6](design.md#6-rollout)); "—" means the
design describes the control but gives it no phase.

| ID | Title | Phase | Depends on | Size | Still needed? |
|---|---|---|---|---|---|
| [BUG-001](BUG-001-no-rate-limiting.md) | No rate limiting on the public URL (login rate limit) | P0 | — | S | **Yes** — highest-severity item in the backlog |
| [BUG-014](BUG-014-spa-no-security-headers.md) | SPA document ships with no security headers and no CSP | P0 | — | M | **Yes** |
| [BUG-015](BUG-015-self-settle-routes.md) | Debtor can mark their own split settled or unsettled | P0 | — | S | **Yes** — money integrity |
| [BUG-016](BUG-016-push-upsert-reassign.md) | Push-subscription upsert can reassign another user's endpoint | P0 | — | S | **Yes** |
| [BUG-017](BUG-017-actions-pinned-by-tag.md) | GitHub Actions pinned by tag in jobs holding Cloudflare credentials | P0 | — | S | **Yes** |
| [FEAT-071](FEAT-071-origin-content-type-check.md) | Reject cross-origin and non-JSON writes | P0 | — | S | **Yes** |
| [FEAT-072](FEAT-072-deny-by-default-authz-spec.md) | CI spec: every route denies another user's records | — | — | M | **Yes** |
| [FEAT-073](FEAT-073-access-expiry-client.md) | Client recovers when the Access session expires | P1 | — | S | **Yes** — prerequisite for the gate |
| [FEAT-074](FEAT-074-cloudflare-access-gate.md) | Cloudflare Access in front of the app, JWT validated | P1 | FEAT-073 | M | **Yes, if both §3.1 checks pass** |
| [FEAT-075](FEAT-075-session-cookie-hardening.md) | Session cookie: `__Host-` prefix and `SameSite=Strict` | P2 | — | S | **Yes** |
| [FEAT-076](FEAT-076-sessions-v2-storage.md) | Sessions v2: hashed ids, real columns, idle and absolute expiry | P2 | FEAT-075 | L | **Yes** — schema |
| [FEAT-077](FEAT-077-auth-events-audit.md) | `auth_events` audit log with 12-month purge | P2 | FEAT-076 | M | **Yes** — schema |
| [FEAT-078](FEAT-078-security-page-sessions.md) | Settings → Security: session list, revoke, sign out everywhere | P2 | FEAT-076, FEAT-077 | M | **Yes** |
| [FEAT-079](FEAT-079-high-risk-push-alerts.md) | Push alerts for high-risk auth events | P2 | FEAT-077, BUG-016 | S | **Yes**, once push secrets are set |
| [FEAT-080](FEAT-080-passkeys.md) | Passkey registration and login, alongside passwords | P3 | FEAT-076–079 | L | **Yes** — schema + unapproved package |
| [FEAT-081](FEAT-081-step-up-reauth.md) | Step-up re-authentication for sensitive operations | P3 | FEAT-080 | M | **Yes** |
| [FEAT-082](FEAT-082-recovery-codes.md) | Recovery codes and enrolment-only sessions | P4 | FEAT-079, FEAT-080, FEAT-081 | M | **Yes** — schema |
| [FEAT-083](FEAT-083-break-glass-enrolment.md) | Break-glass enrolment workflow | P4 | FEAT-082 | M | **Yes** — schema |
| [FEAT-084](FEAT-084-capture-token-expiry.md) | Optional expiry on capture tokens | — | — | S | Yes — schema |
| [FEAT-085](FEAT-085-anthropic-key-encryption.md) | Encrypt the Anthropic key at rest | — | — | S | Yes |
| [FEAT-086](FEAT-086-remove-passwords.md) | Remove password login | P5 | FEAT-080, FEAT-082, FEAT-083 | M | **Yes**, last |
| [BUG-004](BUG-004-e2e-account-residue.md) | `e2e_*` account residue on the retired Mac | — | — | — | Consider dropping — the live D1 database is clean |

**Schema items** (each needs owner sign-off on its migration, CLAUDE.md rule 3):
FEAT-076, FEAT-077, FEAT-080, FEAT-082, FEAT-083, FEAT-084. FEAT-086 is a
destructive data migration, not a schema change, and needs sign-off too.
**Package:** only FEAT-080 (`@simplewebauthn/*`, unapproved, CLAUDE.md rule 2).

## Suggested build order

1. **P0, in any order, all independent:** BUG-015, BUG-016, BUG-017, BUG-001,
   FEAT-071, then BUG-014 (last of the six — the CSP needs a violation sweep).
2. **FEAT-072** — the authorization spec, before the P2–P4 routes arrive.
3. **FEAT-084, FEAT-085** — small, unphased, any time.
4. **FEAT-073**, then the owner runs the two §3.1 checks and settles decision 4,
   then **FEAT-074**. If a §3.1 check fails, FEAT-074 is dropped and the rest
   proceeds as the outer wall.
5. **P2:** FEAT-075 → FEAT-076 → FEAT-077 → FEAT-078 → FEAT-079.
6. **P3:** FEAT-080 → FEAT-081.
7. **P4:** FEAT-082 → FEAT-083.
8. **P5:** both users enrol two passkeys and store codes → FEAT-086.

## Blocked on owner

From [design §8](design.md#8-open-decisions-owner):

| # | Decision | Blocks |
|---|---|---|
| 1 | Session lifetimes: 7 days idle / 30 days absolute? | FEAT-076, and so all of P2–P5 |
| 2 | Does redeeming a recovery code revoke every other session? | FEAT-082 |
| 3 | Hardware security keys as each user's second passkey? | Nothing — FEAT-080's page copy only |
| 4 | `/api/health` bypass, or an Access service token for the smoke test? | FEAT-074 |
| 5 | Approve `@simplewebauthn/server` and `/browser`? | FEAT-080, and so FEAT-081–083, FEAT-086 |

Plus the non-decision gates: the two §3.1 checks (FEAT-074), the
`break-glass` environment and D1-only token (FEAT-083), the `DATA_KEY` secret
(FEAT-085), and the push secrets (FEAT-079, operationally).

## Design questions

Found while cutting the items. The design was not changed; each is a question
for the owner, and the named item must not start until it is answered.

1. **Origin check vs clients that send no `Origin`** (FEAT-071). §3.6 says
   *every* non-GET request. iOS Shortcuts on `/api/capture/*` send none. Exempt
   the capture surface, or treat a missing `Origin` as allowed?
2. **Content-Type on bodyless writes** (FEAT-071). `src/lib/api.ts` sends
   `Content-Type` only with a body, so `DELETE` and bodyless `POST`s carry none.
   Does the JSON requirement apply only to requests with a body?
3. **CSP has no `img-src` / `style-src`** (BUG-014). `default-src 'self'` then
   blocks `blob:`/`data:` images and `style` attributes set via `setAttribute`.
   Widen on evidence, or is the omission deliberate?
4. **What does `SESSION_SECRET` key?** (FEAT-076). With opaque ids stored as
   SHA-256, sessions need no secret. Is it the HMAC key for the §3.2 stateless
   challenges, and so belongs with FEAT-080?
5. **Step-up for a password-only user during P3** (FEAT-081). Passwords and
   passkeys coexist in P3, but step-up requires a passkey assertion. Does a user
   with no passkey get blocked from the guarded operations, or step up with a
   password until P5? Also: should `POST /auth/change-password` be guarded?
6. **"Deleting an account"** (FEAT-081). Wallet account (`DELETE /accounts/:id`
   exists) or user account (no route exists)?
7. **Unphased controls.** §3.2's capture-token expiry, §3.4's Anthropic-key
   encryption and §3.7's authorization spec appear in no §6 phase. Filed as
   FEAT-084, FEAT-085, FEAT-072 with no phase.
8. **Rate limits: P0 vs §3.6.** P0 says "login rate limit"; §3.6 says every
   unauthenticated endpoint. Read as: BUG-001 covers login/signup now, and each
   later endpoint's item brings its own limit.
9. **P5 is "Schema: none"** in §6, but nulling `password_hash` is a destructive
   data migration. Flagged for sign-off in FEAT-086.
10. **Testing the Access gate** (FEAT-074). CI cannot run real Access. The item
    assumes a test JWKS under `DAYBOOK_TEST`; the design does not say.
