> **Status:** Open · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# FEAT-088 — Confirm variable recurring bills before posting

**What.** A rule marked variable asks for the actual amount ("about RM165 — what was it?") instead of posting by itself.

**Why now.** Due rules post at a fixed amount when the app opens. A later import of the real charge at a different amount may then count it twice (not tested).

**Out of scope.** Reading bills automatically. Changing how fixed-amount rules post.

**Still needed?** Yes.
