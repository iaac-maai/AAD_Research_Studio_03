-- Concrete Evidence. Run with: npm run db:local (or db:remote online)

-- One row per checked photo
CREATE TABLE IF NOT EXISTS checks (
  id             TEXT PRIMARY KEY,           -- random id (crypto.randomUUID)
  created_at     TEXT NOT NULL,              -- ISO date and time, UTC
  element        TEXT,                       -- e.g. "Column C1", from the schedule
  face           TEXT,                       -- which face of the column, e.g. "A"
  zone           TEXT,                       -- "end" or "middle"
  file_name      TEXT,                       -- the uploaded file's name
  photo_key      TEXT NOT NULL,              -- R2: the checked photo (outlines drawn)
  result_key     TEXT NOT NULL,              -- R2: the full result JSON (every piece and outline)
  model          TEXT,                       -- which model weights answered
  pieces         INTEGER,                    -- how many pieces were found
  faults         INTEGER NOT NULL,           -- how many faults the check found
  scale_source   TEXT,                       -- how mm were found: "markers", "diameter" (bar size), or none
  schedule_json  TEXT NOT NULL,              -- the bar bending schedule used
  check_json     TEXT NOT NULL,              -- the check: faults, fixes, every rule and its status
  review_status  TEXT NOT NULL DEFAULT 'pending',  -- pending, then reviewed once every fault is decided
  signed_off_by  TEXT,                       -- who signed off after the review
  signed_off_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_checks_created_at ON checks (created_at);

-- One row per person's decision on one fault: the human review step
CREATE TABLE IF NOT EXISTS reviews (
  id           TEXT PRIMARY KEY,
  check_id     TEXT NOT NULL REFERENCES checks (id),
  fault_index  INTEGER NOT NULL,             -- the failed rule's position in check_json.checks
  decision     TEXT NOT NULL CHECK (decision IN ('confirm', 'reject')),
  note         TEXT,
  reviewer     TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reviews_check ON reviews (check_id);

-- The checked photo and full result when R2 is not bound (lib/storage.js). Empty when R2 is used.
CREATE TABLE IF NOT EXISTS files (
  key           TEXT PRIMARY KEY,            -- same key as in R2, e.g. checks/<id>/checked.jpg
  content_type  TEXT NOT NULL,
  body          BLOB NOT NULL,
  created_at    TEXT NOT NULL
);

-- One row per frame of a guided walk-around (POST /api/check-views): the evidence behind a check.
-- chain = SHA-256 of (previous frame's chain | check id | index | this frame's SHA-256 | server time): change or delete
-- a stored frame and every chain after it stops adding up. dhash is a 64-bit fingerprint that survives resizing, so a
-- photo reused from an earlier check is found even when it was re-saved or drawn on.
CREATE TABLE IF NOT EXISTS frames (
  check_id     TEXT NOT NULL REFERENCES checks (id),
  idx          INTEGER NOT NULL,
  view         TEXT,                        -- front, left, right, corner
  heading      REAL,                        -- compass degrees when the phone had a compass
  sha256       TEXT NOT NULL,               -- of the JPEG as received
  dhash        TEXT,                        -- 16 hex digits, from the phone
  sharpness    REAL,
  client_time  TEXT,                        -- the phone's clock (not trusted)
  server_time  TEXT NOT NULL,               -- the server's clock (trusted)
  file_key     TEXT,                        -- the original frame in R2 / the files table
  chain        TEXT NOT NULL,
  PRIMARY KEY (check_id, idx)
);
CREATE INDEX IF NOT EXISTS idx_frames_time ON frames (server_time);

-- Projects: a site, with its columns. Each column keeps the schedule given for it ("what I gave");
-- project_checks ties each check to its project and column ("what I got"). Added as new tables, not new columns on
-- `checks`, so running this file again on the live database stays safe.
CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL,
  name        TEXT NOT NULL,
  city        TEXT,                           -- site town, picks the country and the seismic rules
  country     TEXT,
  created_by  TEXT
);

CREATE TABLE IF NOT EXISTS columns (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL REFERENCES projects (id),
  mark           TEXT NOT NULL,               -- as on the drawing, e.g. "C1"
  schedule_json  TEXT,                        -- the latest bar bending schedule for this column
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  UNIQUE (project_id, mark)
);

CREATE TABLE IF NOT EXISTS project_checks (
  check_id    TEXT PRIMARY KEY REFERENCES checks (id),
  project_id  TEXT NOT NULL REFERENCES projects (id),
  column_id   TEXT REFERENCES columns (id)
);
CREATE INDEX IF NOT EXISTS idx_project_checks_project ON project_checks (project_id);

-- Each account sees only its own projects and checks: run migrations/0001_owner.sql once after this file (adds owner).
-- Accounts: a customer signs up with name, email and password. The password is never stored, only a PBKDF2 hash
-- with its own salt. The team password (APP_PASSWORD secret) still works next to these.
CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,            -- lower case
  name        TEXT NOT NULL,
  salt        TEXT NOT NULL,                   -- 16 random bytes, hex
  pass_hash   TEXT NOT NULL,                   -- PBKDF2-SHA256, 100 000 rounds, hex
  created_at  TEXT NOT NULL
);

-- One row per signed-in phone. The cookie holds a random token; only its SHA-256 is stored here.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
