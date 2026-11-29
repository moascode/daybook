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
| [FEAT-080](FEAT-080-passkeys.md) | Passkey registration and login, alongside passwords | P3 | FEAT-076–079 | L | **Yes** — schema; package approved |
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
**Package:** only FEAT-080 (`@simplewebauthn/*`, approved by the owner 2026-11-29).

## Suggested build order

1. **P0, in any order, all independent:** BUG-015, BUG-016, BUG-017, BUG-001,
   FEAT-071, then BUG-014 (last of the six — the CSP needs a violation sweep).
2. **FEAT-072** — the authorization spec, before the P2–P4 routes arrive.
3. **FEAT-084, FEAT-085** — small, unphased, any time.
4. **FEAT-073**, then the owner runs the two §3.1 checks and sets up Access,
   then **FEAT-074**. If a §3.1 check fails, FEAT-074 is dropped and the rest
   proceeds as the outer wall.
5. **P2:** FEAT-075 → FEAT-076 → FEAT-077 → FEAT-078 → FEAT-079.
6. **P3:** FEAT-080 → FEAT-081.
7. **P4:** FEAT-082 → FEAT-083.
8. **P5:** both users enrol two passkeys and store codes → FEAT-086.

## Owner decisions

All five [design §8](design.md#8-open-decisions-owner) decisions were answered
on 2026-11-29. Each is recorded in the item it unblocks.

| # | Decision | Answer | Item |
|---|---|---|---|
| 1 | Session lifetimes | 7 days idle, 30 days absolute | FEAT-076 |
| 2 | Recovery code revokes other sessions? | Yes, all of them | FEAT-082 |
| 3 | Hardware keys as the second passkey? | Optional, suggested in the page copy | FEAT-080 |
| 4 | Smoke-test path once Access is on | Access service token; no `/api/health` bypass | FEAT-074 |
| 5 | `@simplewebauthn/server` and `/browser` | Approved | FEAT-080 |

## Still blocked on the owner

Setup that only the owner can do. Agents have no Cloudflare access and do not
create or paste secrets. Step-by-step instructions, and when each step is due, are
in the *Owner steps* section of FEAT-074, FEAT-079, FEAT-083 and FEAT-085;
the agent building each item stops and asks the owner at that point.

| Gate | Blocks |
|---|---|
| The two §3.1 checks: Access is available on `workers.dev`, and its login completes inside the standalone iOS PWA | FEAT-074 |
| Enable the Access application, create the service token, add it as a CI secret | FEAT-074 |
| `break-glass` GitHub environment with the owner as required reviewer, plus a D1-only Cloudflare token | FEAT-083 |
| `DATA_KEY` Worker secret | FEAT-085 |
| The two push secrets (`docs/guides/push-setup.md`) | FEAT-079, operationally |
| Sign-off on each schema migration when its item is ready (CLAUDE.md rule 3), and on FEAT-086's nulling migration | FEAT-076, 077, 080, 082, 083, 084, 086 |
| Both users enrol two passkeys and store their recovery codes | FEAT-086 |

## Design questions

Found while cutting the items, and answered by the owner on 2026-11-29. The
design itself was not changed; each answer is recorded in the named item.

1. **No `Origin` header from iOS Shortcuts** (FEAT-071): `/api/capture/*` is
   exempt, and a missing `Origin` is rejected everywhere else.
2. **Content-Type on bodyless writes** (FEAT-071): the JSON check applies only
   to requests that carry a body.
3. **CSP has no `img-src` / `style-src`** (BUG-014): start strict, widen only
   on evidence, and record why.
4. **`SESSION_SECRET`** (FEAT-076 → FEAT-080): it keys the stateless passkey
   challenges. Sessions are stored as plain SHA-256.
5. **Step-up before a user has a passkey** (FEAT-081): password step-up until
   P5. `POST /auth/change-password` is guarded too.
6. **"Deleting an account"** (FEAT-081): a wallet account, `DELETE /accounts/:id`.
7. **Unphased controls** (FEAT-072, FEAT-084, FEAT-085): stay unphased and ship
   early. FEAT-072 goes right after P0.
8. **Rate limits** (BUG-001): one limit per item, not one global limiter.
9. **Nulling `password_hash`** (FEAT-086): signed off when the item is ready,
   not in advance.
10. **Testing the Access gate** (FEAT-074): a test JWKS under `DAYBOOK_TEST`.
