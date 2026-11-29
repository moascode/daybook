> **Status:** Open · **Filed:** 2026-11-29 · **Last verified:** 2026-11-29 · **Epic:** [EP-05](README.md) · **Phase:** P5 · **Size:** M

# FEAT-086 — Remove password login

**What.** Once both users have at least two passkeys and have stored their
recovery codes: remove the password and signup routes and UI, and set
`password_hash` to NULL. The column stays; migrations are additive-only
([design §6](design.md#6-rollout), [design §3.4](design.md#34-secrets-at-rest)).

**Human gate (blocking).** The owner's sign-off on the nulling migration, and: Both users confirm ≥2 passkeys each and stored codes; check it on production through the Security page before merging.

**Acceptance (e2e).**
- `POST /api/auth/login` and `/auth/signup` return 404; the login page offers only passkey and recovery code.
- e2e login now goes through the `DAYBOOK_TEST` hook and the virtual authenticator only.
- `password_hash` is NULL for every user.

**Depends on.** FEAT-080, FEAT-082, FEAT-083 (user creation moves to break-glass).
**Schema.** No schema change, but a **data migration that destroys the password hashes**. The owner signs it off when this item is ready, not in advance (decided (owner, 2026-11-29)).
**Packages.** None.

**Out of scope.** Dropping the `password_hash` column.

**Still needed?** **Yes**, last.
