> **Status:** Open · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# FEAT-107 — Paginate transactions instead of fetching all

**What.** Lists and reports load only what they show.

**Why now.** `/api/transactions` returned 838 KB for 1,500 rows, fetched whole by Reports and Export. Two years of real use will be several MB per page load on a phone.

**Out of scope.** Changing any money figure's maths.

**Still needed?** Yes — before history grows.
