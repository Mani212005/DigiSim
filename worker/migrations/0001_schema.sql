-- Accounts, sessions, projects, component library and parts lists.

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  -- The browser runs PBKDF2 with this salt and count. Only a digest of the
  -- result is kept. See src/password.ts.
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL,
  password_verifier TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL,
  state_bytes INTEGER NOT NULL,
  -- Goes up by one on every circuit save. A save must name the revision it
  -- started from, so two editors cannot overwrite each other unnoticed.
  revision INTEGER NOT NULL DEFAULT 1,
  -- Random id of the page that saved last.
  writer TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX folders_user ON folders (user_id, updated_at DESC);

CREATE TABLE library_components (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  canonical_name TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '[]',
  category TEXT NOT NULL DEFAULT 'other',
  package TEXT NOT NULL DEFAULT '',
  pin_map TEXT NOT NULL DEFAULT '{"pins":[]}',
  sim_model TEXT NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT 'community' CHECK (source IN ('seed', 'community')),
  verified INTEGER NOT NULL DEFAULT 0,
  -- Empty for the shared catalog. Everything else is visible to its owner only.
  created_by INTEGER REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
CREATE INDEX library_components_owner ON library_components (created_by);

CREATE TABLE component_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  library_component_id INTEGER NOT NULL REFERENCES library_components (id) ON DELETE CASCADE,
  uploaded_by INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL DEFAULT 'photo' CHECK (domain IN ('photo', 'symbol')),
  quality TEXT NOT NULL,
  consent_shared INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX component_images_owner ON component_images (uploaded_by, library_component_id);

-- Image bytes, apart from their details so that object storage can replace
-- this table later. See src/imageStore.ts.
CREATE TABLE image_blobs (
  storage_key TEXT PRIMARY KEY,
  data TEXT NOT NULL
);

CREATE TABLE project_inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folder_id INTEGER NOT NULL REFERENCES folders (id) ON DELETE CASCADE,
  designator TEXT NOT NULL DEFAULT '',
  name_raw TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  value TEXT NOT NULL DEFAULT '',
  library_component_id INTEGER REFERENCES library_components (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX project_inventory_folder ON project_inventory (folder_id);
