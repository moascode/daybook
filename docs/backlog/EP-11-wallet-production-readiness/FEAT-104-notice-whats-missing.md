> **Status:** Open · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# FEAT-104 — Notice what's missing

**What.** Daybook raises what it expected to see and did not. For example: salary has not arrived by its usual day; an expected bill never appeared; no cash spending logged in 14 days; no capture received in N days; an account not reconciled ([FEAT-087](FEAT-087-reconcile-balance.md)) in a month. Each shows up in [FEAT-090](FEAT-090-overview-what-needs-me.md)'s "what needs you" list, and the urgent ones can also be pushed.

**Why now.** Every insight today describes transactions that exist. An absence is invisible, and it is how balances drift: an untracked cash wallet, or a capture automation that quietly stopped. The archived [Apple Wallet capture plan](../../archive/apple-wallet-capture-plan.md) (wave 5) says a "last capture received" detector must ship once capture is in real use. It never shipped.

**Out of scope.** Guessing at spending that has no pattern. Bank feeds.

**Still needed?** Yes — cheap rule checks over existing rows, and something mainstream apps do not do.
