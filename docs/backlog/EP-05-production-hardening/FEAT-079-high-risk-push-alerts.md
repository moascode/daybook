> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-12-19 · **Epic:** [EP-05](README.md) · **Phase:** P2 · **Size:** S

# FEAT-079 — Push alerts for high-risk auth events

**What.** High-risk events push to the user's other devices, e.g. "New
passkey added on iPhone, Malaysia. Not you? → Sign out everywhere." High-risk
means: passkey added, recovery code or enrolment token used, capture token
minted ([design §3.8](design.md#38-audit-and-user-alerting)). With no security team this is the detection layer.

**Why now.** Ships with the one high-risk event that exists today (capture
token minted); FEAT-080, FEAT-082 and FEAT-083 each wire theirs in.

**Operational dependency.** Needs the push secrets. **Set by the owner on
2026-11-29** (owner step below), so alerts can reach a phone.

**Acceptance (e2e).**
- Minting a capture token sends a push to the user's other subscriptions, not to the device that minted it, and writes the in-app bell entry.
- The alert's action opens the Security page.
- With push secrets absent, the in-app bell still records it and the existing toast says pushes are not configured.

**Depends on.** FEAT-077, BUG-016 (the push channel must not be hijackable first).
**Schema.** None.
**Packages.** None.

**Shipped as.** Pushes are payload-less, so the alert is a `security` entry in
`notificationsFor` (read from `auth_events`, last 24h), which feeds both the bell
and the service worker; tapping opens `/settings/security`. The minting client
sends its own push endpoint so the server skips that device. Spec: e2e/140.
Failed pushes are logged and never block minting. No per-user setting (none specified).

**Out of scope.** Email or SMS alerts — ruled out by having no domain.

**Still needed?** **Yes**, once the push secrets are set.

## Owner steps

> **For the agent building this item:** stop at each owner step below, ask the
> owner to do it, and wait for their "done" before continuing. Never ask for a
> secret value in chat, and never set one yourself. Agents have no Cloudflare
> access (CLAUDE.md §8: `wrangler … --remote` is not authorised from the Mac).
> Dashboard menu names are as of 2026-11; if they differ, the owner describes
> what they see and the agent adapts the steps.

### Set the push secrets — ✅ done by the owner, 2026-11-29 (dashboard route)

Full reasoning in [push-setup.md](../../guides/push-setup.md).

1. Try the guide's commands first: they pipe the key into `wrangler secret put`
   without showing it.
2. If `wrangler` fails with an authorisation error, use the dashboard instead:
   1. Run the guide's first `node -e …` block to write `/tmp/vapid.json`.
   2. Cloudflare → **Workers & Pages** → **daybook** → **Settings** →
      **Variables and Secrets** → **Add**, type **Secret**, three times:
      - `VAPID_PUBLIC_KEY` ← `node -e "process.stdout.write(require('/tmp/vapid.json').pub)" | pbcopy`, then paste
      - `VAPID_PRIVATE_KEY` ← the same with `.priv`
      - `VAPID_SUBJECT` ← `mailto:` plus your email
   3. `rm /tmp/vapid.json`, and copy something else to clear the clipboard.
3. On the iPhone, in the home-screen Daybook app → **Settings** → turn
   notifications on.
4. Tell the agent **done**.
