CREATE TABLE app_documents (
  key TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE admin_audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX admin_audit_logs_created_at_idx ON admin_audit_logs(created_at DESC);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  wechat_id_hash TEXT UNIQUE,
  wechat_id_ciphertext TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'deleted')),
  created_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX user_sessions_user_idx ON user_sessions(user_id, expires_at);

CREATE TABLE user_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  level TEXT NOT NULL DEFAULT 'A2' CHECK (level IN ('A1', 'A2', 'B1')),
  level_chosen INTEGER NOT NULL DEFAULT 0 CHECK (level_chosen IN (0, 1)),
  auto_play INTEGER NOT NULL DEFAULT 1 CHECK (auto_play IN (0, 1)),
  playback_rate REAL NOT NULL DEFAULT 1 CHECK (playback_rate IN (0.8, 1.0)),
  updated_at TEXT NOT NULL
);

CREATE TABLE user_consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_type TEXT NOT NULL,
  document_version TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('accepted', 'declined', 'withdrawn')),
  occurred_at TEXT NOT NULL
);
CREATE INDEX user_consents_user_idx ON user_consents(user_id, consent_type, occurred_at DESC);

CREATE TABLE lesson_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'imitate',
  position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
  roleplay_complete INTEGER NOT NULL DEFAULT 0 CHECK (roleplay_complete IN (0, 1)),
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL,
  sentence_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  accuracy INTEGER CHECK (accuracy BETWEEN 0 AND 100),
  fluency INTEGER CHECK (fluency BETWEEN 0 AND 100),
  completeness INTEGER CHECK (completeness BETWEEN 0 AND 100),
  overall INTEGER CHECK (overall BETWEEN 0 AND 100),
  provider TEXT NOT NULL,
  valid INTEGER NOT NULL DEFAULT 1 CHECK (valid IN (0, 1)),
  created_at TEXT NOT NULL
);
CREATE INDEX attempts_user_sentence_idx ON attempts(user_id, sentence_id, created_at DESC);

CREATE TABLE progress_sentences (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL,
  sentence_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('attempted', 'skipped')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, lesson_id, sentence_id, kind)
);

CREATE TABLE favorites (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sentence_id TEXT NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, sentence_id)
);

CREATE TABLE daily_activities (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_date TEXT NOT NULL,
  valid_attempts INTEGER NOT NULL DEFAULT 0 CHECK (valid_attempts >= 0),
  completed_lessons INTEGER NOT NULL DEFAULT 0 CHECK (completed_lessons >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, activity_date)
);

CREATE TABLE sync_operations (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation_id TEXT NOT NULL,
  processed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, operation_id)
);

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  entitlement_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'inactive')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX products_status_idx ON products(status, updated_at DESC);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  out_trade_no TEXT NOT NULL UNIQUE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  entitlement_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'closed', 'payment_error', 'refunding', 'refunded')),
  idempotency_key TEXT,
  provider_prepay_id TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  closed_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX orders_user_idx ON orders(user_id, created_at DESC);
CREATE INDEX orders_status_idx ON orders(status, updated_at);

CREATE TABLE payment_transactions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  provider_transaction_id TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL,
  notification_id TEXT,
  paid_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX payment_transactions_order_idx ON payment_transactions(order_id);

CREATE TABLE entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  source_order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX entitlements_user_idx ON entitlements(user_id, code, ends_at DESC);

CREATE TABLE refunds (
  id TEXT PRIMARY KEY,
  out_refund_no TEXT NOT NULL UNIQUE,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'succeeded', 'failed', 'closed')),
  reason TEXT NOT NULL DEFAULT '',
  provider_refund_id TEXT UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  succeeded_at TEXT
);
CREATE INDEX refunds_order_idx ON refunds(order_id, created_at DESC);

CREATE TABLE payment_notifications (
  notification_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  result TEXT NOT NULL,
  processed_at TEXT NOT NULL
);

CREATE TABLE reconciliation_runs (
  id TEXT PRIMARY KEY,
  reconciliation_date TEXT NOT NULL UNIQUE,
  provider_total_cents INTEGER NOT NULL DEFAULT 0,
  local_total_cents INTEGER NOT NULL DEFAULT 0,
  difference_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('running', 'matched', 'difference', 'failed')),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE data_deletion_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'rejected')),
  requested_at TEXT NOT NULL,
  processed_at TEXT,
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX data_deletion_requests_status_idx ON data_deletion_requests(status, requested_at);

CREATE TABLE job_leases (
  name TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
