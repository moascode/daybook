> **Status:** Open · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# FEAT-103 — Month letter and year in review

**What.** At [month close](FEAT-093-month-close.md), both partners get a short written summary built from figures Reports already works out, e.g. "November: kept RM3,617 (50%). Transport up 33%, mostly Shell. Netflix went up to RM54.90. You and Tumpa are square." It arrives by push and stays readable in Wallet. In January, a one-off year in review covers the whole year: total kept, biggest changes, top merchants and the months that went best.

**Why now.** Reports has the figures, but nobody opens Reports. A summary that arrives on its own is what makes closing the month feel finished. The year in review is timely in January.

**Out of scope.** Any Claude API call. The text comes from templates over existing calculations; using AI to polish it would be a separate decision under rule 12. Sharing it outside the household.

**Still needed?** Yes — fix [BUG-020](BUG-020-net-worth-zero-before-account-created.md), [BUG-021](BUG-021-reports-this-month-and-partial-baseline.md) and [BUG-024](BUG-024-refunds-count-as-income.md) first, or the letter repeats their wrong figures.
