// Schema changes, applied in order. Never edit a shipped migration; add one.
// Search rows share their thought's rowid (migration 3): a migration that
// rebuilds `thoughts` must copy rowid explicitly, and never VACUUM.
// The schema_version table records how many have run (src/db/open.ts).

export const migrations: string[] = [
  `
  CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL,
    created_at INTEGER NOT NULL, deleted_at INTEGER);

  CREATE TABLE identities (id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id),
    kind TEXT NOT NULL CHECK (kind IN ('phone', 'passkey', 'github')),
    subject TEXT NOT NULL, login TEXT,
    created_at INTEGER NOT NULL, last_used_at INTEGER, UNIQUE (kind, subject));
  CREATE INDEX identities_person ON identities(person_id);

  CREATE TABLE contacts (owner_id TEXT NOT NULL REFERENCES people(id),
    person_id TEXT NOT NULL REFERENCES people(id), name TEXT NOT NULL,
    created_at INTEGER NOT NULL, PRIMARY KEY (owner_id, person_id));
  CREATE INDEX contacts_name ON contacts(owner_id, name);

  CREATE TABLE invites (token_hash TEXT PRIMARY KEY,
    from_id TEXT NOT NULL REFERENCES people(id), note TEXT,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    accepted_by TEXT REFERENCES people(id), accepted_at INTEGER);
  CREATE INDEX invites_from ON invites(from_id, created_at);

  CREATE TABLE constellations (id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES people(id), name TEXT NOT NULL,
    created_at INTEGER NOT NULL, deleted_at INTEGER);
  CREATE INDEX constellations_owner ON constellations(owner_id);
  CREATE TABLE constellation_members (
    constellation_id TEXT NOT NULL REFERENCES constellations(id),
    person_id TEXT NOT NULL REFERENCES people(id), added_at INTEGER NOT NULL,
    PRIMARY KEY (constellation_id, person_id));
  CREATE INDEX members_person ON constellation_members(person_id);

  CREATE TABLE thoughts (id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES people(id),
    root_id TEXT NOT NULL, parent_id TEXT REFERENCES thoughts(id),
    constellation_id TEXT REFERENCES constellations(id),
    current_version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL, trashed_at INTEGER, purged_at INTEGER);
  CREATE INDEX thoughts_root ON thoughts(root_id, created_at);
  CREATE INDEX thoughts_author ON thoughts(author_id, created_at);
  CREATE INDEX thoughts_trash ON thoughts(trashed_at) WHERE trashed_at IS NOT NULL;

  CREATE TABLE thought_versions (thought_id TEXT NOT NULL REFERENCES thoughts(id),
    version INTEGER NOT NULL, words TEXT NOT NULL,
    typed_by TEXT NOT NULL CHECK (typed_by IN ('person', 'assistant')),
    created_at INTEGER NOT NULL, PRIMARY KEY (thought_id, version));
  CREATE VIRTUAL TABLE thought_search USING fts5(words, thought_id UNINDEXED);

  CREATE TABLE recipients (thought_id TEXT NOT NULL REFERENCES thoughts(id),
    person_id TEXT NOT NULL REFERENCES people(id), created_at INTEGER NOT NULL,
    visible_at INTEGER NOT NULL, removed_at INTEGER,
    done_version INTEGER, done_at INTEGER, PRIMARY KEY (thought_id, person_id));
  CREATE INDEX recipients_waiting ON recipients(person_id, done_version, visible_at);

  CREATE TABLE links (thought_id TEXT NOT NULL REFERENCES thoughts(id),
    position INTEGER NOT NULL, url TEXT NOT NULL
      CHECK (url LIKE 'https://%' OR url LIKE 'http://%'),
    anchor TEXT, PRIMARY KEY (thought_id, position));
  `,
  // 2: OAuth for the connector. Codes and tokens are stored only as hashes.
  `
  CREATE TABLE oauth_clients (client_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('registered', 'metadata')),
    name TEXT NOT NULL, redirect_uris TEXT NOT NULL,
    created_at INTEGER NOT NULL, refreshed_at INTEGER NOT NULL);

  CREATE TABLE oauth_codes (code_hash TEXT PRIMARY KEY,
    client_id TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES people(id),
    redirect_uri TEXT NOT NULL, code_challenge TEXT NOT NULL,
    resource TEXT NOT NULL, scope TEXT NOT NULL,
    expires_at INTEGER NOT NULL, used_at INTEGER);

  CREATE TABLE oauth_tokens (token_hash TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
    grant_id TEXT NOT NULL, expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL, used_at INTEGER, revoked_at INTEGER);
  CREATE INDEX oauth_tokens_grant ON oauth_tokens(grant_id);

  CREATE TABLE oauth_grants (id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES people(id),
    resource TEXT NOT NULL, scope TEXT NOT NULL,
    created_at INTEGER NOT NULL, last_used_at INTEGER, revoked_at INTEGER);
  CREATE INDEX oauth_grants_person ON oauth_grants(person_id);
  `,
  // 3: For Cloudflare, where every row read and written counts against a
  // daily quota.
  // - Background work runs on alarms set for exactly when the next hold ends
  //   or the oldest trash expires, so finding those times must touch only the
  //   rows that matter. Deleted thoughts keep trashed_at, so the trash index
  //   leaves them out. job_state remembers how far the "hold ended"
  //   announcements have got, across restarts.
  // - Signed-out visitors can register OAuth clients, so the registration
  //   cap and the pruning of unused clients get indexes.
  // - Each search row takes its thought's rowid, so changing or removing a
  //   thought's words is a lookup, not a scan (thought_id is UNINDEXED).
  `
  CREATE INDEX recipients_visible ON recipients(visible_at) WHERE removed_at IS NULL;
  DROP INDEX thoughts_trash;
  CREATE INDEX thoughts_in_trash ON thoughts(trashed_at) WHERE trashed_at IS NOT NULL AND purged_at IS NULL;
  CREATE TABLE job_state (name TEXT PRIMARY KEY, value INTEGER NOT NULL);

  -- The site-wide registration cap counts recent rows; pruning unused
  -- clients looks up their grants and codes.
  CREATE INDEX oauth_clients_registered ON oauth_clients(kind, created_at);
  CREATE INDEX oauth_grants_client ON oauth_grants(client_id);
  CREATE INDEX oauth_codes_client ON oauth_codes(client_id);
  CREATE INDEX oauth_codes_expiry ON oauth_codes(expires_at);
  CREATE INDEX oauth_clients_refreshed ON oauth_clients(refreshed_at);

  CREATE VIRTUAL TABLE thought_search_by_row USING fts5(words, thought_id UNINDEXED);
  INSERT INTO thought_search_by_row (rowid, words, thought_id)
    SELECT t.rowid, s.words, s.thought_id FROM thought_search s JOIN thoughts t ON t.id = s.thought_id;
  DROP TABLE thought_search;
  ALTER TABLE thought_search_by_row RENAME TO thought_search;
  `,
];
