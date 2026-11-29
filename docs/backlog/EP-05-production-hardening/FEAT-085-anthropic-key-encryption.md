> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** — (§3.4, unphased) · **Size:** S

# FEAT-085 — Encrypt the Anthropic key at rest

**What.** The Anthropic key in `settings` is stored AES-GCM-encrypted with a
`DATA_KEY` Worker secret and is write-only from the UI ([design §3.4](design.md#34-secrets-at-rest)). Today it is
plaintext, masked on read.

**Owner setup first** — see *Owner steps* below. No Anthropic call is added (CLAUDE.md rule 12). The design assigns this no rollout phase; it stays unphased and ships early (decided 2026-11-29).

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

## Owner steps

> **For the agent building this item:** stop at each owner step below, ask the
> owner to do it, and wait for their "done" before continuing. Never ask for a
> secret value in chat, and never set one yourself. Agents have no Cloudflare
> access (CLAUDE.md §8: `wrangler … --remote` is not authorised from the Mac).
> Dashboard menu names are as of 2026-11; if they differ, the owner describes
> what they see and the agent adapts the steps.

### Set `DATA_KEY` (before this item's PR merges)

1. In Terminal: `openssl rand -base64 32 | pbcopy` (puts the key straight on the
   clipboard without showing it).
2. Cloudflare → **Workers & Pages** → **daybook** → **Settings** → **Variables
   and Secrets** → **Add**, type **Secret**, name `DATA_KEY`, paste, save.
3. Paste the same value into your password manager as "Daybook DATA_KEY". If it
   is ever lost, the stored Anthropic key cannot be decrypted and has to be
   entered again.
4. Copy something else to clear the clipboard.
5. Tell the agent **done**.
