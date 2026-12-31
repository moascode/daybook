> **Status:** Archived · **Last verified:** 2026-09-16

# Daybook — Project History

Moved out of `CLAUDE.md` §13 on 2026-08-08. That section had grown to 871 lines
(37% of a file read in full every session) by accumulating one narrative block
per session, newest first, with nothing ever retired. It had also drifted badly:
its release list stopped at "v2.4.0 PENDING" while v2.4.0, v2.5.0 and v2.6.0
were all tagged and deployed.

**`CLAUDE.md` §13 now carries current state only** — what is live, what is
blocked, what is next. This file carries the record of how it got there.

**What lives where now.** The *lessons* from these entries were not moved here —
they were promoted into the topical sections of `CLAUDE.md` where someone would
actually look for them (§16 for the e2e traps, §18 for theming, §5 for the D1
and port gotchas, §9.2 for the wallet money-semantics rules). This file is the
narrative; `CLAUDE.md` is the standing instruction. If the two ever disagree,
`CLAUDE.md` wins.

---

## Release record

Reconciled against `git tag` on 2026-12-31. Regenerate with:

```
git for-each-ref --sort=-creatordate --format='%(refname:short) %(creatordate:short) %(subject)' refs/tags
```

| Tag | Date | What |
|---|---|---|
| v3.32.0 | 2026-12-31 | Both search boxes find transactions by exact amount, including your share of a split (#322) |
| v3.31.0 | 2026-12-31 | Rules can leave out categories or tags ("But not" conditions) — migration 0042 (#321) |
| v3.30.0 | 2026-12-31 | Shared suggests split rules from past splits, by merchant or category, with one-click add and dismiss (#320) |
| v3.29.0 | 2026-12-24 | Shared shows your real split rules (#317); Transactions and Shared remember where a review left off (#318) |
| v3.28.1 | 2026-12-21 | The uncategorised filter no longer includes transfers (BUG-041, #316) |
| v3.28.0 | 2026-12-21 | Reports: hover/tap values on the charts; Category trends gains period totals, peaks and an All spending row (FEAT-108, #314) |
| v3.27.0 | 2026-12-21 | EP-05 security hardening: sessions, passkeys, recovery (#303) |
| v3.26.0 | 2026-12-20 | EP-11 wallet production readiness: all 23 bugs (BUG-018 to BUG-040) across PRs #305–#311 — refunds net spending, goals split the balance by priority, CSV Debit/Credit and card statements, Shared badge/bell and settle-up cap, phone layout, recurring resume skips missed charges and Post now catches duplicates, capture accepts refunds, rules apply to hand-entered rows, failed loads say so. Decisions: `docs/backlog/EP-11-wallet-production-readiness/decisions-2026-12-20.md` |
| v3.25.0 | 2026-11-09 | Rules match on description and tags, with a form hint and apply-to-past (#296); quick add opens in place (#295) |
| v3.24.0 | 2026-11-09 | CSV import labels duplicates and defaults to update (#293); Wallet pages share the Tasks page width (#294) |
| v3.23.0 | 2026-11-08 | Import confirms the target account (with last-4) before saving (#290); Wallet → Imports: every import recorded as a batch, listed with its account, movable to another account in one go or undone — migration 0034; only the sidebar nav scrolls now, so Settings stays pinned (#291); a possible-duplicate row shows the matched amount and can update that entry instead of adding a second (#289) |
| v3.22.2 | 2026-11-08 | Transfer merchant names drop the To/From prefix — the row's type already carries the direction (#288) |
| v3.22.1 | 2026-11-08 | Transfers are named by counterparty: narratives were cut at the "/" in "A/C", so every counterparty got the same name (#287) |
| v3.22.0 | 2026-11-08 | Possible duplicates between wallet captures and bank-statement rows are flagged in review when the merchant names differ: same amount within ±3 days, in the capture inbox and on CSV/photo import, as visible text, never auto-excluded. CI pins Node 22.23.3 (no `better-sqlite3` prebuild for 22.23.4); spec 103's calendar check skips in the first ten days of a month (#286) |
| v3.21.1 | 2026-10-24 | Wheel/trackpad scrolling over page content works again in Chrome and Safari: `<main>` dropped its never-engaging `overflow-y-auto`, and the global `overscroll-behavior: contain` on `.overflow-*-auto` became an explicit `overscroll-contain` on modals and dropdown lists; Wallet day headers now stick under the app bar on desktop (#285) |
| v3.21.0 | 2026-10-17 | Compact review table + positive AI amounts (#281); module-based settings pages (#282); account last-4 digits and transaction rules, opt-in in the review table — migration 0033 (#283) |
| v3.20.1 | 2026-10-16 | Worker placement pinned to Singapore for Anthropic calls (#280) |
| v3.20.0 | 2026-10-16 | Split counter-offers, bulk settle, rejected tab (#278); recover from stale chunks, load import accounts (#279) |
| v3.19.0 | 2026-10-16 | Shared activity rows show the transaction's category and tags beside the date (both sides of a claim); a debtor's "View transaction" opens a read-only panel in the split modal instead of leaving for /wallet (#276) |
| v3.18.1 | 2026-10-16 | Docs only: CLAUDE.md status for v3.18.0 (#275) |
| v3.18.0 | 2026-10-15 | Tasks: Nudge (push + bell, no schema), composer Reminder (`remind_at`, 15-min cron) and Checklist, Upcoming Fortnight/Month, habits every N days (`interval_days`), tracked time with a timer (`tracked_minutes`); two Backspace focus-race specs fixed (#267–#273) |
| v3.17.0 | 2026-10-15 | Tasks production pass: every page to mockup parity — fixed-column rows, Outline scoped to its list, subtask leak, assignee edit/reschedule access, habit stat fixes, Upcoming board/week nav, Assigned/Completed/Habits rebuilt (#265) |
| v3.16.1 | 2026-10-12 | All tasks rows on a fixed-column grid; titles wrap (#264) |
| v3.16.0 | 2026-10-12 | All tasks page adopts the mockup with every control live; quick add opens the New task modal; self-assign; drag from Waiting for a date (#261–#262) |
| v3.15.0 | 2026-10-12 | FEAT-024 three-way settlement + minimum-transfer plan; BUG-002 impossible dates rejected; BUG-003 day headers pinned; Tasks + Wallet design parity (FEAT-054–070); Today refetch race (#236–#260) |
| v3.14.0 | 2026-09-22 | Task detail modal, Tasks composer fixes, BUG-013 grid fix (#231–#235) |
| v3.13.0 | 2026-09-21 | EP-07 Tasks depth: recurrence, habits, completed analytics, wallet chips, inline row editing, list management (#223–#230) |
| v3.12.2 | 2026-09-13 | Capture endpoint accepts currency-formatted amounts (#198) |
| v3.12.1 | 2026-09-08 | Three R17 phone regressions + `release.yml` manual-dispatch path (#196, #197) |
| v3.12.0 | 2026-09-08 | R17 §1–§3: quick add, notifications panel, global search (#194, #195) |
| v3.11.0 | 2026-09-08 | P4: push notifications |
| v3.10.0 | 2026-09-08 | P5: themed iOS launch screens |
| v3.9.0 | 2026-09-07 | P3: code-split every route |
| v3.8.0 | 2026-09-07 | P2: offline works, and says so when it can't |
| v3.7.0 | 2026-09-07 | P1: PWA install quality |
| v3.6.1 | 2026-09-07 | Capture: accept the idempotency key as a body field |
| v3.6.0 | 2026-09-07 | R18 machine capture: token auth + pending inbox |
| v3.5.0 | 2026-09-07 | Photo-import descriptions; filename instead of a tiny thumbnail |
| v3.4.1 | 2026-09-06 | Surface Anthropic error type + request-id on AI failures |
| v3.4.0 | 2026-09-06 | Fix photo-import truncation on long statements; flag for crop-and-retry |
| v3.3.0 | 2026-09-06 | Unified CSV+photo import, AI merchant cleanup, cross-source dedup |
| v3.2.0 | 2026-09-06 | Accounts page mockup-parity port; credit-limit/statement-date fields |
| v3.1.4 | 2026-09-05 | Wallet Shared page ported to the design mockup |
| v3.1.3 | 2026-09-05 | Manual "Link as transfer" moved into the modal header |
| v3.1.2 | 2026-09-04 | Transaction date range split: This/Last month outside Filters |
| v3.1.1 | 2026-09-04 | Transaction date range moved back into the Filters popup |
| v3.1.0 | 2026-09-04 | Proactive transfer-link suggestions (create + edit forms) |
| v3.0.0 | 2026-09-02 | Trips + Day design adoption; completes v3.0 |
| v2.9.2 | 2026-08-11 | Dashboard: monthly average alongside multi-month totals (#122) |
| v2.9.1 | 2026-08-11 | Release-record drift-proofing only (chore, #120, #121) |
| v2.9.0 | 2026-08-09 | Split percentage auto-adjust + uniform bulk split (#119) |
| v2.8.0 | 2026-08-08 | Split-by-percentage mode for wallet transactions |
| v2.7.3 | 2026-08-08 | Surface AI categorisation errors (#115) |
| v2.7.2 | 2026-08-08 | CLAUDE.md restructure (#114) |
| v2.7.1 | 2026-08-08 | AI bulk-categorise feature follow-up (#112) |
| v2.7.0 | 2026-08-08 | AI bulk-categorisation fallback (#112) + `MIN_MATCHES` 2→1 (#111) |
| v2.6.0 | 2026-08-07 | Merchant categorisation with bulk suggestions (#109, #110) |
| v2.5.0 | 2026-08-07 | Dashboard dual-mode periods, Shared/Goals panels, dark-mode fixes (#107, #108) |
| v2.4.0 | 2026-08-05 | Dark mode (#104, #105) |
| v2.3.1 | 2026-08-03 | CSV import D1 100-bound-param cap (#103) |
| v2.3.0 | 2026-08-03 | Bulk categories + tags (#102) |
| v2.2.0 | 2026-08-03 | Settle by netting (#96, #97, #98) |
| v2.1.0 | 2026-08-02 | Shared review flow R1–R3 (#95) |
| v2.0.1 | 2026-07-31 | CI/CD hardening |
| v2.0.0 | 2026-07-31 | Split → settlement review flow (W1–W6) |
| v1.0.0 | 2026-07-27 | Stable Mac-only local release (Phase 4 + 5b + 5c) |
| v0.4.0 | 2026-07-26 | Pre-v1 |

Releases are tag-triggered: `release.yml` gates on the full suite, applies
pending D1 migrations, deploys the Worker, smoke-tests it, then publishes the
GitHub Release. **The tag is the deploy.** When a tag ref cannot be pushed
(the container-agent-proxy 403 — see CLAUDE.md §13), the same workflow is
reachable as `gh workflow run release.yml --ref main -f version=vX.Y.Z`, which
creates the tag at the commit it deployed. `v3.12.1` and `v3.12.2` went out
that way.

> **Do not assume this table is current, and never write down whether `main` is
> released.** The block that used to sit here asserted "47+ commits ahead of
> `v2.9.2`, none tagged" — true on 2026-08-25, stale within a week, and still
> being read as fact on 2026-09-13, by which point 21 further releases had
> shipped. A written release state decays the moment anything merges. Measure:
> ```
> git fetch origin main --tags
> git log --oneline "$(git describe --tags --abbrev=0 origin/main)..origin/main"
> ```
> Empty → `main` is released. Non-empty → those commits ship with the next tag.
>
> The `v2.x.0` continuation that block predicted (R1 as `v2.10.0`, R2 as
> `v2.11.0`) never happened: the v2 design-adoption work shipped as **`v3.0.0`**
> on 2026-09-02, and `v2.10.0`/`v2.11.0` do not exist. `docs/roadmap/design-adoption/release-plan.md`
> numbers *releases* (R1–R18), which do not map onto tag numbers — R17 shipped
> as `v3.12.0`, R18 as `v3.6.0`. Read the tag list, not the release plan, to
> learn what is deployed.

---

## v2.7.0 — AI bulk-categorisation fallback (PR #112)

Branch claude/ai-bulk-categorize-feature-varl0e, built from
docs/archive/ai-bulk-categorize-feature.md in one PR (not the doc's
3-PR split — small enough to review as one diff). New spec
e2e/60-ai-bulk-categorize.spec.ts, 18 tests. tsc -b,
typecheck:worker, lint all clean.

REVIEW ROUND (2026-08-08) changed four things worth knowing,
all of them because a silent failure was hiding behind them.
RULE 13 CAME OUT OF THIS — never fail silently, anywhere.
• THE 100-MERCHANT CAP WAS COUNTING THE WRONG THING. It
  measured RAW strings, but raw strings carry per-row noise
  (`GRAB *ABC123` vs `GRAB *DEF456` = two raws, one
  merchant), so it refused selections nowhere near the real
  limit — and the client swallowed the 400, leaving a button
  that spun and did nothing in exactly the case the feature
  exists for (select-all after an import). Now: chunked
  server-side (50/call, 4 in flight) with the ceiling at 500
  DISTINCT CANONICAL merchants, checked after
  canonicalisation. Raising max_tokens was the wrong lever —
  one call is all-or-nothing, so a truncated response loses
  every answer in it, not just the ones past the limit.
• DEDUPE STAYS, and it costs nothing: the answer is echoed
  back per raw string, so all 400 selected rows still get a
  suggestion. Claude is just not asked the same question 40
  times. This was queried in review and is worth re-reading
  before anyone "fixes" it.
• suggestCategoriesWithAI() NOW THROWS instead of returning
  []. A failed chunk costs only its own merchants and comes
  back as failedMerchants, so the dialog can say "N of M
  could not be categorised" rather than showing an empty
  panel identical to "nothing to suggest".
• THE RULE-BASED suggestCategories() WAS SWALLOWING ERRORS
  TOO (pre-existing, both callers) — now throws, and both
  BulkEditDialog and CsvImport surface it.
Rate limiter is now ATOMIC: the whole window-expiry +
increment happens inside one INSERT … ON CONFLICT …
RETURNING guarded by json_valid(), because a single SQLite
statement cannot interleave. It also moved AFTER the key and
category checks, so a request that spends nothing no longer
costs a slot — a user with no key could previously burn
their whole hour on 400s. One unit PER REQUEST, not per
Claude call: the cap exists to stop a runaway loop, and one
click should not spend eight units because the selection was
large.
@anthropic-ai/sdk REMOVED from package.json — never imported,
24 transitive packages, and a trap for anyone assuming it was
the sanctioned path. The Worker calls Claude with plain
fetch. See §4.
What it is: for the transactions the existing rule-based
suggest-categories pass has NO suggestion for, an explicit
"Ask AI" button in the bulk edit dialog asks Claude — never the
whole selection, only the leftover. §2's prerequisite (no API
key infra existed anywhere) is now built: worker-only, nothing
touches server/ — production has run on the Worker since
Phase 6, so server/ is schema-reference-only and out of scope.
No migration: anthropic_api_key lives in the existing settings
KV table (already reserved in §6), and so does the rate
limiter and the e2e mock hook below — all three are just rows
under reserved key prefixes, so this shipped with zero schema
change.
GET /api/settings now masks anthropic_api_key to 'set'/'' and
drops two internal prefixes entirely (ai_rate_limit_*,
_test_*) rather than leaking Worker bookkeeping into the
client; PUT rejects writes to either prefix (a user resetting
their own rate-limit row via the generic settings endpoint
would defeat the point of having one).
Rate limiting (worker/routes/wallet.ts overAiRateLimit): 20
calls/hour/user, a JSON blob in one settings row, checked
before any tokens are spent. Not atomic against a concurrent
request from the same user — accepted for a two-user app where
the goal is capping a runaway UI loop, not defending a
compromised session. This is the CLAUDE.md-flagged "one open
production risk" closed for this endpoint specifically; the
general public-URL rate-limit gap is unchanged.
THE TESTING TRAP, worth remembering for any future
Worker-originated outbound call: Playwright intercepts
requests the BROWSER makes; it has no route into a
Worker-to-third-party fetch, because `wrangler dev` runs that
call from a separate process. worker/lib/anthropic.ts resolves
this by branching on DAYBOOK_TEST (already the flag that gates
worker/routes/test.ts) — under test it reads a canned response
from a settings row instead of calling api.anthropic.com,
stashed by a new POST /test/mock-ai-response. Production never
sets DAYBOOK_TEST, so the mock path is unreachable there. This
is the pattern to reuse, not a one-off — an env-var-configurable
base URL pointing at a second webServer would also have worked
but needed real infra; this needed none.
Model claude-haiku-4-5, max_tokens 2000, temperature 0, per
the doc's §5 cost analysis (~$0.003-0.008/click). Post-
processing is defensive at every step (§4): malformed JSON,
an invented category name, or a merchant Claude wasn't asked
about all degrade to dropping that entry, never a 500 — same
silent-failure contract suggestCategories() already has.
Client: BulkEditDialog's suggestion panel used to be gated on
`suggestionGroups.length > 0`, which meant a selection with
ZERO rule-based suggestions never showed the "N have no
suggestion" line at all — fixed to gate on
`suggestionGroups.length > 0 || noSuggestionCount > 0` so the
Ask AI button (or the no-key Settings link) is reachable even
then.
THE DOC'S §8 OPEN QUESTIONS ARE ALL CLOSED (owner,
2026-08-08) — see docs/archive/ai-bulk-categorize-feature.md §8.
• Worth building? YES. The gap is real and already observed:
  coverage was poor because most merchants had exactly ONE
  previously categorised row, which is why MIN_MATCHES went
  2->1 on 2026-08-07. The owner intends to RAISE that
  threshold back gradually as history builds, which WIDENS
  this gap rather than closing it. No measurement period.
• Whose key? Per user, as built.
• Phase discipline: approved. Nothing in §9.3 was a
  prerequisite — this feature brought its own key storage,
  Settings UI, model choice and prompt. Phase 5a is now
  "partially started" in §14, and the key infrastructure is
  the foundation later 5a items must REUSE, not rebuild.
  Each remaining §9.3 item still needs its own sign-off.

---

## v2.5.0 — dashboard rebuilt around comparison (PRs #106, #107, #108)

What #106 changed: /wallet/dashboard is now a COMPARISON
view — every figure sits next to its baseline. Aggregation
moved into one pure module (modules/wallet/dashboard/
insights.ts) with the panels as thin components.
Two real bugs fixed with it:
• The charts and the summary tiles disagreed about splits.
  Tiles used countableAmount; the cash-flow chart, pie,
  account chart and merchant list used raw t.amount, so a
  split RM100 expense read RM50 in a tile and RM100 in the
  chart directly beneath it. This ALSO closes the open
  question below about TransactionList's day headers —
  everything on the dashboard now goes through one module
  that only ever uses the effective figure. The day headers
  themselves are still unaudited.
• Uncategorised spending was skipped by the pie, so it never
  summed to the expense total and the one bucket worth
  acting on was the only invisible one. Now a real row.
Three traps worth remembering:
• committedSplit needs the TRAILING months to decide what
  recurs, not just the period's rows — handed only the
  period, every merchant appears in exactly one month and
  nothing is ever committed. Hence its separate
  historyTxns argument.
• DO NOT write dark: variants. The #104 token layer mirrors
  accent ramps (50<->950), so bg-amber-50 ALREADY resolves
  to a dark tint; pairing it with dark:bg-amber-950 inverts
  a second time and lands on near-white. Eight of these
  shipped into review before being caught by looking at the
  rendered page — the type checker cannot see it.
• A linear run-rate is meaningless in the first days of a
  month: on day 4 it turned RM2,940 into a RM22,785
  projection and its y-range flattened the real line into
  the axis. Withheld below MIN_PROJECTION_DAYS (7).
Spending by account was DROPPED (a bookkeeping fact, not a
behaviour) and the pie replaced by bars. The proposal's
household/shared summary panel was deliberately NOT built —
it needs group-balance data the dashboard does not otherwise
load, and the Shared nav badge already carries it.

---

## v2.4.0 — dark mode (PRs #104, #105)

PR #104, merged to main 2026-08-05; tag not yet pushed at
the time of writing. New spec 58 (10 tests).
Client-only diff (72 files) — no D1 migration, no server or
Worker change. The default stays Light, so nothing changed
for either user until they picked otherwise in Settings.
See §18 for the token vocabulary and the rules.
The plumbing already existed (darkMode:'class', a tri-state
theme setting, App.tsx toggling the class); what was missing
was every colour. 64 files carried ~1,026 literal light-only
classes and ZERO dark: variants.
Built as a SEMANTIC TOKEN LAYER, not a dark: sweep. One CSS
variable set per theme in src/index.css (generated by
scripts/gen-theme-tokens.mjs, npm run gen:tokens); components
say bg-surface/text-fg-subtle. There are still zero dark:
variants in the codebase and new components need none.
Neutrals (674 replacements, 59 files) were swept to semantic
names because a literal grey step is meaningless once the
scale inverts. Accents were NOT swept — bg-red-50 etc. keep
their class names and are remapped underneath, light values
byte-identical to Tailwind's, dark values the same ramp
MIRRORED (50<->950 ... 500<->500). That is why a -50 tint
chip becomes a -950 tint chip and -600 accent text becomes
-400 with no per-component work.
Tailwind's DEFAULT border and ring-offset colours are literal
greys, so the bare `border` utility (111 uses), `divide-y`
(12) and `ring-offset-*` (3) had to be overridden in the
config too — they would otherwise have stayed light-grey in
dark with nothing in any component to point at.
Deliberate light-mode changes, the only ones: gray-800/600/300
collapse into fg/fg-muted/fg-faint (= 900/700/400). All three
are small contrast INCREASES on a handful of elements.
THE FOUC IS THE REASON FOR THE INLINE SCRIPT in index.html.
The preference lives on the server and is not readable until
after the session check and /settings, so a dark-themed app
flashed full white on EVERY load. src/lib/theme.ts mirrors it
to localStorage and the inline script replays it pre-paint.
Spec 58 blocks the JS bundle to prove it: asserting after
hydration would pass on the store's localStorage seed alone,
which lands a frame too late — after the white paint.
Recharts takes colours as PROPS, so grids/axes/tooltips
cannot go through CSS; useChartTheme() reads resolvedTheme
(new in app.store — 'system' already collapsed). Recharts'
default white tooltip card was unreadable on a dark canvas.
Toasts/tooltips are surface-inverted: they invert in BOTH
themes, so they read as chrome rather than as another card.
ARIA-LABEL COLLISION, worth remembering: getByLabel()
matches SUBSTRINGS, so a new control's accessible name can
silently capture unrelated specs' lookups anywhere in the
suite. ThemeToggle first shipped as "Switch to dark theme",
which made getByLabel('To') — the date-range inputs in spec
03 — AND getByLabel('Theme') in spec 11 resolve to three
elements. Fixed in the APP, not by patching specs: the
button is now a proper toggle (aria-label "Dark theme" +
aria-pressed), checked against every getByLabel string in
e2e/ so it collides with nothing but 'Theme', which spec 11
and 58 pin with { exact: true }. Name new controls after
what they control, not as a sentence.
Also: AppShell renders both the mobile and desktop bars, so
the toggle is in the DOM twice — specs must match
visible=true, not .first().
Default stays 'light' — nothing changes for the 2 live users
until they choose otherwise. NO MIGRATION: the settings key
already accepted 'dark'.
manifest.json background_color STAYS #ffffff — decided
2026-08-05, do not "fix" it again. The manifest spec gives
background_color a single colour with no media-query form,
and the OS caches the manifest at install time, so unlike
<meta name="theme-color"> (which index.html already swaps
pre-paint) it CANNOT follow the theme. The only choice is
which single colour to commit to, and #ffffff matches the
default Light theme that both users are on. A dark-theme
user gets a brief white splash; the alternative is a dark
splash in front of a white app for everyone else.

---

## v2.3.0 — bulk categories + tags (PR #102)

PR #102, merged and released 2026-08-03. New spec 57 (13
tests).
Select mode gains "Categorise N" alongside Split/Delete:
one dialog sets a category and/or changes tags across the
whole selection.
POST /transactions/bulk-update {ids, categoryId?, tags?}
where tags is {mode: add|replace|remove, values}. ONE
batch() for the whole selection — deliberately NOT a loop
over PATCH /transactions/:id, which is ~130 lines of
split-rescaling and a per-row permission lookup, i.e. 300
sequential D1 round trips for 300 rows (the S2 N+1 shape).
Category and tags cannot change an amount, so none of the
rescale machinery applies.
Permission resolved with ONE writableAccountIds() call,
not canWriteAccount() per row; updates stay scoped to the
ORIGINAL owner's user_id so a co-member editing a
shared-account row does not take ownership of it.
TRANSFERS ARE SKIPPED, NOT REJECTED (§9.2: they carry
neither field). A selection dragged down a list will often
contain one, and failing the whole request over it would
make the feature unusable — the response reports
{updated, skippedTransfers} and the dialog says so up
front rather than letting the count come back short with
no explanation.
'replace' with an empty list is how you clear tags; add/
remove of nothing is rejected as an unintended no-op. The
dialog only treats an empty replace as "clear" once the
user has actually touched the tag controls, so opening it
to change a category cannot wipe tags.
The dialog is MOUNTED ONLY WHILE OPEN, so its fields reset
by unmounting rather than through a state-resetting effect
(which react-hooks/set-state-in-effect flags as an error,
not a warning).

---

## v2.2.0 — settling now nets (PRs #96, #97, #98)

Settling reads BOTH directions between two people,
cancels min(each way) and moves only the difference.
Kakon owed RM30 and owing RM15 is one payment of RM15
clearing both claims; it used to take RM45 of cash and
then refuse everything, because the "no outstanding
balance" guard fired the moment the net hit zero while
both claims sat half-open.
A netted debt books like a cash settlement minus the
money: a categorised expense flagged is_non_cash, which
counts as spending everywhere EXCEPT the account balance.
Booking it nowhere was the trap — it deleted RM30 of real
household spending from both sets of books.
Also shipped: a person card shows BOTH directions with a
toggle (the smaller direction's claims were previously
unreachable — no row, no agree, no reject); the payer can
withdraw a split they made; the settlement undo window is
a week rather than the calendar day; the Transactions
summary reports what you bore rather than the ledger
gross; and settlement legs no longer inherit another
user's category id (per-user categories meant the payment
landed in a category its owner does not have).

---

## v2.2.0 — three reported bugs fixed (PR #101)

PR #101, merged and deployed 2026-08-02 (version
87d64a7e). New spec 56; 539/539 e2e green. No migration.
1. NET WORTH COUNTED OTHER PEOPLE'S MONEY. GET /api/accounts
   returns own + shared-in accounts, and both banners summed
   the whole array — so a co-member's account read straight
   into the viewer's total. Reproduced with two real users:
   RM100 of own money displayed as RM10,099 across "2
   accounts". Two call sites, two different code paths
   (AccountsPage useMemo, WalletPage loadNetWorth + its
   effect); both now sum ownAccounts. Shared cards still
   render with their real balance — only the TOTAL is
   yours alone, and the "across N accounts" caption counts
   the same set the figure was summed over.
   The underlying per-account balance arithmetic was
   verified correct and was never the bug.
2. Day headers gained the weekday ('EEE, dd MMM yyyy').
3. Categories could not be added in practice: the manager
   existed and worked, but its ONLY entry point was a
   "Manage categories…" option inside the Category filter
   dropdown, inside the collapsed filter panel. Added a
   Categories button to the Transactions toolbar; same
   modal, no new component.
Also fixed while verifying: the batched /accounts/balances
query filtered is_non_cash = 0 on three of its four arms
but not the transfer-IN leg, while /accounts/:id/balance
filters all four. Equivalent only because nothing writes a
non-cash transfer today (settlement legs are income or
expense) — the two routes are documented as needing to
agree, so the first such row would have split them.

---

## v2.1.0 — shared review flow R1–R3 (PR #95)

PR #95, merged and deployed 2026-08-02.
docs/archive/shared-review-implementation-plan.md. 500/500 e2e under
CI settings; schema-diff clean at 28 objects.
R1 One SplitList + person-first SplitsSection replace the
   three renderers that drew the same claims three ways
   (ClaimsToReview and BalanceBreakdown are deleted).
   Lifecycle tabs over a DERIVED claim_state: the raw
   status column cannot drive them, because a claimed but
   unconfirmed split deliberately stays 'pending'
   (settlements.ts:262), so grouping on it shows a paid
   claim as untouched and invites paying it twice. Split
   notes are now captured as well as shown — the column
   and the API always had one, but no dialog ever wrote it.
   Rows deep-link to their transaction (?txn=, ringed and
   scrolled to), carrying view=all&range=all so an older
   claim does not land on an empty list.
R2 The 'approved' state (migration 0011, mirrored to
   server/migrations/0010). Agreeing empties the review
   queue and clears the nav badge WITHOUT moving a single
   figure — approval is an acknowledgement, not a gate, so
   a recipient cannot zero a creditor's books by not
   clicking. Balances gained agreed/unreviewed subtotals.
   TWELVE 'pending' literals in the settlement guards
   widened or retargeted; a thirteenth was deleted as dead.
   The trap was the debtor-side CAS probe, which wrote
   status='pending' as a supposed no-op — true only while
   pending was the sole payable state. With approved
   payable too it silently demoted an agreed claim back
   into the review queue on every payment recorded against
   it. It now assigns settled_amount to itself.
   D-1 paying implies agreeing: every post-settlement and
   rollback resting state is 'approved', which closes the
   partial-settlement bug (a part-paid claim reappeared
   looking untouched) and means undo needs no memory of the
   prior status.
R3 Bulk agree (not bulk reject — the reason is the useful
   half). POST /settlements/preview shows what an amount
   will clear, sharing ONE query and ONE allocation
   function with the commit path so the preview cannot
   drift from what actually happens. Rejected claims show
   who rejected them and why, with Re-split — the reason
   was previously collected, stored, and rendered nowhere.
Four bugs the tests caught, all recorded in the plan §5a:
the "All settled up" message became unreachable; acting on
a claim reset your tab (revision was in the React key, so
the section remounted); a cleared balance defaulted to the
wrong direction and rendered the payer's section empty; and
the note needed capturing before it could be shown.

---

## v2.0.0 — split → settlement review flow (W1–W6)

docs/archive/split-settlement-plan.md, all six waves merged.
W1 "All" includes transactions split with you; filter-aware
   empty state.
W2 Money semantics: the payer carries the full amount until
   a split is settled, then their expense drops by the
   settled amount. The creditor's incoming leg is
   balance-only; the debtor's payment is a normal expense.
   The asymmetry is load-bearing — see §3 of the plan.
W3 The recipient can reject a claim, with a reason. Shared
   page gains a review queue; the nav gains a count badge.
W4 Two-step settlement: the debtor records a payment, the
   creditor confirms receipt into an account THEY choose.
   This removed the dead end where the creditor's leg could
   only be booked if they had shared a writable account in
   advance — nobody ever had, so half of every settlement
   was silently dropped.
W5 A balance opens into the transactions behind it, both
   directions, starting at All time.
W6 Tagging deploys: full suite -> apply D1 migrations ->
   deploy Worker -> smoke test -> publish release. The Mac
   tarball is no longer built (Mac retired as a deployment
   target); server/ stays only as the schema reference that
   scripts/schema-diff.mjs gates CI against.

---

## Phase 6 — Cloudflare Workers + D1 migration

The largest single piece of work in the project: 156 `.prepare()` sites, 2,905
server lines and 51 e2e specs ported from Express + SQLite to Hono + D1, plus
the atomicity redesign D1 forced (no interactive transactions).

found; S3 downgraded to low risk. See
docs/archive/option-2-spike-findings.md.
Phase 1 (Scaffold) — IMPLEMENTED, IN REVIEW (2026-07-27).
PR feat/workers-scaffold: wrangler.toml (D1 + [assets] SPA
fallback + run_worker_first=/api/*), Hono app in worker/ with
request logging + {error} 404/500 handlers mirroring
server/index.ts, health route ported, worker tsconfig, CI
typecheck:worker + `wrangler deploy --dry-run` gate.
D1 database `daybook` created in APAC (id fdc50631-…) — empty;
schema lands in Phase 2.
Verified locally against `wrangler dev`: /api/health 200
{db:true}, SPA root 200, deep link /wallet/accounts falls back
to index.html, unmatched /api/* returns {"error":"not found"}
404, and the built SPA boots in-browser and reaches the Worker
on one origin. Client tsc + typecheck:worker clean.
DEPLOYED 2026-07-27 (owner-approved) to
https://daybook.moascode.workers.dev — verified live: health
200 {db:true}, SPA root, deep-link fallback, {error} 404.
⚠️ That URL is PUBLIC. It is currently an empty shell (no auth
routes, no data) and must not receive real data until the
Phase 3/4 hardening lands.
Phase 2 (Data layer) — IMPLEMENTED, IN REVIEW (2026-07-27).
PR feat/d1-migrations-and-data: all 9 migrations ported to
worker/migrations/ and applied to BOTH local and remote D1;
worker/lib.ts + worker/seed.ts ported to async; four scripts
(schema-diff, export-to-d1, verify-import, analyse-users).
Migrations are RENUMBERED — server/ has two files numbered
0003 and wrangler rejects duplicates; relative order is
preserved and the mapping is in worker/migrations/README.md.
Verified: schema-diff clean vs local AND remote D1 (27
objects); full round trip of real data into a clean local D1
— 174 rows across 18 tables, row counts match and
`PRAGMA foreign_key_check` empty; all 4 typechecks + lint
clean; e2e smoke 53/53. CI now gates on schema parity.
⚠️ FINDING: the production DB holds 277 users — 273 are
`e2e_*` accounts created 2026-05-31 when the e2e suite was
run against production. Only kakon/tumpa/user-a/user-b are
human. Owner decided (2026-07-27) to migrate ONLY the real
users; `--users kakon,tumpa` cuts the export from 5,828 rows
to 174. The e2e residue is NOT to be carried to D1.
Phase 3 (Auth + sessions) — IMPLEMENTED, IN REVIEW
(2026-07-27). PR feat/workers-auth: PBKDF2-HMAC-SHA256 via
Web Crypto at 50,000 iterations (S1's safe operating point),
D1-backed sessions with an HMAC-signed cookie (NOT JWTs —
logout must stay instant), session regeneration on login,
DAYBOOK_ALLOW_SIGNUP gate, MIN_PASSWORD 12, Hono
secureHeaders. NOT DEPLOYED — production still runs the
Phase 1 shell, so none of this auth code is live yet.
Hash format is `pbkdf2$<iters>$<salt>$<hash>` — self-
describing, so raising the iteration count later (e.g. on
Workers Paid) is a one-line change with transparent rehash
on next login, no reset and no migration.
Verified against `wrangler dev`: 13-step auth flow (401 →
signup → me → logout → 401), uniform 401 for both bad
password and unknown user, case-insensitive usernames, 15
categories + 3 settings seeded per user, a NEW sid minted
per login, cookie HttpOnly+Secure+SameSite=Lax, all 4
security headers present, signup 403 under the production
config, and a 500 (not a forgeable session) when
SESSION_SECRET is absent.
Owner decisions recorded 2026-07-27: M4 = Workers Free;
M6 = start with "Welcome@daybook28", rotate later to a 24+
char generated password. The KDF/entropy coupling was
raised and the owner accepted it knowingly — the residual
risk is the window before rotation, on a public URL.
Phase 4 (Route port) — IN PROGRESS.
• Increment 1 MERGED (PR #69): settings.ts (2 .prepare())
  + tasks.ts (6).
• Increment 2 MERGED (PR #71): groups.ts (31) + async
  port of lib/sharing.ts.
• Increment 3 MERGED (PR #72): settlements.ts (21) WITH
  its Phase 5 atomicity work.
• Increment 4 MERGED (PR #73): wallet.ts PART A
  (accounts, balances, account shares, categories, tags).
• Increment 5 IN REVIEW: PR
  feat/workers-routes-wallet-budgets — wallet.ts PART C
  (budgets, recurring transactions, goals). The recurring
  processor is the plan's "medium" atomicity site
  (wallet.ts:1313) and converts safely to ONE batch()
  because its loop performs NO reads — every write derives
  from the rule row already in hand plus advanceDate(),
  which is pure. /recurring-transactions/:id/post also
  batches insert+advance: doing one without the other
  yields a duplicate or a skipped occurrence.
wallet.ts is split three ways by concern, not line count:
  A accounts/shares/categories/tags — NO db.transaction()
  B transactions — list/export/import/CRUD/link-transfer/
    splits; 4 db.transaction() sites AND the S2 import N+1
  C budgets/recurring/goals — 1 db.transaction()
• Increment 6: wallet.ts PART B (transactions) — list,
  export, check-duplicates, import, CRUD, link-transfer,
  splits, bulk splits, splits/status.
PHASE 4 COMPLETE — all 156 .prepare() sites ported.
PHASE 5 COMPLETE with it: every db.transaction() site is
converted. CSV import, link-transfer, replace-splits, bulk
splits and recurring-process are batch(); settlements:104
got compare-and-swap + compensating rollback (PR #72).
THREE N+1 PATTERNS FIXED (S2 found the first; the other
two were found by reading the loops during the port):
  1. import: canWriteAccount/ownsAllRefs per row →
     writableAccountIds()/ownedIdSet() read once. 300 rows
     now import in ONE batch.
  2. bulk splits: coGroupUserIds() per transaction → once
     (owner-only check already proved the set is identical).
  3. bulk splits: hasSettledShare() per transaction → one
     set-based query for the whole batch.
KNOWN PRE-EXISTING BUG (not introduced by the port, NOT
fixed here): ISO date validation accepts impossible
calendar dates. `Date.parse('2026-04-31')` does not return
NaN — V8 rolls the day over — so Feb 30 / Apr 31 pass both
transactionInputError (server wallet.ts:356) and
isoDateError (:1206). Flagged for a separate fix in BOTH
backends; only an out-of-range MONTH is currently caught.
Part A note: GET /accounts/:id/balance ran FOUR separate
sum queries via a named-@id helper; now one query with
four conditional sums (same arithmetic, 1 round trip
instead of 4). Verified equal to the batched
/accounts/balances route, which is the reason that
equivalence is asserted explicitly in the test.
SETTLEMENT CONCURRENCY DESIGN (the plan's "hard" site):
POST /settlements hoists every read, computes the whole
write set in JS, then issues ONE batch() whose share
updates are compare-and-swap guarded on the exact
settled_amount that was read
(WHERE id=? AND settled_at IS NULL AND settled_amount=?).
batch() is atomic but a CAS matching 0 rows is a
SUCCESSFUL statement, so meta.changes is inspected
afterwards; if any guard lost a race the settlement,
ledger legs and split lines are removed by a compensating
batch (restoring only shares still holding OUR value) and
the caller gets 409. Verified by fault injection.
TIMEZONE FIX (worker/lib.ts): the Worker clock is always
UTC, so porting todayStr() literally would stamp
server-dated rows with YESTERDAY between 00:00-08:00 MYT.
todayStr() is now pinned to Asia/Kuala_Lumpur via Intl,
preserving B-11's stated intent. businessDateOf() converts
a stored UTC datetime('now') for comparison — this also
fixes a PRE-EXISTING Mac bug where the same-day undo check
compared a UTC date against a local date and silently
refused valid undos for the first 8 hours of each day.
Two atomicity fixes landed early in increment 2 because
the bug was created by the port itself: POST /groups and
POST /invites/:id/accept each ran two independent
statements server-side; a failure between them left a
group with no owner (unreachable AND undeletable, since
every guard is isGroupOwner) or an accepted invite with
no membership (user stranded, invite gone from inbox).
Both are now batch(). worker/lib.ts newId() exists
because batch() cannot feed one statement's RETURNING
into the next.
Verified: 26-step groups suite against `wrangler dev` —
CRUD, owner-vs-member permissions, full invite lifecycle
(send/self/dup/unknown/outsider/accept), last-owner
guard, balances, co-member visibility, and that the
literal /groups/members route is not captured by
/groups/:id. Outsiders get 404 (not 403) so group
existence is not leaked.
Protected routes hang off a dedicated `protectedApi`
sub-app with requireAuth applied to '*', rather than
relying on registration order the way server/index.ts:66
does — mounting a router one line too high would otherwise
leave it unauthenticated silently.
Verified against `wrangler dev`: 15-step CRUD pass
(unauth 401, seeded settings, upsert, task create/patch/
delete, FK cascade to children, 404 on unknown id,
sort_order ordering, templates) PLUS a 6-step cross-user
isolation check — a second user sees [], gets 404 on
PATCH of another's task, and cannot delete it; per-user
settings stay separate.
Note: DELETE returns 204 even when it matches 0 rows
(user_id scoping means another user's delete is a no-op).
Identical to the Express behaviour — preserved, not a
regression.

── Previous phase ──
CSV transfer linking — MERGED (PRs #60, #61).

---

## Phase 6 — the CI/CD unblock

The owner added CLOUDFLARE_API_TOKEN and
CLOUDFLARE_ACCOUNT_ID on 2026-07-31, so release.yml runs
end to end. v2.2.0 was the first tag-triggered deploy —
no manual steps. Note a local `wrangler … --remote` still
fails from the owner's Mac (account not authorised); only
CI holds a token, so verify remote D1 from the release
log rather than the command line.
(docs/archive/option-2-workers-d1-plan.md). Owner chose Option 2 on
2026-07-27 over the spike doc's ambivalent §6.

---

## E2E: putting the suite on one clock

The suite failed on a SCHEDULE rather than on a change: for
the eight hours a day when the UTC date and the Malaysian
date differ, rows the Worker stamped "today" (todayStr(),
pinned to Asia/Kuala_Lumpur per B-11) landed outside the
month the client was showing. Specs were split between two
incompatible conventions — toISOString() gives the UTC
date, local date parts give the host's — so there was NO
timezone at which the whole suite was green inside that
window; fixing one convention broke the other.
playwright.config.ts now pins the browser AND the test
process to the business timezone (the TZ assignment must
precede the imports — Node caches the zone on first use),
with businessToday()/businessDatePlus() in e2e/helpers.ts.
Specs 03 and 37 were patched for this one at a time before;
this addresses the cause. Also de-bombed 32-wallet-error-
toasts, which hardcoded nextDueDate '2026-08-01' and began
failing when that day arrived.

---

## Phase 5 — CSV transfer linking (PRs #60, #61)

(CSV):          CSV transfer linking — IMPLEMENTED, IN REVIEW (2026-07-26).
Built as the planned 2-PR sequence:
• PR #60 feat/csv-transfer-import (Items 1+3): review-step
  rows can import as Transfer→destination account; edit-form
  hint on imported rows. New spec 49; also fixed
  TZ-dependent month-bound assertions in spec 03 (failed on
  UTC+ machines, pre-existing).
• PR #61 feat/transfer-linking (Items 4+2, STACKED on #60 —
  merge #60 first): migration 0008 absorbed_import_hashes,
  check-duplicates matches absorbed hashes, POST
  /transactions/:id/link-transfer merge endpoint,
  LinkTransferDialog picker (±5 days, ranked by date
  proximity), help-guide "Credit Cards & Transfers" section.
  New specs 50 + 51.
Verified per PR: tsc, typecheck:server, lint clean; affected
e2e (02, 03, 04, 42, 48, 49, 50, 51) — 114/114.

---

## Phases 4, 5b, 5c — home network, sharing, wallet UX

(history):      Phase 4 (home network backend) shipped v1.0.
Phase 5b (household sharing) shipped v1.0.1.
Phase 5b extension: transaction quick-share (PR #27) MERGED
2026-07-05 — one-click single-recipient share alongside the
split flow, plus q free-text filter plumbing and filtered
server export route.
Phase 5c (wallet UX improvements) — COMPLETE (v1.0.1).
Implementation sequenced into 5 wave PRs: see
docs/archive/phase-5c-implementation-plan.md (approved 2026-07-05).
Backlog detail: docs/archive/phase-5c-wallet-ux.md (statuses updated:
B1 partial, B5 done, C4 partial, C7 obsolete).
Wave 1 (B1 search input UI, B2 save-&-add-another, C4
server-side filtered export, B12 caption reword) MERGED
(PR #29, 2026-07-18).
Wave 2 (B3 modal max-height/scroll, B4 accessible
rows/cards, B6 always-visible card actions, B7 responsive
dashboard grids, B11 ≥40px touch targets, C11 sidebar
scroll region) MERGED (PR #30, 2026-07-18).
Wave 3 (C1 batched GET /api/accounts/balances + client
switch off the per-account fan-out, C2 transaction/budget/
goal input validation with 400 {error}, C12 Express error
middleware + request logging, C8 current-month-bounded
budgets load) MERGED (PR #31, 2026-07-18).
Wave 4 (B8 "Total Net Worth" label unification, B9
`positive` money-colour token aliasing the brand green,
B10 type badge + category chip on recurring rule cards,
C10 formatAxisMYR axis helper — plain ringgit <10k,
C13 role="img" aria data summaries on Dashboard/Reports
charts + explicit "+" glyph on positive Net figures)
MERGED (PR #32, 2026-07-18). No new spec file: new blocks
in 05-wallet-dashboard + 14-wallet-recurring; label/class
assertions updated in specs 03, 25-splits,
25-wallet-intuitiveness, 27 (specs 10/26/31 assert the
Accounts page and needed no change).
Verified: tsc, typecheck:server, lint clean; affected e2e
specs (03, 05, 10, 14, 25-splits, 25-intuitiveness, 26,
27, 31, 06-uat) all pass — 125/125.
Wave 5 (C5 useCrudModal + ConfirmDeleteModal adopted in
Budgets/Goals/Recurring, C3 error toasts surfacing C12's
{error} message via a fixed api.ts that now parses the
{error} body, C6 dead-code sweep in useWallet — wired
getMonthlySpending into BudgetsPage, deleted the unused
processRecurringTransactions wrapper) MERGED (PR #33,
2026-07-19). New spec e2e/32-wallet-error-toasts (4/4).
Verified: tsc, typecheck:server, lint clean; affected e2e
specs (02, 03, 13, 14, 16, 28, 29, 32) all pass — 126/126.
This was the final wave of the Phase 5c plan — all 5 waves
(PRs #29–#33) are now merged. Phase 5c is COMPLETE.

### Phase 4 summary

  - Session-based multi-user auth (bcrypt + express-session)
  - Per-user data isolation (all queries scoped by user_id)
  - REST API for all entities (tasks, accounts, transactions, settings, etc.)
  - Capistrano-style releases with versioned artifacts + rollback
  - File-based migrations (additive only, applied in order)
  - 22 merged PRs from initial Phase 4 scaffold to Phase 5b completion

### Phase 5b detail

Last completed: - CSV transfer import + twin-linking implemented (PRs #60 + #61,
  awaiting owner merge — #61 is stacked on #60).
- Phase 5b fully implemented and merged (PR #18 + follow-ups):
    • Household groups: users can create groups and invite members
      by username with optional role assignment.
    • Shared accounts: accounts visible to group members with
      optional write access per group (read-only by default).
    • Transaction splits: divide expenses across group members with
      automatic share tracking, proportional rescaling on amount edits,
      and optional notes per share.
    • Settlements: create real ledger transfers to settle balances
      between two users, with undo capability via settlement history.
    • Data isolation: non-members cannot see shared accounts or splits;
      members have visibility scoped to their group memberships only.
    • Wave 1 & 2 fixes: accessibility improvements, UI consistency,
      corner cases (over-settlement, balance precision, etc.).
    • e2e: 30 Playwright test files covering all sharing features
      (households, shared accounts, splits, settlements); all pass.
    • Migrations: 0003_sharing.sql + 0004_settlement_share_lines.sql
      applied; schema_migrations table tracks applied files.
    • Verified: client build green, typecheck:server green, 30/30 e2e pass.

### Deferred items cleared, 2026-07-25 (CD-05⁺, U-16, CD-20)

docs/archive/deferred-items-plan.md are now DONE on branch
claude/deferred-items-cd-05-u-16-cd-20-* (one PR):
• CD-05⁺ — internal Split identifier rename. Migration
  0007_rename_transaction_shares.sql renames the tables
  transaction_shares→transaction_splits and
  settlement_share_lines→settlement_split_lines (lossless
  ALTER TABLE … RENAME TO). Routes → /transactions/:id/split,
  /:id/splits, /splits, /splits/status; field hasShares→
  hasSplits; dialogs ShareDialog→SplitDialog,
  BulkShareDialog→BulkSplitDialog (+ testids). account_shares
  intentionally untouched.
• U-16 — first-run onboarding, option (a): dismissible
  WelcomeCard on each empty module (Tasks/Wallet/Sharing),
  gated on per-user onboarding_dismissed_* settings loaded at
  boot. New spec 47-onboarding.
• CD-20 — Tasks bulk-select/bulk-delete parity: "Select" mode
  with per-node checkboxes (parent implies subtree) + bulk
  delete via undo-toast (snapshot restore). New spec
  46-task-bulk-select.
Verified: client tsc, typecheck:server, lint all clean;
affected e2e (01, 27, 33, 34, 35, 36, 39, 40, 41, 42, 43,
46, 47) all pass — 92/92.

---

## Superseded: the Phase 6 options analysis

Kept because the rejected options and *why* they were rejected is the part that
saves the next person the work. Owner chose Option 2 (Cloudflare Workers + D1)
on 2026-07-27.

Phase 6 (online access): PLANNED 2026-07-26 —
docs/archive/phase-6-online-plan.md. Owner constraints: 2 active
users, target $0/mo, and ANY-DEVICE access required (this
last one rules out a private Tailscale tailnet, so all
surviving options are publicly reachable and the full
blocker list is mandatory under every one).
Shortlist of 3, prices verified against vendor pages:
• Opt 1 Tailscale Funnel + Caddy basic-auth — $0/mo,
  ~8-10h, no app rewrite, stays on the Mac.
• Opt 2 CF Pages+Workers+D1 — $0/mo, no domain, no Mac
  dependency, BUT ~3-5 WEEKS: measured 156 .prepare()
  sites, 2,905 server lines, 51 e2e specs — and D1 has NO
  interactive transactions, while the code uses
  db.transaction() in 11 places (6 wallet, 3 settlements),
  i.e. exactly the money paths. That is a redesign, not a
  port, and is the single biggest cost driver.
• Opt 3 CF Tunnel + domain — ~$1/mo (~$12/yr, domain is
  the only line item), ~8-10h, no app rewrite, and
  Cloudflare Access gives per-user email OTP + revocation
  and rejects floods at the edge rather than after they
  cross the home connection.
RECOMMENDED: Opt 3 (Opt 1 is the hard-$0 fallback; same
effort, ~$12/yr and a real identity gate is the
difference). Opt 2 is the right destination if Mac uptime
ever becomes the actual complaint — nothing done now is
wasted.
DROPPED: Fly.io (~$5-7/mo; Opt 2 gets independence for $0),
Render (free tier has no persistent disk), AWS (free tier
now credit-based, account CLOSES at 6 months), Azure (free
12 months only) — and both big clouds' always-free tiers
are serverless with network-attached storage, which SQLite
must not use (WAL + NFS/SMB locking = corruption risk).
Supabase+Vercel (~$25/mo, largest rewrite; Vercel cannot
host the current server at all) — recommend striking from
§14.
Chief blocker under all paths: the hardcoded
`secure: false` session cookie, which MUST ship together
with app.set('trust proxy', N) or login silently sets no
cookie at all. N=1 for Opt 3, N=2 for Opt 1 (tailscaled +
Caddy). Also found: auth.ts:50 returns 409 "username
already taken" = user-enumeration oracle, closed by
disabling signup.
Deps: helmet + express-rate-limit approved by owner (add to
§4 when PR1 lands).
Sequencing: PR1 hardening + PR2 offsite backups to
Cloudflare R2 (10GB free, zero egress; fixes backups living
on the same disk as the DB) are both path-independent and
unblocked → PR3 access path. PR2 is the highest-value item.

## AI-assisted merchant name resolution, PR #136 (2026-08-25)

> Session label was "R4" at the time — do not confuse with `docs/roadmap/design-adoption/README.md`'s
> R4 (Tasks schema bump), a same-named but unrelated release in the v2
> design-adoption plan. This work is on the older docs/archive/flow-plan.md track
> (PR #112's follow-up), not the v2 roadmap.

Completed the follow-up to PR #112: a resolution ladder for CSV-import
merchant names, per docs/archive/flow-plan.md. Regex guess -> `merchant_corrections`
cache -> the user's own transaction history (case-insensitive) -> AI on the
raw narrative -> memoize. New table `merchant_corrections`
(`server/migrations/0012_*.sql` / `worker/migrations/0013_*.sql`, byte-
identical). `POST /merchants/resolve` (new) serves CSV import; `POST
/merchants/canonicalize` (bulk cleanup) now runs the same shared ladder
helper and returns a `source` per row. Separate rate-limit bucket
(`ai_rate_limit_merchant`) so a large import can't spend the bulk-
categorisation budget. Client: `CsvImport.tsx` calls the ladder after
`buildImportRows` and before category suggestion (order is load-bearing —
suggestion groups by the final name); an unresolved row keeps its regex guess
and is marked in `CsvReviewTable.tsx`, with a toast naming the count/reason.
New spec `e2e/64-merchant-ai-resolve.spec.ts` (server contract + one UI-flow
case); extended `e2e/62-canonicalize-merchants.spec.ts` with an AI-resolves
case. Regression set (45, 49, 51, 60, 61, 62, 63) green; `schema-diff.mjs`
and the migration-pair diff both clean.

---

## 2026-09-16 — Docs restructure (PRs #201–#206)

Verified every doc against the code before touching it; most of the mess was
drift, not disorder. `docs/v1|v2|v3` (which were never versions) became
`guides/ reference/ backlog/ archive/`. CLAUDE.md went 1,958 → 529 lines by
splitting rules from reference. Three non-functional skills removed (`cavecrew`,
`caveman-stats`, `feature-flow`); `intake` and `daybook-flow` added, plus
`scripts/flow-checks.sh`. Old proposals and the design-adoption roadmap became
10 epics / 54 items in `docs/backlog/`, each epic folder owning its items and
design doc. ~45 "todo" items in two consistency plans turned out to have shipped.
Recovered `apple-wallet-capture-plan.md` from an unmerged branch. New CI gates:
`check:doc-links`, `check:backlog`.

---

## 2026-09-21 — EP-07 Tasks depth, shipped as v3.13.0 (PRs #223–#230)

Ran the whole EP-07 backlog in one autonomous stretch: FEAT-028 (recurrence),
FEAT-029 (Habits), FEAT-030 (Completed analytics), FEAT-032 (Wallet chips),
then five owner-reported gap items — BUG-005 (quick-add "Task" no-op),
BUG-006 + FEAT-052 (inline due-date/content editing on every non-outliner
task row), FEAT-051 + FEAT-053 (list picker + list creation) — merging each
PR to `main` before starting the next to avoid cross-branch drift. Manual
browser verification, required before every PR, caught two real bugs before
they shipped: FEAT-030's `completedAt`/`createdAt` timezone-skew day-math
(one stamped business-timezone, the other raw UTC — compared naively they
produced a fictitious sub-day average), and FEAT-052's stale-prop revert,
where a saved edit visually reverted the instant a row left edit mode because
one of `TaskListRow`'s four consumer pages hadn't been wired to sync its own
copy of the task back from the save.

Before tagging the release, a first full-diff review against `v3.12.2..main`
(the first review of this stretch's *cumulative* diff — each PR up to then
had gone straight from implement/verify to PR) caught two more,
neither visible from any single PR: Wallet chips never rendered on an
ordinary page visit, because the data they resolve from only loaded inside
the "Link to Wallet…" dialog's `onSelect`; and `POST /tasks/recurring/process`
silently dropped `wallet_ref` and `assignee_id` when materializing a
completed recurring task's next occurrence, so a recurring bill's Wallet
link — or a recurring chore's assignment — vanished every cycle. Both fixed
in PR #230, along with three lower-severity findings from the same pass
(a habit's current streak reading 0 all day until ticked; `POST /tasks`
skipping validation `PATCH /tasks/:id` already had; undo-restore dropping a
deleted task's list/priority/due time/assignee). Shipped as **v3.13.0**.

## 2026-10-12 — FEAT-024 + EP-04, shipped as v3.15.0 (PRs #254–#260)

- **BUG-002** (#254): dates are validated by round-trip, so Feb 30 / Apr 31 are rejected instead of silently relocated.
- **BUG-003** (#255): audited — day headers already used `countableAmount` since v2.0.0; a regression spec now pins it. Settling on the *same* day as the expense cannot catch the bug (the two errors cancel), so the spec settles on a later day.
- **FEAT-024** (#256 algorithm, #257 plan card, #260 three-way settlement): the minimum-transfer plan, and chains where A pays C to clear A→B and B→C. Every party confirms. Additive migration `0028_settlement_chains`. Review before PR found and fixed four concurrency bugs (reject vs final confirm, resurrection on compensation, concurrent-confirm deadlock, over-settlement via the legacy share-settle route).
- **CI** (#258, #259): `main` had been red since #252 — a Today-page refetch race that dropped a new task's date, a spec that failed every Sunday, and a dashboard spec that counted cards before they rendered.
- `v3.14.0` had been tagged and deployed on 2026-09-22 but was missing from the release table and from CLAUDE.md §8; both reconciled here.
- Follow-ups: the nav claim badge doesn't count chains awaiting the viewer; bilateral `/settlements/:id/confirm` shares the over-settlement gap (filed as a separate task).

## 2026-10-12 — Tasks fixes + All tasks redesign, shipped as v3.16.0 (PRs #261–#262)

- **#261**, three owner-reported bugs. Quick add → Task now opens the New task modal (BUG-005's composer focus still read as "nothing happened"). Every assignee picker offers "Me" via `useAssignees()`, because `/groups/members` excludes the caller. Upcoming's "Waiting for a date" rows can be dragged onto a day; collision detection moved off `closestCenter`, which always picks *some* column.
- **#262**, `/tasks/all` rebuilt to `proposal-v2/tasks-all.html`, with every control live: Open/Done/All, Group by list, a sort menu, Load more (25 rows), the mockup row (`AllTasksRow.tsx`, actions in a kebab), and the Completion and "Where tasks go to die" cards as hand-drawn SVG. The age card's Review applies an "Older than three months" filter. `TaskListRow` now serves only Assigned to me and list detail.
- The deploy took three attempts of release run 38251648743. Wrangler's Deploy step hit Cloudflare API errors twice: a malformed 200 on `…/deployments`, then a 504 on `…/secrets`, during a Cloudflare partial outage. Each time production stayed on v3.15.0. `gh run rerun` with no re-tag was enough.
- Lesson: `npx tsc --noEmit -p .` checks nothing here. The root `tsconfig.json` is references-only, so use `tsc -b`.

## 2026-10-15 — Tasks production pass, shipped as v3.17.0 (PR #265)

- Eight read-only agents audited every Tasks page against `docs/reference/proposal-v2/`, then six workstreams fixed them in parallel worktrees and merged into one integration branch.
- **Every task row** now uses the mockup's fixed-column grid (`.task--cols`) via shared helpers in `src/modules/tasks/taskRowFormat.ts`. Row actions moved into one ⋯ menu.
- **Bugs fixed:**
  - A list's Outline showed every task.
  - Undated subtasks leaked into the flat views.
  - PATCH and reschedule were owner-only while complete and delete weren't; one `canActOnTask()` predicate now covers all four.
  - Habits counted the days before a habit was created and an unticked today as misses.
  - Upcoming's "Hard deadlines" counted everything, and its Balance card suggested past days.
  - Task age used the UTC date.
- **Process lessons:**
  - Agent worktrees are created from `main`, not from the session's current branch. A shared base branch has to be merged into each one explicitly.
  - Agents running in parallel must not run Playwright, because they share port 5173.
  - The CI "empty `[WebServer] ERROR`" crash is the server process being killed (the uploaded wrangler log just stops). The upload path was fixed in #265 to include `/github/home`; the out-of-memory root cause is filed as a follow-up.

## 2026-10-15 — Tasks sign-off items, shipped as v3.18.0 (PRs #267–#273)

- The five items left out of v3.17.0 for owner sign-off, one PR and one e2e spec each:
  - **#268 Nudge** (`e2e/115`): `POST /tasks/:id/nudge`, owner-only, once per task per day. Stored as a `push_sent_log` row (kind `nudge:<taskId>`, keyed on the assignee), so there is **no schema change**. `notificationsFor()` reads it back for the push and the bell. `pushToUser()` is now shared by the digest, nudges and reminders.
  - **#271 Reminder + Checklist** (`e2e/116`): migration 0029 `tasks.remind_at`. A `*/15` cron runs `runReminders()`, and `scheduled()` now dispatches on the exact cron string. The Checklist act creates the parent, then its children, and the detail modal gained a checklist section. FEAT-055 and FEAT-056 are archived.
  - **#272 Upcoming Fortnight/Month** (`e2e/113`): a `?range=` param; no schema or API change.
  - **#269 Habits every N days** (`e2e/114`): migration 0030 `habits.interval_days`, on a fixed cycle anchored at `created_at`.
  - **#270 Tracked time** (`e2e/117`): migration 0031 `tasks.tracked_minutes` and `timer_started_at`. Timer start/stop endpoints, manual minutes, and a per-day "Xh Ym of tracked work" on Completed.
- **#267, #273:** `01-tasks` and `08-task-undo` pressed Backspace before the new outliner row had focus. The row renders before `focusId` is set, which only happens after `addTask`'s rebalance. Both specs now wait for `:focus`.
- **Process lessons:**
  - Agent worktrees under `.claude/worktrees/` make a bare `npm run lint` in the main checkout fail on parse errors. Lint with `--ignore-pattern '.claude/**'` while they exist.
  - One local D1 shared across branch checkouts drifts the schema-parity gate. `rm -rf .wrangler/state/v3/d1 && npm run d1:migrate` before the gate.
  - The wrangler `Network connection lost` / `ECONNREFUSED :5173` server death hit 1–3 shards on most CI runs today, on `main` too. It reproduced locally only intermittently. Every instance was confirmed by a local re-run and cleared by `rerun --failed`.

## 2026-10-16 — Shared claim labels and in-place view, shipped as v3.19.0 (PR #276)

- **Owner-reported:** a claim on the Shared page was hard to judge without its category and tags, and "View transaction" sent the debtor to `/wallet`, out of the review they were doing.
- `GET /transactions/splits/mine` now also returns `category_name` and `t.tag`. The debtor has no row for the payer's category, so the name has to come with the claim, like `category_icon` and `category_color` already did. No schema change.
- The debtor's "View transaction" toggles `TransactionDetailsPanel` inside `SplitDetailModal`. It is fetched the same way as the owner's edit path (`/transactions?dateFrom=dateTo=` and matched by id), because the default `all` view already includes transactions split with the viewer.
- `e2e/53`'s navigate-away deep-link spec was replaced by two specs: labels on both sides, and the in-place view.

## 2026-10-17 — Review table, module settings, account last-4 and rules, shipped as v3.21.0 (PRs #281–#283)

- **#281:** the review table (inbox, CSV, photo) lost its horizontal scroll: Date · Merchant · Amount · Type · Category · Account, with description, source photo and flags folded under the merchant, and a CSS-only card layout below `md`. AI photo import always yields positive amounts — the sign decides the type.
- **#282:** Settings split into `/settings/<section>` (You / Household / Modules). One registry (`src/modules/settings/sections.ts`) drives the Settings sidebar, the profile menu and each module's "<Module> settings" link.
- **#283:** `accounts.last4` and `transaction_rules` (worker 0033 / server 0032). Captured cards resolve by card map, then by a standalone trailing 4-digit token (own accounts preferred). Rules only suggest: an unticked chip in the review table; splits apply to expense rows and are created through the existing split route. Covers most of FEAT-025; its staleness signal is not built.

## 2026-10-24 — Wheel scroll fix, shipped as v3.21.1 (PR #285)

- **#285:** scrolling the wheel over page content did nothing in Chrome (sometimes Safari) while it worked over the sidebar. `<main>` carried `overflow-y-auto` but never scrolls — the document does — and the P1 rule giving every `.overflow-*-auto` `overscroll-behavior: contain` made that empty scroll container block chaining to the page. Both are gone; `Modal`, `TagInput` and `MultiSelect` opt in with `overscroll-contain`. Side effect: `.tgroup-head` day headers, whose sticky container had been the inert `<main>`, now stick under the app bar. Spec: `e2e/125-wheel-scroll.spec.ts`.

## 2026-11-08 — Fuzzy capture/statement duplicates, shipped as v3.22.0 (PR #286)

- **#286:** captured payments and their bank-statement rows were both landing in the ledger: Apple's clean merchant name and the bank's narrative almost never share a `duplicate_key`, and the soft same-amount layer never looked at captures still waiting in the inbox. `GET /captures` now returns `possible_matches` (same amount, ±3 days, different key; past the exact date only non-capture rows), and `check-duplicates` soft-matches waiting captures the same way. Photo/PDF imports gained the waiting-capture flag. Both hints became visible text in the review table. Never auto-excluded. The first version of the inbox query 500'd: SQLite cannot reference the outer row from a `FROM`-clause subquery, so it became a join grouped in JS. See `duplicate-detection.md` §5.
- **CI:** every E2E shard, `main` included, died in `npm ci`: Node 22.23.4 had no `better-sqlite3` prebuild and the Playwright container has no `make`. `ci.yml` and `release.yml` pin `22.23.3` until a `better-sqlite3` release covers it.
- **Spec 103:** its calendar test put fixture dates up to 10 days before today, which in the first ten days of a month land in last month's muted cells. The header had accepted that risk; it now skips instead of failing.

## 2026-11-08 — Transfer naming fixes, shipped as v3.22.1 and v3.22.2 (PRs #287, #288)

- **#287:** transfer narratives were cut at the "/" in "A/C", so every counterparty resolved to the same cleaned name. Transfers are now named by counterparty.
- **#288:** the "To X" / "From X" prefix from #287 is dropped; the row's Income/Expense type already says the direction, and the prefix split one person into two names for rules.

## 2026-11-08 — Import account confirm and import history, shipped as v3.23.0 (PRs #289–#291)

- **#289:** CSV review's possible-duplicate hint shows the matched entry's amount, and a checkbox updates that entry (merchant, description, amount, import hash) instead of importing a second row.
- **#290:** "Import N transactions" opens `ImportAccountConfirm`, restating the target account (name ··last4) with a select to switch it. Motivated by statements repeatedly imported into the default (first) account. Spec: `e2e/126-import-account-confirm.spec.ts`.
- **#291:** `import_batches` + `transactions.import_batch_id` (worker 0034 / server 0033, no FK). `POST /transactions/import` takes `{ rows, batch }`; `worker/routes/imports.ts` lists, moves (rows still in the batch's account only; 409 if a transfer would point at itself) and undoes (refused once a split is settled). Wallet → Imports and `/wallet/imports/:id`; the move dialog preselects the account named in the file. Imports from before this release have no batch. CI caught the extra nav item pushing Settings off a 600px drawer — the whole sidebar had been scrolling, so only the nav groups scroll now. Spec: `e2e/127-import-history.spec.ts`.

## 2026-11-09 — CSV duplicate default and page width, shipped as v3.24.0 (PRs #293, #294)

- **#293:** the possible-duplicate hint reads "Duplicate?" and its update-existing checkbox is ticked by default for non-transfer rows. Specs 80 and 81 updated.
- **#294:** Wallet page wrappers use the shared `.content` class instead of `mx-auto max-w-5xl/6xl`. Spec: `e2e/128-page-width-parity.spec.ts`.

## 2026-11-09 — Split rules on description and tags, shipped as v3.25.0 (PRs #295, #296)

- **#295:** quick add Expense/Income/Transfer/Task/Habit opens over the current page; Import still navigates.
- **#296:** `transaction_rules.match_description` and `match_tags` (worker 0035 / server 0034). `split_percent` accepts (0, 100]; a 100% split is sent as `splitMode: 'none'`. Matching lives in `src/lib/rules.ts` (`ruleChanges`, `planRuleBackfill`). Tag conditions cannot fire at import time — imported rows carry only rule-added tags — so they are reached through `RuleMatchHint` in TransactionForm (split applied by `useWallet` after save) and `ApplyRuleToPastDialog`. Rules still never apply without a click. Spec: `e2e/129-rule-description-tags.spec.ts`.
- The first release run failed on the `wrangler dev` broken-pipe flake (CI shard 6); the shard passed locally, `rerun --failed` then a release rerun shipped it without re-tagging.
