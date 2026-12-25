/* SQLite storage for payment orders, transactions, refunds, webhooks and audit log. */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS payment_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_order_id TEXT NOT NULL,
  provider_order_id TEXT NOT NULL UNIQUE,
  receipt TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL DEFAULT 'razorpay',
  mode TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  order_total_paise INTEGER NOT NULL CHECK (order_total_paise > 0),
  payment_kind TEXT NOT NULL DEFAULT 'full',
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'created',
  payment_id TEXT,
  method TEXT,
  customer_name TEXT,
  customer_email TEXT,
  customer_mobile TEXT,
  customer_company TEXT,
  items_json TEXT NOT NULL DEFAULT '[]',
  totals_json TEXT NOT NULL DEFAULT '{}',
  notes_json TEXT NOT NULL DEFAULT '{}',
  lookup_key TEXT NOT NULL,
  idempotency_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  paid_at TEXT,
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_payment_orders_app ON payment_orders(app_order_id);
CREATE INDEX IF NOT EXISTS idx_payment_orders_lookup ON payment_orders(lookup_key);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id TEXT NOT NULL UNIQUE,
  provider_order_id TEXT NOT NULL,
  app_order_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL,
  method TEXT,
  email TEXT,
  contact TEXT,
  signature_verified INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_description TEXT,
  error_source TEXT,
  error_step TEXT,
  error_reason TEXT,
  duplicate_of_paid INTEGER NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tx_provider_order ON transactions(provider_order_id);
CREATE INDEX IF NOT EXISTS idx_tx_app_order ON transactions(app_order_id);
CREATE INDEX IF NOT EXISTS idx_tx_payment ON transactions(payment_id);

CREATE TABLE IF NOT EXISTS refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  refund_id TEXT NOT NULL UNIQUE,
  payment_id TEXT NOT NULL,
  provider_order_id TEXT,
  app_order_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  notes TEXT,
  idempotency_key TEXT UNIQUE,
  raw_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_refunds_payment ON refunds(payment_id);
CREATE INDEX IF NOT EXISTS idx_refunds_app ON refunds(app_order_id);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT,
  payload_hash TEXT,
  signature_valid INTEGER NOT NULL DEFAULT 0,
  processed INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT,
  action TEXT NOT NULL,
  app_order_id TEXT,
  payment_id TEXT,
  detail_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_app ON audit_log(app_order_id);
`;

function openDb(dbPath) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  return db;
}

function audit(db, { actor, action, appOrderId, paymentId, detail }) {
  db.prepare(
    "INSERT INTO audit_log (at, actor, action, app_order_id, payment_id, detail_json) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(
    new Date().toISOString(),
    actor || "system",
    action,
    appOrderId || null,
    paymentId || null,
    detail ? JSON.stringify(detail) : null
  );
}

module.exports = { openDb, audit };
