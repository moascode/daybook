> **Status:** Archived (shipped) · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Severity:** medium · **Phase:** P0 · **Size:** S

# BUG-017 — GitHub Actions pinned by tag in jobs holding Cloudflare credentials

**Expected.** Every action in a workflow is pinned to a full commit SHA, so a
retagged or compromised upstream cannot run in a job holding the Cloudflare
token (threat T7, [design §2](design.md#2-threat-model)).

**Actual.** `release.yml` uses `softprops/action-gh-release@v2`, a third-party
action pinned by tag, in the job that holds Cloudflare credentials
([design §5](design.md#5-known-gaps-today-from-the-2026-11-29-review)). The
`actions/*` uses in `ci.yml` and `release.yml` are also tag-pinned.

**Fix.** Pin every `uses:` to a 40-character SHA with the tag as a trailing
comment.

**Acceptance.** Not e2e-checkable — this is CI configuration. Instead: a check in
`scripts/flow-checks.sh` (or CI) fails when any `uses:` in `.github/workflows/`
is not followed by a 40-hex SHA. A release run after the change completes.

**Depends on.** None.
**Schema.** None. **Packages.** None.

**Out of scope.** GitHub and Cloudflare account 2FA and branch protection — owner account settings, not code.

**Shipped.** All `uses:` in `ci.yml` and `release.yml` pinned to SHAs with a `# vX.Y.Z` comment; `scripts/flow-checks.sh` fails on any unpinned `uses:`. The release-run check happens on the next tag.

**Still needed?** No (was: yes — the cheapest T7 control there is.)
