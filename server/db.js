const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });
const db = new DatabaseSync(process.env.DB_FILE || path.join(dataDir, 'shubh-travel.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT UNIQUE NOT NULL,          -- normalized, e.g. DL1CAB1234
  model TEXT NOT NULL DEFAULT 'Maruti Suzuki Dzire',
  car_type TEXT NOT NULL DEFAULT 'dzire',
  color TEXT, fuel TEXT, year INTEGER, seats INTEGER DEFAULT 4,
  gps_device_id TEXT UNIQUE,            -- IMEI / Traccar device identifier
  driver_name TEXT, driver_phone TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  access_token TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'web',   -- web | phone
  pickup_name TEXT NOT NULL, pickup_lat REAL NOT NULL, pickup_lng REAL NOT NULL,
  drop_name TEXT NOT NULL, drop_lat REAL NOT NULL, drop_lng REAL NOT NULL,
  airport INTEGER NOT NULL DEFAULT 0,
  pickup_at TEXT NOT NULL, trip_type TEXT NOT NULL, days INTEGER NOT NULL DEFAULT 1,
  car_type TEXT NOT NULL DEFAULT 'dzire',
  distance_km REAL NOT NULL, duration_min REAL NOT NULL, route_source TEXT,
  route_json TEXT, fare_json TEXT NOT NULL, total INTEGER NOT NULL,
  customer_name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL,
  id_type TEXT NOT NULL, id_number_enc TEXT NOT NULL, id_masked TEXT NOT NULL,
  id_format_valid INTEGER NOT NULL DEFAULT 0, id_verified INTEGER NOT NULL DEFAULT 0, id_doc TEXT,
  passengers_json TEXT NOT NULL, luggage_json TEXT NOT NULL, notes TEXT,
  otp_verified_at TEXT,
  payment_status TEXT NOT NULL DEFAULT 'unpaid', payment_method TEXT, payment_ref TEXT, paid_at TEXT,
  vehicle_id INTEGER REFERENCES vehicles(id),
  trip_started_at TEXT, trip_ended_at TEXT,
  invoice_no TEXT UNIQUE, invoice_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_bookings_phone ON bookings(phone);
CREATE TABLE IF NOT EXISTS booking_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  at TEXT NOT NULL DEFAULT (datetime('now')), type TEXT NOT NULL, message TEXT
);
CREATE TABLE IF NOT EXISTS otps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL, code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gps_pings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  lat REAL NOT NULL, lng REAL NOT NULL, speed REAL, heading REAL,
  ts INTEGER NOT NULL                   -- epoch ms (device time)
);
CREATE INDEX IF NOT EXISTS ix_pings_vehicle_ts ON gps_pings(vehicle_id, ts);
CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff',     -- staff | manager
  totp_secret TEXT, totp_pending TEXT, totp_last INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT, ip TEXT
);
`);
// Customer accounts. Personal fields are AES-256-GCM encrypted ("enc1:" prefix); lookups use keyed HMAC hashes.
db.exec(`
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_enc TEXT NOT NULL, phone_enc TEXT NOT NULL, email_enc TEXT NOT NULL,
  phone_hash TEXT UNIQUE NOT NULL, email_hash TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login_at TEXT
);
`);
const addCol = (table, col, def) => { if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); };
// Migrations
addCol('booking_events', 'actor', 'TEXT');
// Saved photo ID on the customer account (number AES-256-GCM encrypted), so repeat bookings skip typing it
addCol('customers', 'id_type', 'TEXT');
addCol('customers', 'id_enc', 'TEXT');
addCol('customers', 'id_masked', 'TEXT'); // who performed each booking event (owner / staff username / customer)
addCol('bookings', 'customer_id', 'INTEGER REFERENCES customers(id)');
addCol('bookings', 'phone_hash', 'TEXT');
addCol('bookings', 'email_hash', 'TEXT');
db.exec('CREATE INDEX IF NOT EXISTS ix_bookings_customer ON bookings(customer_id); CREATE INDEX IF NOT EXISTS ix_bookings_phone_hash ON bookings(phone_hash);');

// Hourly rentals: package booked + actual usage and extra charges recorded at trip end (separate supplementary invoice)
addCol('bookings', 'rental_package', 'TEXT');
addCol('bookings', 'actual_km', 'REAL');
addCol('bookings', 'actual_hours', 'REAL');
addCol('bookings', 'extra_json', 'TEXT');
addCol('bookings', 'extra_total', 'INTEGER NOT NULL DEFAULT 0');
addCol('bookings', 'extra_status', "TEXT NOT NULL DEFAULT 'none'"); // none | due | paid | billed (company)
addCol('bookings', 'extra_invoice_no', 'TEXT');
addCol('bookings', 'extra_invoice_at', 'TEXT');

// Cancellation & refund: fee kept, amount refunded to the source, status and a refund-note (credit note) number
addCol('bookings', 'cancelled_at', 'TEXT');
addCol('bookings', 'cancellation_fee', 'INTEGER NOT NULL DEFAULT 0');
addCol('bookings', 'refund_amount', 'INTEGER NOT NULL DEFAULT 0');
addCol('bookings', 'refund_status', "TEXT NOT NULL DEFAULT 'none'"); // none | processing | refunded | manual | failed
addCol('bookings', 'refund_mode', 'TEXT');   // how it is / will be returned (e.g. "Razorpay", "UPI to shubhcollection@ybl")
addCol('bookings', 'refund_ref', 'TEXT');    // gateway refund id or manual UTR
addCol('bookings', 'refund_no', 'TEXT');     // refund-note / credit-note number
addCol('bookings', 'refund_at', 'TEXT');     // when the refund note was issued
addCol('bookings', 'refunded_at', 'TEXT');   // when the money actually went back

// Driver settlement: who held the fare, what the driver earns, and when the owner settled up with them.
addCol('vehicles', 'payout_pct', 'INTEGER');                        // this driver's % share of the fare; null → business default
addCol('bookings', 'pay_mode', 'TEXT');                             // online | cash | company — who received the fare money
addCol('bookings', 'driver_payout', 'INTEGER NOT NULL DEFAULT 0');  // amount the driver earns for this trip
addCol('bookings', 'driver_settled_at', 'TEXT');                    // when the owner settled this trip with the driver

// V2 marketplace — vendors own cars and set their own per-km price. Each car is one row in `vehicles` (vendor_id links it).
db.exec(`CREATE TABLE IF NOT EXISTS vendors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_enc TEXT, phone_enc TEXT, email_enc TEXT,
  phone_hash TEXT UNIQUE, email_hash TEXT,
  password_hash TEXT NOT NULL,
  company_name TEXT, gstin TEXT,
  status TEXT NOT NULL DEFAULT 'active',          -- active | suspended (owner can gate)
  wallet_balance INTEGER NOT NULL DEFAULT 0,       -- paise-free rupees; used later by the wallet module
  created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login_at TEXT
);`);
addCol('vehicles', 'vendor_id', 'INTEGER REFERENCES vendors(id)');  // null = owner's own (in-house) car
addCol('vehicles', 'price_per_km', 'REAL');                         // vendor's per-km rate (₹, GST-inclusive); null = use the standard rate card

// V2 driver duty app — driver login accounts (separate from partner.js's `drivers` applications table).
// A driver is linked to trips by their mobile (matches vehicles.driver_phone).
db.exec(`CREATE TABLE IF NOT EXISTS driver_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_enc TEXT, phone_enc TEXT,
  phone_hash TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',            -- active | suspended
  rating_sum INTEGER NOT NULL DEFAULT 0, rating_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login_at TEXT
);`);
addCol('bookings', 'driver_enroute_at', 'TEXT');   // driver tapped "Start duty / go for pickup"
addCol('bookings', 'driver_arrived_at', 'TEXT');   // driver tapped "Arrived"
addCol('bookings', 'cust_rating', 'INTEGER');      // 1–5, customer rates the ride/driver
addCol('bookings', 'cust_review', 'TEXT');
addCol('bookings', 'driver_rating', 'INTEGER');    // 1–5, driver rates the customer
addCol('bookings', 'driver_review', 'TEXT');

// WhatsApp booking engine: one conversation state row per customer phone.
db.exec(`CREATE TABLE IF NOT EXISTS wa_sessions (
  phone TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  data_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);`);

// B2B: corporate accounts. Employees are linked by mobile (HMAC hash); company bookings are billed monthly.
db.exec(`
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, gstin TEXT, address TEXT, state TEXT,
  email TEXT, phone TEXT,
  credit_limit INTEGER NOT NULL DEFAULT 50000,   -- max unpaid amount; 0 = no limit
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS company_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  phone_hash TEXT UNIQUE NOT NULL,                -- one company per mobile number
  name_enc TEXT, phone_enc TEXT,
  role TEXT NOT NULL DEFAULT 'booker',            -- admin | booker
  added_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS company_statements (
  company_id INTEGER NOT NULL REFERENCES companies(id), month TEXT NOT NULL,
  paid_at TEXT, paid_ref TEXT, PRIMARY KEY (company_id, month)
);
`);
// Shareable live-tracking link (one per booking/ride) and when it was sent out
addCol('bookings', 'share_token', 'TEXT');
addCol('bookings', 'live_sent_at', 'TEXT');
addCol('bookings', 'live_wa_at', 'TEXT'); // shared manually from the owner's own WhatsApp (free)
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_bookings_share_token ON bookings(share_token)');
addCol('bookings', 'company_id', 'INTEGER REFERENCES companies(id)');
addCol('bookings', 'billing', "TEXT NOT NULL DEFAULT 'personal'"); // personal | company
db.exec('CREATE INDEX IF NOT EXISTS ix_bookings_company ON bookings(company_id);');

// Demo vehicle so tracking works out of the box. Replace with real fleet via Admin → Fleet.
// In production its GPS device ID is long and random, because the ID is what authorises position updates.
const count = db.prepare('SELECT COUNT(*) c FROM vehicles').get().c;
if (!count) {
  const deviceId = process.env.NODE_ENV === 'production' ? 'dz-' + require('crypto').randomBytes(8).toString('hex') : 'dzire01';
  db.prepare(`INSERT INTO vehicles (number, model, color, fuel, year, seats, gps_device_id, driver_name, driver_phone)
    VALUES (?,?,?,?,?,?,?,?,?)`).run('DL1CAB1234', 'Maruti Suzuki Dzire', 'Pearl White', 'CNG + Petrol', 2025, 4, deviceId, 'Demo Driver', '9876543210');
}

function nextCounter(name) {
  db.prepare('INSERT INTO counters(name, value) VALUES(?, 0) ON CONFLICT(name) DO NOTHING').run(name);
  db.prepare('UPDATE counters SET value = value + 1 WHERE name = ?').run(name);
  return db.prepare('SELECT value FROM counters WHERE name = ?').get(name).value;
}

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { db, dataDir, nextCounter, tx };
