> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P1 · **Size:** M

# FEAT-074 — Cloudflare Access in front of the app, JWT validated

**What.** Cloudflare Access covers all of `daybook.moascode.workers.dev`,
allowing exactly the two users' emails. The Worker validates
`Cf-Access-Jwt-Assertion` (JWKS signature, `aud`, `exp`, email allow-list) on
every gate-protected request and fails closed. Bypass paths, each with its own
credential: `/api/capture/*` (bearer capture token) and `/api/health` or a CI
service token ([design §3.1](design.md#31-edge-gate-cloudflare-access)).

**Why now.** Removes threat T1 almost entirely — the main threat per the owner's
2026-11-29 decision.

**Decided (owner, 2026-11-29).**
- The release smoke test authenticates with an **Access service token**, so
  there is no `/api/health` bypass. The only bypass is `/api/capture/*`. The
  owner creates the token and adds it as a CI secret.
- Tests use a **test JWKS under `DAYBOOK_TEST`**: the Worker reads a test
  public key from a `settings` row and specs sign their own JWTs, as with the
  canned AI responses.

**Rollout order.** Access must be on before the validation deploys, or the
fail-closed check locks both users out. Owner step C does this.

## Owner steps

> **For the agent building this item:** stop at each owner step below, ask the
> owner to do it, and wait for their "done" before continuing. Never ask for a
> secret value in chat, and never set one yourself. Agents have no Cloudflare
> access (CLAUDE.md §8: `wrangler … --remote` is not authorised from the Mac).
> Dashboard menu names are as of 2026-11; if they differ, the owner describes
> what they see and the agent adapts the steps.

### A. §3.1 check 1 — is Access available? (any time before this item starts)

Read-only; change nothing.

1. Cloudflare dashboard → **Workers & Pages** → **daybook** → **Domains** tab →
   **Worker URL** card.
2. On the **Production** row (`daybook.moascode.workers.dev`), look for an
   **Enable Access** link.
3. Tell the agent: **offered** or **not offered**. Not offered → this item and
   FEAT-073 are dropped, and P2–P5 become the outer wall
   ([design §3.1](design.md#31-edge-gate-cloudflare-access)).

**Result (owner, 2026-11-29): offered.** The Production row reads "Anyone with
this URL can visit. Enable Access →". The same card shows a second row,
**Preview** `*-daybook.moascode.workers.dev`, also enabled and also public.
Preview URLs serve other Worker versions against the same bindings, so once
Access covers only Production they would bypass the gate. This item therefore
also turns Preview URLs off: `preview_urls = false` in `wrangler.toml`, so a
deploy cannot switch them back on, plus step C.4 below.

### B. §3.1 check 2 — does the login work in the iPhone app? (after FEAT-073 is released)

A short trial. Access goes back off at the end, because the release smoke test
cannot get through it until this item ships.

1. On the **Production** row from step A, click **Enable Access**.
2. **Zero Trust** → **Access** → **Applications** → open the application it
   created → **Policies**: one **Allow** policy, **Include → Emails** → the two
   users' addresses. Login method: **One-time PIN**.
3. Bypass the capture surface: **Add an application** → **Self-hosted** →
   hostname `daybook.moascode.workers.dev`, path `api/capture` → policy action
   **Bypass**, **Include → Everyone**. If the dashboard will not accept a path on
   a `workers.dev` hostname, stop and tell the agent: Shortcuts cannot get past
   Access without it.
4. On the iPhone, open Daybook **from the home-screen icon** (not Safari).
   Expect Cloudflare's login page → enter your email → enter the PIN from the
   email → Daybook loads **inside the app window**.
5. Run a capture Shortcut once; it must still succeed.
6. Note the application's **Application Audience (AUD) tag** (application →
   Overview) and your **team domain** (`<team>.cloudflareaccess.com`). Neither
   is secret; give both to the agent, which puts them in `wrangler.toml` `[vars]`.
7. Back on the Production row, **disable Access** again.
8. Tell the agent: **pass** (steps 4 and 5 worked) or **fail** and what you saw.
   Fail on step 4 → this item is dropped.

### C. Go live (after this item's PR merges, right before its release tag)

1. **Zero Trust** → **Access** → **Service credentials** → **Service Tokens** →
   **Create service token**, name `daybook-release-smoke`, duration 1 year. Put a
   renewal reminder in your calendar.
2. The Client ID and Client Secret are shown **once**. Paste each straight into
   GitHub → repo **Settings** → **Secrets and variables** → **Actions** →
   **New repository secret**: `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`.
3. In the Access application from step B, add a policy: action **Service Auth**,
   **Include → Service Token** → `daybook-release-smoke`.
4. Re-enable Access on the Production row, and check the `api/capture` bypass
   application is still there. Turn the **Preview** row's toggle **off**
   (nothing in CI or release uses preview URLs).
5. Check the AUD tag is unchanged from step B; if it changed, give the agent the
   new one before tagging.
6. Tell the agent **done**; it then tags the release.

**Acceptance (e2e).**
- With `DAYBOOK_TEST` set and a test JWKS, a request with no or an invalid assertion (bad signature, wrong `aud`, expired, unknown email) gets 403 before any route runs.
- A valid assertion for an allowed email reaches the route.
- `/api/capture/*` with a capture token works with no assertion; a session cookie there is still rejected (existing `77-capture-tokens.spec.ts`).
- `/api/health` without an assertion or service token is rejected like any other route.
- `wrangler.toml` sets `preview_urls = false`.
- The release smoke test passes using the service token.

**Depends on.** FEAT-073 (client expiry handling must be live first).
**Schema.** None.
**Packages.** None.

**Out of scope.** Configuring Access itself — owner dashboard work, recorded in `docs/guides/`.

**Still needed?** **Yes, if both verifications pass.**
