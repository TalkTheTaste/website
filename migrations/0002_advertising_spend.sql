-- Actual spending ledger and optimistic import previews. No advertising credentials required.

CREATE TABLE IF NOT EXISTS advertising_spend (id TEXT PRIMARY KEY,record_key TEXT NOT NULL UNIQUE,details TEXT NOT NULL,source TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,deleted INTEGER);
CREATE TABLE IF NOT EXISTS advertising_spend_revision (id INTEGER PRIMARY KEY,revision INTEGER NOT NULL,last_commit TEXT);
INSERT OR IGNORE INTO advertising_spend_revision(id,revision) VALUES(1,0);
CREATE TABLE IF NOT EXISTS advertising_spend_previews (id TEXT PRIMARY KEY,revision INTEGER NOT NULL,details TEXT NOT NULL,expires INTEGER NOT NULL,applied INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS advertising_spend_updated ON advertising_spend(updated);
