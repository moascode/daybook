> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P4 · **Size:** M

# FEAT-083 — Break-glass enrolment workflow

**What.** `break-glass.yml` (`workflow_dispatch`) takes only `SHA-256(token)`
and an opaque user id, runs in a `break-glass` environment with the owner as
required reviewer, uses a D1-only Cloudflare token, writes the hash with a
15-minute expiry and echoes nothing. The owner opens `…/enrol#<token>`; the
page posts the token in the body. It also replaces password signup for creating
users ([design §4](design.md#4-recovery-and-onboarding)).

**Owner setup first:** the `break-glass` GitHub environment with required reviewer, and a D1-only Cloudflare API token as its secret.

**Acceptance (e2e).**
- e2e: a seeded enrolment-token hash lets `/enrol#<token>` open an enrolment-only session that registers a passkey; reuse and expiry both fail; use writes an `auth_events` row and alerts.
- The token never appears in a request URL (assert on the network log).
- Workflow: a dry run against local D1 shows inputs contain no username and logs contain no token (not e2e-checkable; noted in the PR).

**Depends on.** FEAT-082 (the enrolment-only session).
**Schema.** **Yes — additive (enrolment tokens). Owner sign-off required (CLAUDE.md rule 3).**
**Packages.** None.

**Out of scope.** Any in-app way for one user to reset the other — deliberately absent per the design.

**Still needed?** **Yes.**
