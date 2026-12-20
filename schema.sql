CREATE TABLE IF NOT EXISTS app_settings (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rate_buckets (
  id TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  resets_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_expiry ON rate_buckets(resets_at);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  member TEXT NOT NULL,
  credential_tag TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE,
  payload_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  project TEXT NOT NULL,
  lang TEXT NOT NULL,
  plan TEXT NOT NULL,
  equipment_total INTEGER NOT NULL,
  stage TEXT NOT NULL DEFAULT 'new',
  revision INTEGER NOT NULL DEFAULT 0,
  telegram TEXT NOT NULL,
  retry_at INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  consent_at INTEGER NOT NULL,
  consent_version TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS orders_time ON orders(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS orders_delivery ON orders(telegram,retry_at);
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  member TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS note_order ON notes(order_id,id);
CREATE TABLE IF NOT EXISTS cost_versions (
  id INTEGER PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  member TEXT NOT NULL,
  materials INTEGER NOT NULL,
  labour INTEGER NOT NULL,
  finish INTEGER NOT NULL,
  delivery INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS costs_order ON cost_versions(order_id,id DESC);
CREATE TABLE IF NOT EXISTS unit_rates (
  product_id TEXT PRIMARY KEY,
  unit_cost INTEGER,
  revision INTEGER NOT NULL DEFAULT 1,
  changed_by TEXT NOT NULL,
  changed_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS catalog_cost_versions (
  id INTEGER PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  lines TEXT NOT NULL,
  production INTEGER NOT NULL,
  sitework INTEGER NOT NULL,
  delivery INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  member TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS catalog_cost_order ON catalog_cost_versions(order_id,id DESC);
CREATE TABLE IF NOT EXISTS telegram_plan_receipts (
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  destination_hash TEXT NOT NULL,
  photo_message_id INTEGER NOT NULL CHECK (photo_message_id > 0),
  dxf_message_id INTEGER CHECK (dxf_message_id > 0),
  PRIMARY KEY (order_id,destination_hash)
);
