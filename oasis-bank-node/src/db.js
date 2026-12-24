'use strict';
/* طبقة قاعدة البيانات (node:sqlite المدمجة).
 * - المبالغ تُخزَّن كأعداد صحيحة بالقروش.
 * - كل الحركات المالية تمر عبر applyTx. */
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { hashPasswordSync } = require('./password');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('admin','teller','customer')),
    full_name     TEXT NOT NULL,
    national_id   TEXT,
    phone         TEXT,
    email         TEXT,
    address       TEXT,
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_national_id ON users(national_id) WHERE national_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS accounts (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    account_number TEXT NOT NULL UNIQUE,
    customer_id    INTEGER NOT NULL REFERENCES users(id),
    type           TEXT NOT NULL CHECK (type IN ('savings','current')),
    balance        INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','frozen','closed')),
    created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_accounts_customer ON accounts(customer_id);

CREATE TABLE IF NOT EXISTS transactions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id    INTEGER NOT NULL REFERENCES accounts(id),
    type          TEXT NOT NULL CHECK (type IN ('deposit','withdraw','transfer_in','transfer_out')),
    amount        INTEGER NOT NULL CHECK (amount > 0),
    balance_after INTEGER NOT NULL,
    counterparty  TEXT,
    description   TEXT,
    created_by    INTEGER REFERENCES users(id),
    created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_tx_account ON transactions(account_id, id);
CREATE INDEX IF NOT EXISTS ix_tx_created ON transactions(created_at);

CREATE TABLE IF NOT EXISTS loans (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id     INTEGER NOT NULL REFERENCES users(id),
    account_id      INTEGER NOT NULL REFERENCES accounts(id),
    amount          INTEGER NOT NULL CHECK (amount > 0),
    months          INTEGER NOT NULL,
    annual_rate     REAL NOT NULL,
    monthly_payment INTEGER NOT NULL,
    purpose         TEXT,
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    decided_by      INTEGER REFERENCES users(id),
    decision_note   TEXT,
    created_at      TEXT NOT NULL,
    decided_at      TEXT
);

CREATE TABLE IF NOT EXISTS contact_messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    email      TEXT NOT NULL,
    phone      TEXT,
    subject    TEXT NOT NULL,
    message    TEXT NOT NULL,
    is_read    INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS branches (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    name    TEXT NOT NULL,
    city    TEXT NOT NULL,
    address TEXT NOT NULL,
    phone   TEXT,
    hours   TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER,
    username   TEXT,
    action     TEXT NOT NULL,
    details    TEXT,
    ip         TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    expires_at INTEGER NOT NULL
);
`;

class InsufficientFunds extends Error {}

/** الوقت الحالي UTC بصيغة ISO (يتحول للتوقيت المحلي في المتصفح). */
const now = (date = new Date()) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  return db;
}

/** معاملة ذرّية. الدالة الممرَّرة يجب أن تكون متزامنة (بدون await) حتى لا تتداخل الطلبات. */
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function monthlyPayment(principalCents, months, annualRate) {
  const r = annualRate / 12;
  return Math.round(principalCents * r / (1 - (1 + r) ** -months));
}

function newAccountNumber(db) {
  for (;;) {
    const number = '10' + String(crypto.randomInt(0, 1e10)).padStart(10, '0');
    if (!db.prepare('SELECT 1 FROM accounts WHERE account_number=?').get(number)) return number;
  }
}

/** ينفذ حركة على حساب (داخل معاملة). amount بالقروش وموجب. يرمي InsufficientFunds عند نقص الرصيد. */
function applyTx(db, accountId, type, amount, description = '', counterparty = null, createdBy = null, createdAt = null) {
  const row = db.prepare('SELECT balance FROM accounts WHERE id=?').get(accountId);
  const delta = type === 'deposit' || type === 'transfer_in' ? amount : -amount;
  const balance = row.balance + delta;
  if (balance < 0) throw new InsufficientFunds();
  db.prepare('UPDATE accounts SET balance=? WHERE id=?').run(balance, accountId);
  const r = db.prepare(
    'INSERT INTO transactions(account_id,type,amount,balance_after,counterparty,description,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)',
  ).run(accountId, type, amount, balance, counterparty, description, createdBy, createdAt || now());
  return { balance, id: Number(r.lastInsertRowid) };
}

function initDb(db) {
  db.exec(SCHEMA);
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) transaction(db, () => seed(db));
}

/** بيانات تجريبية لتشغيل المشروع فورًا (غيّر كلمات المرور في أي استخدام فعلي). */
function seed(db) {
  const addUser = (username, password, role, name, nid = null, phone = null, email = null, address = null) =>
    Number(db.prepare(
      'INSERT INTO users(username,password_hash,role,full_name,national_id,phone,email,address,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    ).run(username, hashPasswordSync(password), role, name, nid, phone, email, address, now()).lastInsertRowid);

  const admin = addUser('admin', 'admin123', 'admin', 'محمد عبد الرحمن (مدير النظام)', null, null, 'admin@oasis-bank.example');
  const teller = addUser('teller', 'teller123', 'teller', 'سارة محمود (أمين الصندوق)', null, null, 'teller@oasis-bank.example');
  const ahmed = addUser('ahmed', 'ahmed123', 'customer', 'أحمد حسن علي', '29901011234567', '01012345678', 'ahmed@example.com', '12 شارع النيل، الجيزة');
  const mona = addUser('mona', 'mona1234', 'customer', 'منى سعيد إبراهيم', '29505059876543', '01123456789', 'mona@example.com', '45 شارع الجمهورية، أسيوط');
  const youssef = addUser('youssef', 'youssef123', 'customer', 'يوسف خالد محمود', '30002021357924', '01234567890', null, '8 شارع سعد زغلول، الإسكندرية');

  const addAccount = (customer, type) => Number(db.prepare(
    "INSERT INTO accounts(account_number,customer_id,type,balance,status,created_at) VALUES(?,?,?,0,'active',?)",
  ).run(newAccountNumber(db), customer, type, now()).lastInsertRowid);
  const a1 = addAccount(ahmed, 'savings');
  const a2 = addAccount(ahmed, 'current');
  const a3 = addAccount(mona, 'current');
  const a4 = addAccount(youssef, 'savings');

  // حركات موزعة على آخر 7 أيام ليظهر الرسم البياني في لوحة المعلومات
  const ago = (days, hours) => now(new Date(Date.now() - (days * 24 + hours) * 3600 * 1000));
  const plan = [
    [a1, 'deposit', 100000, 'إيداع افتتاحي', 7, 3], [a1, 'deposit', 30000, 'إيداع نقدي', 5, 2], [a1, 'withdraw', 5000, 'سحب نقدي', 3, 4],
    [a2, 'deposit', 25000, 'إيداع افتتاحي', 7, 5], [a2, 'withdraw', 6500, 'سحب نقدي', 4, 1],
    [a3, 'deposit', 50000, 'إيداع افتتاحي', 6, 6], [a3, 'withdraw', 7700, 'سحب نقدي', 2, 3],
    [a4, 'deposit', 12000, 'إيداع افتتاحي', 6, 2], [a4, 'withdraw', 2200, 'سحب نقدي', 1, 5],
    [a2, 'deposit', 4000, 'إيداع نقدي', 0, 2],
  ];
  for (const [acc, type, egp, desc, days, hours] of plan) {
    applyTx(db, acc, type, egp * 100, desc, null, teller, ago(days, hours));
  }

  // تحويل تجريبي من حساب أحمد الجاري إلى حساب منى
  const num = id => db.prepare('SELECT account_number FROM accounts WHERE id=?').get(id).account_number;
  const when = ago(1, 2);
  applyTx(db, a2, 'transfer_out', 300000, 'سداد مستحقات', `${num(a3)} - منى سعيد إبراهيم`, ahmed, when);
  applyTx(db, a3, 'transfer_in', 300000, 'سداد مستحقات', `${num(a2)} - أحمد حسن علي`, ahmed, when);

  // طلب قرض معلّق
  db.prepare(
    "INSERT INTO loans(customer_id,account_id,amount,months,annual_rate,monthly_payment,purpose,status,created_at) VALUES(?,?,?,?,?,?,?,'pending',?)",
  ).run(mona, a3, 6000000, 24, 0.14, monthlyPayment(6000000, 24, 0.14), 'تجهيز عيادة', ago(0, 5));

  db.prepare('INSERT INTO contact_messages(name,email,phone,subject,message,created_at) VALUES(?,?,?,?,?,?)').run(
    'نورا أحمد', 'nora@example.com', '01098765432', 'استفسار عن فتح حساب',
    'أرغب في معرفة المستندات المطلوبة لفتح حساب توفير.', ago(0, 9));

  const branch = db.prepare('INSERT INTO branches(name,city,address,phone,hours) VALUES(?,?,?,?,?)');
  branch.run('الفرع الرئيسي', 'القاهرة', '15 شارع طلعت حرب، وسط البلد', '0227000001', 'الأحد - الخميس: 9 ص - 3 م');
  branch.run('فرع الإسكندرية', 'الإسكندرية', '22 طريق الحرية، سموحة', '0327000002', 'الأحد - الخميس: 9 ص - 3 م');
  branch.run('فرع أسيوط', 'أسيوط', '7 شارع الجمهورية', '0887000003', 'الأحد - الخميس: 9 ص - 2 م');

  db.prepare('INSERT INTO audit_log(user_id,username,action,details,ip,created_at) VALUES(?,?,?,?,?,?)')
    .run(admin, 'admin', 'system_seed', 'تم إنشاء البيانات التجريبية', '127.0.0.1', now());
}

module.exports = { openDb, initDb, transaction, applyTx, newAccountNumber, monthlyPayment, now, InsufficientFunds };
