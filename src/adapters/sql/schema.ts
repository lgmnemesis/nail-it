export const SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN (
    'draft', 'locked', 'active', 'proof_submitted',
    'challenged', 'voting', 'passed', 'failed'
  )),
  youtube_id TEXT,
  youtube_start REAL,
  youtube_end REAL,
  library_pick TEXT,
  free_text TEXT,
  tab TEXT,
  proof_line TEXT NOT NULL,
  pass_criteria TEXT NOT NULL,
  deadline TEXT NOT NULL,
  created_at TEXT NOT NULL,
  locked_at TEXT,
  activated_at TEXT,
  proof_submitted_at TEXT,
  challenge_window_ends_at TEXT,
  challenged_at TEXT,
  response_deadline TEXT,
  voting_ends_at TEXT,
  resolved_at TEXT,
  resolution TEXT CHECK (resolution IS NULL OR resolution IN (
    'uncontested_pass', 'deadline_miss', 'response_timeout',
    'vote_pass', 'vote_fail', 'vote_tie', 'vote_no_ballots'
  )),
  cause_name TEXT NOT NULL,
  stake_points INTEGER NOT NULL
);

CREATE TABLE sections (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  name TEXT NOT NULL,
  start_sec REAL NOT NULL,
  end_sec REAL NOT NULL,
  sort_order INTEGER NOT NULL,
  bpm INTEGER NOT NULL,
  clean_streak INTEGER NOT NULL
);

CREATE TABLE takes (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  kind TEXT NOT NULL CHECK (kind IN ('baseline', 'proof', 'response')),
  link TEXT,
  file_path TEXT,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (challenge_id, kind)
);

CREATE TABLE backers (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  pledged_points INTEGER NOT NULL,
  pledged_at TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (challenge_id, user_id)
);

CREATE TABLE challenge_voters (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('invited', 'eligible')),
  position INTEGER NOT NULL,
  PRIMARY KEY (challenge_id, user_id, kind)
);

CREATE TABLE doubts (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  backer_id TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (challenge_id, backer_id)
);

CREATE TABLE practice_runs (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  section_id TEXT NOT NULL REFERENCES sections(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  forecast TEXT NOT NULL CHECK (forecast IN ('0.5', '0.7', '0.9')),
  outcome TEXT NOT NULL CHECK (outcome IN ('clean', 'miss')),
  brier REAL NOT NULL,
  bpm_before INTEGER NOT NULL,
  bpm_after INTEGER NOT NULL,
  streak_before INTEGER NOT NULL,
  streak_after INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE votes (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  voter_id TEXT NOT NULL REFERENCES users(id),
  choice TEXT NOT NULL CHECK (choice IN ('pass', 'fail')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (challenge_id, voter_id)
);

CREATE TABLE reactions (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  emoji TEXT,
  voice_note_path TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE ledger_entries (
  id TEXT PRIMARY KEY,
  tx_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  memo TEXT NOT NULL,
  created_at TEXT NOT NULL,
  challenge_id TEXT
);

CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX idx_runs_challenge ON practice_runs (challenge_id, created_at);
CREATE INDEX idx_ledger_account ON ledger_entries (account_id);
CREATE INDEX idx_ledger_challenge ON ledger_entries (challenge_id);
`;

/**
 * One settlement debit per challenge. A second settle hits this index and
 * the surrounding transaction rolls back. See ARCHITECTURE.md.
 */
export const SETTLEMENT_INDEX_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS ledger_one_settlement
ON ledger_entries (challenge_id)
WHERE memo LIKE 'settle %'
`;

export const DATA_TABLES = [
  "practice_runs",
  "votes",
  "reactions",
  "doubts",
  "sections",
  "takes",
  "backers",
  "challenge_voters",
  "ledger_entries",
  "sessions",
  "challenges",
  "users",
  "meta",
] as const;
