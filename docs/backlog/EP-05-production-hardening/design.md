> **Status:** Plan · **Last verified:** 2026-11-29

# EP-05 design — authentication and access security (v2)

**What this is.** The high-level security design for Daybook on Cloudflare
Workers + D1. It decides *what* the system guarantees and *where* each guarantee
lives. Item-level detail (exact columns, routes, specs) belongs in the FEAT/BUG
items cut from it, each through the normal schema sign-off.

**Decided (owner, 2026-11-29):**

- **Internet exposure is the main threat.** Daybook stays on Cloudflare. It is
  not split, and the wallet is not moved to a home server. The answer to
  exposure is to stop the public internet reaching the app at all, not to
  relocate it.
- **No passwords, eventually.** Passkeys become the only interactive login.
- **No custom domain.** Everything below works on `daybook.moascode.workers.dev`.

---

## 1. Constraints

| Constraint | Consequence |
|---|---|
| Workers **free tier**, about 10 ms CPU per request | No password-grade KDFs on the hot path. This is why PBKDF2 sits at 50k iterations today (`worker/crypto.ts`). |
| **D1**: no interactive transactions, positional binds only | Credential checks must be single statements or guarded batches. |
| **No domain** | No Cloudflare Email Routing, and no third-party mail sender that will deliver to arbitrary addresses. **Email OTP built into the app is ruled out.** |
| **iOS home-screen PWA** is the primary client | It keeps a cookie jar separate from Safari. WebAuthn works in standalone mode (iOS 16+). Any redirect-based login must be tested in standalone mode, not in Safari. |
| **Two users**, no security team | Detection means *alerting the users themselves*. There is no admin to rely on. |
| **Public repository** | No design property may depend on secrecy of code or config. |

## 2. Threat model

**Assets:** transactions, balances, account last-4s, shared debts, tasks, the
Anthropic key (spend), capture tokens, push subscriptions.

| # | Adversary | Goal | Primary control |
|---|---|---|---|
| T1 | Internet bots and scanners | Credential stuffing, probing routes, burning the CPU budget | **Edge gate (§3.1)**: they never reach the Worker |
| T2 | Targeted phisher | Steal a login | Passkeys are origin-bound, so a lookalike site gets nothing |
| T3 | Someone holding an unlocked device | Use a live session | Step-up (§3.5), idle timeout, session list and revoke |
| T4 | XSS or a malicious npm dependency | Act as the user inside the app | Strict CSP (§3.6), step-up for sensitive operations. **Passkeys do not help here.** |
| T5 | Database read (export, backup, log) | Replay credentials | The server stores only hashes and public keys (§3.3, §3.4) |
| T6 | The other household member | Read or alter the other's private data | Resource-level authorization plus a deny-by-default test (§3.7) |
| T7 | GitHub or Cloudflare account takeover | Deploy hostile code | Outside the app. Hardware-key or passkey 2FA on both accounts, branch protection, actions pinned by SHA. **Accepted residual.** |

**Out of scope:** a compromised Cloudflare platform; malware with full control
of a user's device.

## 3. Architecture: defence in depth

```
 Internet ──► [1] Cloudflare Access (edge gate) ──► [2] Worker auth (passkey session)
                 │ bypass: /api/capture/*                │
                 │         /api/health                   ├─► [3] request integrity (Origin, CT, SameSite)
                 ▼                                       ├─► [4] step-up for sensitive ops
          [machine surface]                              ├─► [5] resource authorization
          bearer capture token                           └─► [6] audit + user alerts
```

Every layer assumes the one before it has failed.

### 3.1 Edge gate: Cloudflare Access

- An Access application covers the whole `daybook.moascode.workers.dev`. The
  policy allows exactly the two users' emails, using Cloudflare's one-time PIN
  (Cloudflare sends the email; no domain is needed) or a Google identity.
- **Effect:** unauthenticated traffic is rejected by Cloudflare before any
  Daybook code runs. That removes T1 almost entirely: login brute force,
  route probing and CPU-budget exhaustion.
