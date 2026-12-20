> **Status:** Open · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-040 — Merchant rules don't apply to hand-entered transactions

**Expected.** A rule applies wherever its copy says, including entries typed by hand.

**Actual.** A "grab" → Transport rule is not applied to composer or form entries, though the Rules copy says it applies to entries "entered by hand". Rules also cannot mark a row as transfer or exclude it.

**Repro.** Create a rule, add a matching transaction by hand.

**Where.** Unknown (user test).

**Impact.** Confusing.

**Still needed?** Yes.
