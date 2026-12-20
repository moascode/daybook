> **Status:** Open · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-032 — Phone capture rejects refunds and negative amounts

**Expected.** A refund captured from the phone reaches the Inbox for review.

**Actual.** HTTP 400 "amount must be greater than zero"; the item is lost. A malformed body returns a misleading "Idempotency-Key required".

**Repro.** POST /api/capture/transaction with a negative amount.

**Where.** `worker/routes/capture.ts:250` (checked in the code).

**Impact.** Data loss (silent on the phone side).

**Still needed?** Yes.
