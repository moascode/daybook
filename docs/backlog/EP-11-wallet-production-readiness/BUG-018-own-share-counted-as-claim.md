> **Status:** Shipped ([PR #308](https://github.com/moascode/daybook/pull/308)) · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# BUG-018 — Your own share of a split counts as a claim to review

**Expected.** The Shared badge and the Overview line count only claims other people have made against you, plus payments awaiting your confirmation.

**Actual.** The payer's own share row (status `pending`) is counted too. After splitting three bills the payer saw "3 claims waiting for you to review" with nothing to review.

**Repro.**

1. Two users in one group.
2. User A records an expense and splits it equally with user B.
3. As A, open Wallet → Overview. The sidebar badge and the Shared card both count it.

**Where.** `src/lib/claim-badge.ts` counts every row of `GET /transactions/splits/mine?status=pending`; without `role=creditor` that route selects `ts.user_id = me`, which includes the caller's own share on their own transaction. `SharedPage.tsx` already filters on `ownerId`; the badge does not.

**Impact.** Cosmetic count, but it is a money screen asking for an action that does not exist.

**Still needed?** No — shipped in [PR #308](https://github.com/moascode/daybook/pull/308). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
