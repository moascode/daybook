-- FEAT-080 single-use passkey challenges. Challenges are stateless sealed
-- cookies; each carries a random id (jti). Verifying one inserts its id here
-- first, and a primary-key conflict means it was already used, so a captured
-- cookie + assertion cannot be replayed even for a synced passkey whose counter
-- is always 0. `exp` is the challenge expiry (epoch ms); rows past it are
-- deleted by the 08:10 MYT cron. Mirrored byte-identically in the other
-- backend's migration. (passkeys.last_challenge is no longer written.)
CREATE TABLE consumed_challenges (
  id  TEXT PRIMARY KEY,
  exp INTEGER NOT NULL
);
