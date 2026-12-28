-- HITMAN initial schema
-- All timestamps are Unix milliseconds (INTEGER).

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  avatar_color TEXT NOT NULL DEFAULT '#D9382E',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL DEFAULT 'classic',
  area_name TEXT NOT NULL DEFAULT 'Manchester',
  area_center_lat REAL NOT NULL DEFAULT 53.4808,
  area_center_lng REAL NOT NULL DEFAULT -2.2426,
  area_radius_m INTEGER NOT NULL DEFAULT 12000,
  location_interval_s INTEGER NOT NULL DEFAULT 5,
  verification_radius_m INTEGER NOT NULL DEFAULT 100,
  catch_radius_m INTEGER NOT NULL DEFAULT 100,
  day_start_hour INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'player',
  joined_at INTEGER NOT NULL,
  home_lat REAL,
  home_lng REAL,
  last_lat REAL,
  last_lng REAL,
  last_accuracy_m REAL,
  last_location_at INTEGER,
  last_zone TEXT NOT NULL DEFAULT 'unknown',
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);

CREATE TABLE IF NOT EXISTS exclude_zones (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('circle', 'polygon')),
  center_lat REAL,
  center_lng REAL,
  radius_m REAL,
  polygon_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_zones_group ON exclude_zones(group_id);

CREATE TABLE IF NOT EXISTS rounds (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  day_key TEXT NOT NULL,
  mode TEXT NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('active', 'review', 'closed')),
  started_at INTEGER NOT NULL,
  review_at INTEGER NOT NULL,
  closed_at INTEGER NOT NULL,
  target_ids_json TEXT NOT NULL DEFAULT '[]',
  selection_note TEXT NOT NULL DEFAULT '',
  summary_json TEXT NOT NULL DEFAULT '{}',
  UNIQUE (group_id, day_key)
);
CREATE INDEX IF NOT EXISTS idx_rounds_group ON rounds(group_id, day_key DESC);

CREATE TABLE IF NOT EXISTS round_assignments (
  round_id TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'caught', 'excluded')),
  caught_at INTEGER,
  caught_by TEXT REFERENCES users(id),
  PRIMARY KEY (round_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_assignments_user ON round_assignments(user_id);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  hitman_id TEXT NOT NULL REFERENCES users(id),
  target_id TEXT NOT NULL REFERENCES users(id),
  photo_key TEXT NOT NULL,
  circle_json TEXT NOT NULL,
  hitman_lat REAL NOT NULL,
  hitman_lng REAL NOT NULL,
  hitman_accuracy_m REAL NOT NULL,
  target_lat REAL NOT NULL,
  target_lng REAL NOT NULL,
  target_accuracy_m REAL NOT NULL,
  distance_m REAL NOT NULL,
  gps_within_radius INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  verdict_note TEXT,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_submissions_round ON submissions(round_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_target ON submissions(target_id, status);

CREATE TABLE IF NOT EXISTS catches (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  catcher_id TEXT NOT NULL REFERENCES users(id),
  caught_id TEXT NOT NULL REFERENCES users(id),
  distance_m REAL NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (round_id, caught_id)
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  round_id TEXT,
  actor_id TEXT,
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_group ON events(group_id, id DESC);

CREATE TABLE IF NOT EXISTS stats (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  rounds_played INTEGER NOT NULL DEFAULT 0,
  rounds_as_target INTEGER NOT NULL DEFAULT 0,
  hits INTEGER NOT NULL DEFAULT 0,
  photos_submitted INTEGER NOT NULL DEFAULT 0,
  photos_rejected INTEGER NOT NULL DEFAULT 0,
  times_caught INTEGER NOT NULL DEFAULT 0,
  catches_made INTEGER NOT NULL DEFAULT 0,
  days_survived INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  current_streak INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, group_id)
);
CREATE INDEX IF NOT EXISTS idx_stats_leaderboard ON stats(group_id, points DESC);
