> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P2 · **Size:** S

# FEAT-079 — Push alerts for high-risk auth events

**What.** High-risk events push to the user's other devices, e.g. "New
passkey added on iPhone, Malaysia. Not you? → Sign out everywhere." High-risk
means: passkey added, recovery code or enrolment token used, capture token
minted ([design §3.8](design.md#38-audit-and-user-alerting)). With no security team this is the detection layer.

**Why now.** Ships with the one high-risk event that exists today (capture
token minted); FEAT-080, FEAT-082 and FEAT-083 each wire theirs in.

**Operational dependency.** Does nothing on a phone until the two push secrets are set (`docs/guides/push-setup.md`).

**Acceptance (e2e).**
- Minting a capture token sends a push to the user's other subscriptions, not to the device that minted it, and writes the in-app bell entry.
- The alert's action opens the Security page.
- With push secrets absent, the in-app bell still records it and the existing toast says pushes are not configured.

**Depends on.** FEAT-077, BUG-016 (the push channel must not be hijackable first).
**Schema.** None.
**Packages.** None.

**Out of scope.** Email or SMS alerts — ruled out by having no domain.

**Still needed?** **Yes**, once the push secrets are set.
