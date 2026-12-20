-- FEAT-080 passkeys (design 3.2). One row per WebAuthn credential. `id` is the
-- credential id (base64url, authenticator-chosen and random), `public_key` the
-- COSE key (base64url): public by nature, so a database read is not a login.
-- `counter` is the last sign count (0 for synced passkeys, which report 0).
-- `device_type` is 'singleDevice' or 'multiDevice' (synced); `backed_up` is the
-- authenticator's backup-state flag. `last_challenge` is the challenge consumed
-- by the last login with this credential: login challenges are stateless
-- cookies, so this is what makes a replayed assertion fail.
-- Times are epoch milliseconds. Mirrored byte-identically in the other
-- backend's passkeys migration.
CREATE TABLE passkeys (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key     TEXT NOT NULL,
  counter        INTEGER NOT NULL DEFAULT 0,
  device_type    TEXT NOT NULL,
  backed_up      INTEGER NOT NULL DEFAULT 0,
  transports     TEXT,
  name           TEXT NOT NULL,
  created_at     INTEGER NOT NULL,
  last_used_at   INTEGER,
  last_challenge TEXT
);
CREATE INDEX idx_passkeys_user ON passkeys(user_id);
