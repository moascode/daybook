> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P4 · **Size:** M

# FEAT-083 — Break-glass enrolment workflow

**What.** `break-glass.yml` (`workflow_dispatch`) takes only `SHA-256(token)`
and an opaque user id, runs in a `break-glass` environment with the owner as
required reviewer, uses a D1-only Cloudflare token, writes the hash with a
15-minute expiry and echoes nothing. The owner opens `…/enrol#<token>`; the
page posts the token in the body. It also replaces password signup for creating
users ([design §4](design.md#4-recovery-and-onboarding)).

**Owner setup first** — see *Owner steps* below. The workflow reads exactly the names given there.

**Acceptance (e2e).**
- e2e: a seeded enrolment-token hash lets `/enrol#<token>` open an enrolment-only session that registers a passkey; reuse and expiry both fail; use writes an `auth_events` row and alerts.
- The token never appears in a request URL (assert on the network log).
- Workflow: a dry run against local D1 shows inputs contain no username and logs contain no token (not e2e-checkable; noted in the PR).

**Depends on.** FEAT-082 (the enrolment-only session).
**Schema.** **Yes — additive (enrolment tokens). Owner sign-off required (CLAUDE.md rule 3).**
**Packages.** None.

**Out of scope.** Any in-app way for one user to reset the other — deliberately absent per the design.

**Still needed?** **Yes.**

## Owner steps

> **For the agent building this item:** stop at each owner step below, ask the
> owner to do it, and wait for their "done" before continuing. Never ask for a
> secret value in chat, and never set one yourself. Agents have no Cloudflare
> access (CLAUDE.md §8: `wrangler … --remote` is not authorised from the Mac).
> Dashboard menu names are as of 2026-11; if they differ, the owner describes
> what they see and the agent adapts the steps.

### Create the environment and the D1-only token (before this item's PR merges)

1. GitHub → repo **Settings** → **Environments** → **New environment**, name
   `break-glass`.
   - **Required reviewers**: tick it and add yourself. Leave **Prevent
     self-review** off, since you dispatch and approve.
   - **Deployment branches and tags**: **Selected** → `main`.
2. Cloudflare → **My Profile** → **API Tokens** → **Create Token** → **Create
   Custom Token**:
   - name `daybook-break-glass-d1`
   - permissions: **Account** · **D1** · **Edit**, nothing else
   - account resources: **Include** → this account only
3. **Continue to summary** → **Create Token**. The token is shown **once**.
   Paste it straight into the `break-glass` environment → **Add environment
   secret** → `BREAK_GLASS_D1_TOKEN`.
4. In the same environment → **Add environment variable** →
   `CLOUDFLARE_ACCOUNT_ID`, from the Workers & Pages overview's right sidebar
   (not secret).
5. Tell the agent **done**.
