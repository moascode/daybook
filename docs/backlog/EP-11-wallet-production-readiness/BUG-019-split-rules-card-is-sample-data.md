> **Status:** Shipped ([PR #305](https://github.com/moascode/daybook/pull/305)) · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# BUG-019 — Shared "Split rules" card shows hardcoded sample data

**Expected.** The page shows only real settings, or nothing.

**Actual.** A card lists "Rent & utilities — By income · 45 / 35 / 20", "Groceries — Equal split" and more, says they are "Applied automatically", has a disabled Edit button and then says "Not configurable yet".

**Repro.**

1. Open Wallet → Shared in any household.

**Where.** `src/modules/wallet/SharedPage.tsx`, the "Split rules" card. Remove it; the real feature is tracked as FEAT-025.

**Impact.** Misleading: it describes money being split in a way that never happens.

**Still needed?** No — shipped in [PR #305](https://github.com/moascode/daybook/pull/305). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
