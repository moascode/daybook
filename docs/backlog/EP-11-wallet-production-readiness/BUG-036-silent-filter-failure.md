> **Status:** Shipped ([PR #311](https://github.com/moascode/daybook/pull/311)) · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-036 — A failed fetch leaves a stale list with no error

**Expected.** When loading fails the page says so.

**Actual.** With the server down a filter chip appears but the old list and totals stay, with no message. The full-page failure says "Database Error" for a network failure.

**Repro.** Stop the server, apply a filter.

**Where.** Unknown (user test). Breaks CLAUDE.md rule 10.

**Impact.** Money figure shown as current when it is not.

**Still needed?** No — shipped in [PR #311](https://github.com/moascode/daybook/pull/311). Decisions: [decisions-2026-12-20.md](decisions-2026-12-20.md).
