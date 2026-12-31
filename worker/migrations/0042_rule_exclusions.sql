-- "But not" conditions for transaction_rules (worker/routes/rules.ts): a
-- transaction in ANY of these categories, or carrying ANY of these tags, is
-- skipped by the rule. Both are JSON arrays defaulting to "exclude nothing",
-- so every existing rule behaves as before.
-- Mirrored byte-identically in server/migrations/0041_rule_exclusions.sql.
ALTER TABLE transaction_rules ADD COLUMN exclude_category_ids TEXT NOT NULL DEFAULT '[]';
ALTER TABLE transaction_rules ADD COLUMN exclude_tags TEXT NOT NULL DEFAULT '[]';
