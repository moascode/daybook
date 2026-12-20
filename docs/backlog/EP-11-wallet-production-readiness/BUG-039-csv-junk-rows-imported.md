> **Status:** Open · **Filed:** 2026-12-20 · **Epic:** [EP-11](README.md)

# BUG-039 — CSV import pre-ticks failed, invalid-date and total rows

**Expected.** Rows that are not transactions are excluded or flagged.

**Actual.** Touch n Go "Failed" rows are pre-ticked (Status ignored). A preamble line becomes the header; "31/11/2026" and a "Total" row come in ticked; import then fails with only "Import failed — no transactions were saved."

**Repro.** Import a file with a preamble, a Total row and a Failed row.

**Where.** `src/lib/csv.ts` (user test).

**Impact.** Money figure.

**Still needed?** Yes.
