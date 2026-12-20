> **Status:** Open · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-035 — Budgets rows and Week rhythm overflow on phone

**Expected.** Pages fit the screen width.

**Actual.** Budget rows are 652px inside a 293px card, hiding Spent/Left/Edit/Delete. Week rhythm widens Overview to 466px; the tab bar then loses Trips. The composer confirm card hides merchant and account; the + button covers Save in add/edit dialogs.

**Repro.** 375px viewport, open Budgets and Overview.

**Where.** `BudgetsPage.tsx:465` grid (user test).

**Impact.** Blocks task.

**Still needed?** Yes.
