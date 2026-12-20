> **Status:** Archived (shipped) · **Filed:** 2026-09-16 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Severity:** high · **Phase:** P0 · **Size:** S

# BUG-001 — No rate limiting on the public URL

**Expected.** A public endpoint on a live money app refuses abusive request rates.

**Actual.** There is none. The only limit anywhere is a per-user hourly cap on
the two AI endpoints (`ai_rate_limit_*` in `settings`), which exists to bound
Anthropic spend, not to protect the app.

**Repro.** Any unauthenticated client can hit
`https://daybook.moascode.workers.dev/api/*` as fast as it likes.

**Why it matters.** This is the oldest open risk on the project and it is
carried in `CLAUDE.md` §8. Two mitigations already reduce the blast radius:
signup is disabled in production, and every route behind `requireAuth` rejects
unauthenticated callers before routing. What remains exposed is login itself —
an unthrottled password-guessing surface — plus the cost of serving arbitrary
traffic.

**Where it would live.** Cloudflare offers this at the edge (WAF rate-limiting
rules, or the Workers Rate Limiting binding) — likely a `wrangler.toml` change
plus a middleware in `worker/index.ts`, not application logic.

**Scope, set by the security design.** This item is P0's "login rate limit"
([design §5](design.md#5-known-gaps-today-from-the-2026-11-29-review),
[§6](design.md#6-rollout)): a per-IP limit on `POST /api/auth/login` (and
`/auth/signup` while it exists). The broader rule — every unauthenticated
endpoint limited ([design §3.6](design.md#36-request-integrity-and-browser-hardening))
— is met by each later item adding its own limit: FEAT-080 (passkey options and
verify), FEAT-082 (recovery-code redemption). Once FEAT-074's Access gate is
live, most of this traffic never reaches the Worker at all.

Confirmed (owner, 2026-11-29): one limit per item, not one global limiter.

**Verify before building (blocking).** That the Workers Rate Limiting binding is
available on the free plan and works under local `wrangler dev`, so the e2e
spec runs against it rather than a stub.

**Acceptance (e2e).**
- N+1 failed logins from one client inside the window return 429 with a message the login form shows (CLAUDE.md rule 10).
- A correct login within the limit still succeeds.
- The limit does not apply to authenticated `/api/*` traffic.

**Depends on.** None.
**Schema.** None. **Packages.** None (a `wrangler.toml` binding).

**Out of scope.** Per-user quotas for normal use. This is abuse protection.

**Shipped.** `POST /api/auth/login` is limited per IP (`CF-Connecting-IP`) to 10 attempts a minute by the Workers Rate Limiting binding `LOGIN_LIMITER` (`[[ratelimits]]` in `wrangler.toml`, top level and `env.dev`; no dashboard setup, no schema, no package). Over the limit: 429 with `Retry-After: 60`, and the login form says to wait. The binding counts attempts, not failures. Signup is not metered: it is closed in production and the e2e suite signs up from one IP. Spec: `e2e/132-login-rate-limit.spec.ts`. The binding works under local `wrangler dev`; production behaviour is confirmed on the next release smoke test. Later items (FEAT-080, FEAT-082) add their own binding.

**Still needed?** No (was: yes — highest severity in the backlog).
