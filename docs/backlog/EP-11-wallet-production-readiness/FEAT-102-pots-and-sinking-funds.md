> **Status:** Needs decision · **Filed:** 2026-12-19 · **Epic:** [EP-11](README.md)

# FEAT-102 — Pots: money set aside for goals and yearly bills

**What.** Each goal holds its own amount set aside inside an account, so two goals never count the same ringgit. A yearly bill ([FEAT-089](FEAT-089-yearly-recurrence.md)) can have a pot that fills a little each month, e.g. "Road tax RM90 in August → RM7.50 a month". Insurance, festive spending and school fees work the same way. Set-asides are subtracted in [FEAT-101](FEAT-101-free-until-payday.md).

**Why now.** Goals read the whole linked balance ([BUG-023](BUG-023-goals-count-whole-balance.md)), so a goal on a main savings account is "100% funded" the day it is made. Yearly bills arrive as a shock because nothing builds up for them.

**Out of scope.** Moving real money between bank accounts. Investment returns on a pot.

**Still needed?** Needs decision — this is the schema-change option for BUG-023 (a set-aside amount per goal). If you pick the no-schema option instead (share the balance across goals in priority order), drop this item and keep only the yearly-bill pots idea.
