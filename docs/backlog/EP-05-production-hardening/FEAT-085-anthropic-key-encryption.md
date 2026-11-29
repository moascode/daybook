> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** — (§3.4, unphased) · **Size:** S

# FEAT-085 — Encrypt the Anthropic key at rest

**What.** The Anthropic key in `settings` is stored AES-GCM-encrypted with a
`DATA_KEY` Worker secret and is write-only from the UI ([design §3.4](design.md#34-secrets-at-rest)). Today it is
plaintext, masked on read.

**Owner setup first:** set the `DATA_KEY` secret in Cloudflare. No Anthropic call is added (CLAUDE.md rule 12). The design assigns this no rollout phase; it stays unphased and ships early (decided 2026-11-29).

**Acceptance (e2e).**
- After saving a key, the stored `settings` value is not the key and differs on each save (random IV).
- AI features still work with the saved key (`DAYBOOK_TEST` canned response path).
- No API response ever returns the key or its ciphertext.
- A missing `DATA_KEY` makes AI features fail with a visible error, not silently (CLAUDE.md rule 10).

**Depends on.** None.
**Schema.** None (same row, new value format; existing plaintext rows are migrated on first read or re-save).
**Packages.** None.

**Out of scope.** Step-up on setting the key (FEAT-081).

**Still needed?** Yes.