- The Worker **validates the `Cf-Access-Jwt-Assertion` header** (signature
  against the team's JWKS, `aud`, `exp`, email allow-list) on every
  gate-protected request. Access is never trusted by its mere presence, so a
  misconfigured or disabled Access application fails closed.
- **Bypass paths**, each with its own credential:
  - `/api/capture/*`: the bearer capture token. iOS Shortcuts cannot do the
    Access login.
  - `/api/health`: returns no data. The `release.yml` smoke test calls it.
    Alternatively, give CI an Access **service token** and drop this bypass.
- **Access session expiry** must be handled by the client. An API `fetch`
  after expiry gets a redirect or CORS failure, not JSON. `src/lib/api.ts`
  detects it and offers a full reload into the Access login (CLAUDE.md rule 10).
- **To verify before building:**
  1. Access can be enabled on the `workers.dev` hostname from this account
     (Worker → Settings → Domains & Routes).
  2. The Access login completes **inside the standalone iOS PWA**. If it lands
     in Safari's jar instead, the gate is unusable on the primary client, and
     §3.2 to §3.8 become the outer wall instead.

### 3.2 Application authentication: passkeys only

| Credential | Grants | Stored as |
|---|---|---|
| **Passkey** (the only everyday login) | Full session | COSE public key, sign count, backup-eligible/state flags, transports, user-given name, `last_used_at` |
| **Recovery code** (10 per user, single use) | A 10-minute **enrolment-only** session that can register one passkey and nothing else | SHA-256. About 100 bits of entropy each, so no KDF is needed. Same reasoning as capture tokens. |
| **Enrolment token** (break-glass, §4) | The same enrolment-only session, 15 minutes, single use | SHA-256 |
| **Capture token** (unchanged) | `capture:write` on `/api/capture/*` only | SHA-256 (already). Add an optional expiry. |

WebAuthn parameters:

- Discoverable credentials, so login needs no username and nothing can be enumerated.
- `userVerification: required`.
- Attestation `none`.
- RP ID `daybook.moascode.workers.dev`.
- The server verifies the exact origin, `rpIdHash`, the UP and UV flags, and a
  single-use challenge.
- The sign-count check applies only when the counter is non-zero, because
  synced passkeys report 0.

**Challenges are stateless:** an HMAC-signed, five-minute challenge in a
`__Host-` cookie. The unauthenticated login endpoints therefore **never write to
D1**. A passkey check is one ECDSA verification, well under 1 ms of CPU, which
also retires the PBKDF2 CPU-exhaustion vector.

**At least two passkeys per user**, and the Security page warns while a user has
only one. It shows whether each passkey is synced or device-bound.

### 3.3 Sessions

- Opaque 256-bit id. **D1 stores `SHA-256(id)`**, so a database read is not a
  session hijack.
- Real columns, not a JSON blob: `user_id`, `created_at`, `last_seen_at`,
  `idle_expires_at`, `absolute_expires_at`, `auth_method`
  (`passkey` | `recovery` | `enrolment`), `credential_id`, `step_up_at`, a coarse
  device label, and the country from `request.cf`.
- **Cookie `__Host-daybook_sid`**: `Secure`, `Path=/`, no `Domain`, `HttpOnly`.
  The prefix locks it to this exact host, so a sibling Worker under
  `moascode.workers.dev` cannot plant a cookie on Daybook.
- **`SameSite=Strict`.** This is safe because HTML and assets are static and never
  need the cookie; only same-origin API calls do.
- **Lifetimes:** 7 days idle, 30 days absolute (owner to confirm).
  `last_seen_at` is written at most once an hour to bound D1 writes.
- Settings → Security lists every session and passkey, with per-row revoke and
  **Sign out everywhere**.
- `SESSION_SECRET` accepts a current and a previous key, so rotation does not
  log anyone out.

### 3.4 Secrets at rest

| Secret | Today | Target |
|---|---|---|
| Session id | Raw in `sessions.sid` | SHA-256 |
| Password hash | PBKDF2-50k | **Removed** (§6, P4) |
| Anthropic key | Plaintext in `settings` (masked on read) | AES-GCM with a `DATA_KEY` Worker secret, write-only from the UI |
| Capture token, recovery code, enrolment token | — | SHA-256 |

### 3.5 Step-up re-authentication

`requireRecentAuth(5 min)` middleware asks for a fresh passkey assertion
(updating `step_up_at`, keeping the session) before these operations:

- adding or removing a passkey
- viewing or regenerating recovery codes
- minting a capture token
- setting the Anthropic key
- Sign out everywhere
- data export
- deleting an account or bulk delete

A stolen session or an XSS payload can then read data, but **cannot persist**.
It cannot add its own credential, so its access ends with the session.

### 3.6 Request integrity and browser hardening

- **CSRF, three independent layers:**
  - `SameSite=Strict`
  - an `Origin` allow-list check on every non-GET request
  - writes require `Content-Type: application/json`, which forces a CORS
    preflight from any foreign origin
- **Headers on the HTML and static assets**, via `public/_headers`.
  `secureHeaders()` in `worker/index.ts` only runs on `/api/*` and `/assets/*`.
  The SPA document currently ships with **no** frame, HSTS or CSP headers.
  Target headers:
  - CSP:
    - `default-src 'self'`
    - `script-src 'self' 'sha256-…'` (the hash covers the one inline theme
      script in `index.html`)
    - `connect-src 'self'`
    - `frame-ancestors 'none'`
    - `object-src 'none'`
    - `base-uri 'none'`
    - `form-action 'self'`
  - HSTS
  - `Cross-Origin-Opener-Policy: same-origin`
  - `Permissions-Policy` allowing only `publickey-credentials-*` and `camera`
- **Rate limits** on every unauthenticated endpoint: per IP for the passkey
  options and verify routes and for recovery-code redemption. Recovery codes
  also get a global daily cap that alerts when hit.

### 3.7 Authorization

- **Model unchanged:** ownership plus group sharing through `visibleAccountIds`
  and `canWriteAccount` (`worker/lib/sharing.ts`). There are no roles and no
  in-app admin.
- **Deny by default, enforced by CI:** one e2e spec enumerates every route in
  the Hono app and calls each as user B against user A's record ids. Any status
  other than 403 or 404 fails the build. A new route that forgets its check then
  cannot ship.
- Credential types never cross surfaces. Cookies are rejected on
  `/api/capture/*` and capture tokens are rejected everywhere else. This
  already holds and is already tested (`77-capture-tokens.spec.ts`).

### 3.8 Audit and user alerting

- An `auth_events` table records: login, passkey added or removed, recovery
  code used, enrolment token used, session revoked, sign out everywhere,
  capture token minted, step-up. Each row carries the device label and
  country. A cron purges rows older than 12 months.
- **High-risk events push to the user's other devices**, for example: "New
  passkey added on iPhone, Malaysia. Not you? → Sign out everywhere."
  The high-risk events are: passkey added, recovery or enrolment used,
  capture token minted. With no security team, **this is the detection layer**.
  It depends on the push secrets (`docs/guides/push-setup.md`) being set.

## 4. Recovery and onboarding

Recovery has to be as strong as login, because attackers use the weakest way in.

1. **Synced passkeys** cover the common case. A new phone restores them from
   iCloud Keychain or Google Password Manager. A device without them can log in
   through the cross-device QR flow.
2. **Recovery code** → enrolment-only session → register a passkey → full
   session. Using one raises a high-risk alert and an audit row.
3. **Break-glass enrolment**, for when every passkey and all codes are lost,
   and for **creating users** (password signup is removed):
   1. On the owner's machine, generate a 256-bit token. It never leaves that
      machine.
   2. Dispatch `break-glass.yml` (`workflow_dispatch`) with **only
      `SHA-256(token)` and an opaque user id**. Never the username: inputs are
      public on a public repository.
   3. The job runs in a `break-glass` GitHub environment with the owner as
      **required reviewer** (free on public repositories). It uses a
      Cloudflare token scoped to **D1 only**, not Workers deploy. It writes the
      hash with a 15-minute expiry and echoes nothing.
   4. The owner opens `…/enrol#<token>`. The fragment never reaches the server,
      Cloudflare logs or `Referer`. The page posts the token in the body.

   The root of trust is the owner's GitHub account, which already controls
   deploys, so no new single point of failure is added.

**Deliberately absent:** any in-app way for one user to reset the other. It is a
social-engineering and insider path with no legitimate use that §4.1 to §4.3 do
not already cover.

## 5. Known gaps today (from the 2026-11-29 review)

These are fixable before any of the above and form phase P0.

| Gap | Where |
|---|---|
| No login rate limit | [BUG-001](BUG-001-no-rate-limiting.md), `worker/routes/auth.ts` |
| [BUG-014](BUG-014-spa-no-security-headers.md): SPA document has no security headers; no CSP anywhere | `wrangler.toml` `run_worker_first`, `worker/index.ts:49` |
| [BUG-015](BUG-015-self-settle-routes.md): Debtor can unilaterally mark their own split settled or unsettled; unused by the client | `POST /transaction-shares/:id/settle` and `/unsettle`, `worker/routes/settlements.ts` |
| [BUG-016](BUG-016-push-upsert-reassign.md): Push-subscription upsert can reassign another user's endpoint | `worker/routes/notifications.ts` (`ON CONFLICT (endpoint)`) |
| [BUG-017](BUG-017-actions-pinned-by-tag.md): Third-party action pinned by tag in a job holding Cloudflare credentials | `release.yml` (`softprops/action-gh-release@v2`) |

## 6. Rollout

Each phase ships on its own and leaves the app working.

| Phase | Contents | Items | Schema |
|---|---|---|---|
| **P0** | §5 gaps: `_headers` with CSP, Origin and Content-Type check, delete the self-settle routes, push upsert fix, login rate limit, pin actions by SHA | [BUG-014](BUG-014-spa-no-security-headers.md), [FEAT-071](FEAT-071-origin-content-type-check.md), [BUG-015](BUG-015-self-settle-routes.md), [BUG-016](BUG-016-push-upsert-reassign.md), [BUG-001](BUG-001-no-rate-limiting.md), [BUG-017](BUG-017-actions-pinned-by-tag.md) | none |
| **P1** | Cloudflare Access gate plus JWT validation and client expiry handling (after the two §3.1 verifications) | [FEAT-073](FEAT-073-access-expiry-client.md), [FEAT-074](FEAT-074-cloudflare-access-gate.md) | none |
| **P2** | Sessions v2 (§3.3), `auth_events` and alerts (§3.8), Security page | [FEAT-075](FEAT-075-session-cookie-hardening.md), [FEAT-076](FEAT-076-sessions-v2-storage.md), [FEAT-077](FEAT-077-auth-events-audit.md), [FEAT-078](FEAT-078-security-page-sessions.md), [FEAT-079](FEAT-079-high-risk-push-alerts.md) | additive |
| **P3** | Passkeys **alongside** passwords, step-up framework | [FEAT-080](FEAT-080-passkeys.md), [FEAT-081](FEAT-081-step-up-reauth.md) | additive |
| **P4** | Recovery codes, break-glass workflow | [FEAT-082](FEAT-082-recovery-codes.md), [FEAT-083](FEAT-083-break-glass-enrolment.md) | additive |
| **P5** | Both users enrol at least two passkeys and store their codes → remove the password routes → `password_hash` set to NULL (the column stays; migrations are additive-only) | [FEAT-086](FEAT-086-remove-passwords.md) | none |

Three controls described above have no phase and ship early, independently
(owner, 2026-11-29): the deny-by-default authorization spec (§3.7,
[FEAT-072](FEAT-072-deny-by-default-authz-spec.md)), capture-token expiry (§3.2,
[FEAT-084](FEAT-084-capture-token-expiry.md)) and Anthropic-key encryption (§3.4,
[FEAT-085](FEAT-085-anthropic-key-encryption.md)). The build order and dependencies are in the
[epic README](README.md#suggested-build-order).

**Packages:** P3 needs `@simplewebauthn/server` and `@simplewebauthn/browser`.
They run on Workers through Web Crypto. Not yet approved (CLAUDE.md rule 2).

**Tests:** most specs log in through a `DAYBOOK_TEST` hook. A small set
exercises real WebAuthn through Chromium's CDP virtual authenticator. Every
phase ships its spec (CLAUDE.md rule 11).

## 7. Residual risks (accepted)

- **The identity provider becomes the root of trust.** Synced passkeys live in
  the Apple or Google account, and Access trusts the email account. Mitigation:
  strong 2FA there (Apple Advanced Data Protection), and optionally a hardware
  key as the second passkey.
- **XSS within a live session** can still read and act as the user. CSP and
  step-up bound it; nothing removes it.
- **A hostname change invalidates every passkey.** Recovery is through codes or
  break-glass.
- **GitHub or Cloudflare account compromise** is total compromise (T7), as for
  any CI-deployed app.

## 8. Open decisions (owner)

1. Session lifetimes: 7 days idle / 30 days absolute?
2. Does redeeming a recovery code also revoke every other session?
3. Hardware security keys as each user's second passkey?
4. `/api/health` bypass, or an Access service token for the release smoke test?
5. Approval of the `@simplewebauthn` packages (P3).
