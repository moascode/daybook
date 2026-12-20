> **Status:** Shipped ([PR #308](https://github.com/moascode/daybook/pull/308)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-038 — Shared badge never clears and the bell is silent on counter-offers and payments

**Expected.** The badge counts open items; the bell tells the person who must act, and says who and how much.

**Actual.** The Shared badge counts every split ever (3 → 5 → 6), settled ones included. No bell notice for a counter-offer or a payment awaiting confirmation. "3 splits to review" names nobody. Confirm-receipt sits behind an unlabelled icon. After paying in full the headline still says "You owe". Settle Up accepted RM900 against RM733.20 owed.

**Repro.** Two users; split, counter-offer, settle.

**Where.** Unknown (user test). Related to BUG-018.

**Impact.** Confusing; overpay is money.

**Still needed?** No — shipped in [PR #308](https://github.com/moascode/daybook/pull/308). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
