> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Severity:** high · **Phase:** P0 · **Size:** S

# BUG-015 — Debtor can mark their own split settled or unsettled

**Expected.** A split is settled only through `POST /settlements`, with its
compare-and-swap guards and the creditor's agreement.

**Actual.** `POST /api/transaction-shares/:id/settle` and `/unsettle`
(`worker/routes/settlements.ts`) let the debtor flip their own share's state
unilaterally. The client does not call them
([design §5](design.md#5-known-gaps-today-from-the-2026-11-29-review)).

**Repro.**
1. User A creates an expense split with user B.
2. As B, `POST /api/transaction-shares/<id>/settle`.
3. B's debt reads settled without A doing anything.

**Fix.** Delete both routes. Confirm first with a grep of `src/` and `e2e/`
that nothing calls them.

**Acceptance (e2e).** Both routes return 404 for the debtor and the creditor;
the existing settlement specs still pass.

**Depends on.** None.
**Schema.** None. **Packages.** None.

**Out of scope.** Any change to `POST /settlements` (CLAUDE.md §3: do not simplify it).

**Shipped.** Both routes deleted; `e2e/130-self-settle-routes-gone.spec.ts` asserts 404.

**Still needed?** No (was: yes — a money-integrity hole between the two users (threat T6).)

**Note.** `server/routes/settlements.ts` (retired Mac) still has the legacy routes and is deliberately untouched — `server/` gets no feature work.
