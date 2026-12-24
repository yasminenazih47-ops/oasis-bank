'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const dbm = require('./db');
const { hashPassword, hashPasswordSync, verifyPassword } = require('./password');
const {
  ApiError, text, parseAmount, toInt, egp, like, validUsername, validPassword, EMAIL_RE, PHONE_RE,
} = require('./validate');

const ROOT = path.join(__dirname, '..');
const STATIC_DIR = path.join(ROOT, 'static');
const STAFF = ['admin', 'teller'];
const SESSION_TTL_SEC = 30 * 60;
const MAX_BODY = 64 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};
const PAGES = {
  '/': 'index.html', '/online': 'portal/index.html', '/staff': 'staff/index.html',
  '/sw.js': 'sw.js',                        
  '/manifest.webmanifest': 'manifest.webmanifest',
};
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  "font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const LIKE_ESC = " ESCAPE '\\' ";

function createApp(opts = {}) {
  const dbPath = opts.dbPath || process.env.BANK_DB || path.join(ROOT, 'bank.db');
  const db = dbm.openDb(dbPath);
  dbm.initDb(db);

  const config = {
    bankName: 'بنك الواحة التعليمي', loanAnnualRate: 0.14,
    transferLimit: 100_000, dailyTransferLimit: 200_000, 
    loanMin: 5_000, loanMax: 1_000_000, monthsMin: 6, monthsMax: 84,
    maxLoginFails: 5, loginWindowMs: 5 * 60 * 1000,
  };
  const secureCookie = process.env.BANK_HTTPS === '1';
  const DUMMY_HASH = hashPasswordSync('dummy-password-for-timing');
  const loginFails = new Map();
  const contactHits = new Map();

  const all = (sql, ...p) => db.prepare(sql).all(...p);
  const get = (sql, ...p) => db.prepare(sql).get(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const tx = fn => dbm.transaction(db, fn);
  const sha = t => crypto.createHash('sha256').update(t).digest('hex');
  const recent = (map, key, windowMs) => {
    const hits = (map.get(key) || []).filter(t => Date.now() - t < windowMs);
    map.set(key, hits);
    return hits;
  };

  /* ───────── مساعدات ───────── */
  function audit(user, action, details = '', ip = null) {
    run('INSERT INTO audit_log(user_id,username,action,details,ip,created_at) VALUES(?,?,?,?,?,?)',
      user ? user.id : null, user ? user.username : null, action, details, ip, dbm.now());
  }

  function applyOrFail(...args) {
    try { return dbm.applyTx(db, ...args); } catch (e) {
      if (e instanceof dbm.InsufficientFunds) throw new ApiError('الرصيد غير كافٍ');
      throw e;
    }
  }

  const publicUser = u => ({
    id: u.id, username: u.username, full_name: u.full_name, role: u.role, phone: u.phone,
    email: u.email, national_id: u.national_id, address: u.address,
  });
  const accountJson = a => ({
    id: a.id, account_number: a.account_number, type: a.type, balance: egp(a.balance),
    status: a.status, created_at: a.created_at,
  });
  const txJson = t => {
    const o = {
      id: t.id, type: t.type, amount: egp(t.amount), balance_after: egp(t.balance_after),
      counterparty: t.counterparty, description: t.description, created_at: t.created_at,
    };
    if ('account_number' in t) o.account_number = t.account_number;
    if ('customer_name' in t) o.customer_name = t.customer_name;
    return o;
  };
  const loanJson = r => {
    const o = {
      id: r.id, amount: egp(r.amount), months: r.months, annual_rate: r.annual_rate,
      monthly_payment: egp(r.monthly_payment), purpose: r.purpose, status: r.status,
      decision_note: r.decision_note, created_at: r.created_at, decided_at: r.decided_at,
      account_number: r.account_number,
    };
    if ('customer_name' in r) o.customer_name = r.customer_name;
    return o;
  };
  const customerJson = (u, extra = {}) => ({
    id: u.id, username: u.username, full_name: u.full_name, national_id: u.national_id, phone: u.phone,
    email: u.email, address: u.address, active: u.active, created_at: u.created_at, ...extra,
  });

 
  const cookieStr = (token, maxAge) =>
    `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;
  const readCookie = req => {
    const m = /(?:^|;\s*)sid=([0-9a-f]{64})/.exec(req.headers.cookie || '');
    return m ? m[1] : null;
  };

  function startSession(ctx, userId) {
    const old = readCookie(ctx.req);
    if (old) run('DELETE FROM sessions WHERE token_hash=?', sha(old));
    run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
    const token = crypto.randomBytes(32).toString('hex');
    run('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)', sha(token), userId, Date.now() + SESSION_TTL_SEC * 1000);
    ctx.cookieOut = cookieStr(token, SESSION_TTL_SEC);
  }

  function authenticate(ctx, roles) {
    const token = readCookie(ctx.req);
    if (!token) throw new ApiError('يجب تسجيل الدخول', 401);
    const hash = sha(token);
    const s = get('SELECT * FROM sessions WHERE token_hash=?', hash);
    if (!s || s.expires_at < Date.now()) {
      if (s) run('DELETE FROM sessions WHERE token_hash=?', hash);
      ctx.cookieOut = cookieStr('', 0);
      throw new ApiError('يجب تسجيل الدخول', 401);
    }
    const u = get('SELECT * FROM users WHERE id=?', s.user_id);
    if (!u || !u.active) {
      run('DELETE FROM sessions WHERE token_hash=?', hash);
      ctx.cookieOut = cookieStr('', 0);
      throw new ApiError('انتهت الجلسة، سجّل الدخول من جديد', 401);
    }
    if (roles.length && !roles.includes(u.role)) throw new ApiError('ليس لديك صلاحية لهذا الإجراء', 403);
    // تمديد الجلسة مع كل نشاط
    run('UPDATE sessions SET expires_at=? WHERE token_hash=?', Date.now() + SESSION_TTL_SEC * 1000, hash);
    ctx.cookieOut = cookieStr(token, SESSION_TTL_SEC);
    ctx.user = u;
    ctx.sessionHash = hash;
  }


  const routes = [];

  function route(method, pattern, auth, handler) {
    const re = new RegExp('^' + pattern.replace(/:\w+/g, '(\\d+)') + '$');
    const keys = [...pattern.matchAll(/:(\w+)/g)].map(m => m[1]);
    routes.push({ method, re, keys, auth, handler });
  }


  route('GET', '/api/public/info', null, () => ({
    bank_name: config.bankName, loan_annual_rate: config.loanAnnualRate,
    loan_min: config.loanMin, loan_max: config.loanMax, months_min: config.monthsMin, months_max: config.monthsMax,
    branches: all('SELECT name,city,address,phone,hours FROM branches ORDER BY id'),
  }));

  route('POST', '/api/public/contact', null, ctx => {
    if (recent(contactHits, ctx.ip, 600_000).length >= 5) throw new ApiError('أرسلت رسائل كثيرة، حاول لاحقًا', 429);
    const d = ctx.body();
    const name = text(d, 'name', 'الاسم', { min: 2, max: 80 });
    const email = text(d, 'email', 'البريد الإلكتروني', { max: 120 });
    if (!EMAIL_RE.test(email)) throw new ApiError('البريد الإلكتروني غير صالح');
    const phone = text(d, 'phone', 'الهاتف', { required: false, max: 20 });
    if (phone && !PHONE_RE.test(phone)) throw new ApiError('رقم الهاتف غير صالح');
    const subject = text(d, 'subject', 'الموضوع', { min: 3, max: 120 });
    const message = text(d, 'message', 'الرسالة', { min: 10, max: 1000 });
    run('INSERT INTO contact_messages(name,email,phone,subject,message,created_at) VALUES(?,?,?,?,?,?)',
      name, email, phone || null, subject, message, dbm.now());
    contactHits.get(ctx.ip).push(Date.now());
    return [201, { ok: true }];
  });

  /* ───────── المصادقة ───────── */
  route('POST', '/api/auth/login', null, async ctx => {
    const d = ctx.body();
    const username = text(d, 'username', 'اسم المستخدم', { max: 50 });
    const password = d.password;
    if (typeof password !== 'string' || !password || password.length > 128) throw new ApiError('كلمة المرور مطلوبة');
    const portal = d.portal;
    if (portal !== 'staff' && portal !== 'customer') throw new ApiError('بوابة غير معروفة');

    const key = `${ctx.ip}|${username.toLowerCase()}`;
    if (recent(loginFails, key, config.loginWindowMs).length >= config.maxLoginFails) {
      throw new ApiError('محاولات خاطئة كثيرة. حاول بعد بضع دقائق.', 429);
    }
    const u = get('SELECT * FROM users WHERE username=?', username);
    // نفحص كلمة مرور وهمية إن لم يوجد المستخدم لتقليل الفارق الزمني
    const ok = await verifyPassword(password, u ? u.password_hash : DUMMY_HASH) && !!u;
    const allowed = portal === 'staff' ? STAFF : ['customer'];
    if (!(ok && u.active && allowed.includes(u.role))) {
      loginFails.get(key).push(Date.now());
      audit(null, 'login_failed', `username=${username} portal=${portal}`, ctx.ip);
      throw new ApiError('اسم المستخدم أو كلمة المرور غير صحيحة', 401);
    }
    loginFails.delete(key);
    startSession(ctx, u.id);
    audit(u, 'login', `portal=${portal}`, ctx.ip);
    return { user: publicUser(u) };
  });

  route('POST', '/api/auth/logout', null, ctx => {
    const token = readCookie(ctx.req);
    if (token) {
      const s = get('SELECT user_id FROM sessions WHERE token_hash=?', sha(token));
      if (s) {
        audit(get('SELECT * FROM users WHERE id=?', s.user_id), 'logout', '', ctx.ip);
        run('DELETE FROM sessions WHERE token_hash=?', sha(token));
      }
    }
    ctx.cookieOut = cookieStr('', 0);
    return { ok: true };
  });

  route('GET', '/api/auth/me', [], ctx => ({ user: publicUser(ctx.user) }));

  route('POST', '/api/auth/change-password', [], async ctx => {
    const d = ctx.body();
    if (typeof d.current_password !== 'string' || !(await verifyPassword(d.current_password, ctx.user.password_hash))) {
      throw new ApiError('كلمة المرور الحالية غير صحيحة', 403);
    }
    const next = validPassword(d.new_password);
    if (next === d.current_password) throw new ApiError('كلمة المرور الجديدة يجب أن تختلف عن الحالية');
    const hash = await hashPassword(next);
    run('UPDATE users SET password_hash=? WHERE id=?', hash, ctx.user.id);
    run('DELETE FROM sessions WHERE user_id=? AND token_hash!=?', ctx.user.id, ctx.sessionHash);   // إنهاء الجلسات الأخرى
    audit(ctx.user, 'change_password', '', ctx.ip);
    return { ok: true };
  });

  /* ───────── بوابة العملاء ───────── */
  route('GET', '/api/me/accounts', ['customer'], ctx => ({
    accounts: all("SELECT * FROM accounts WHERE customer_id=? AND status!='closed' ORDER BY id", ctx.user.id).map(accountJson),
  }));

  route('GET', '/api/me/accounts/:id/transactions', ['customer'], ctx => {
    const acc = get('SELECT * FROM accounts WHERE id=? AND customer_id=?', ctx.params.id, ctx.user.id);
    if (!acc) throw new ApiError('الحساب غير موجود', 404);
    return {
      account: accountJson(acc),
      transactions: all('SELECT * FROM transactions WHERE account_id=? ORDER BY id DESC LIMIT 200', acc.id).map(txJson),
    };
  });

  route('POST', '/api/me/transfer', ['customer'], ctx => {
    const d = ctx.body();
    const fromId = toInt(d.from_account_id, 'الحساب المحوَّل منه');
    const toNumber = text(d, 'to_account_number', 'رقم حساب المستفيد', { max: 20 });
    if (!/^\d{12}$/.test(toNumber)) throw new ApiError('رقم الحساب يجب أن يتكون من 12 رقمًا');
    const amount = parseAmount(d.amount, 'المبلغ', config.transferLimit);
    const desc = text(d, 'description', 'البيان', { required: false, max: 120 }) || 'تحويل';
    const today = dbm.now().slice(0, 10);

    return tx(() => {
      const src = get('SELECT * FROM accounts WHERE id=? AND customer_id=?', fromId, ctx.user.id);
      if (!src) throw new ApiError('الحساب المحوَّل منه غير موجود', 404);
      if (src.status !== 'active') throw new ApiError('حسابك غير نشط، تواصل مع البنك');
      const dst = get('SELECT a.*, u.full_name FROM accounts a JOIN users u ON u.id=a.customer_id WHERE a.account_number=?', toNumber);
      if (!dst || dst.status !== 'active') throw new ApiError('حساب المستفيد غير موجود أو غير نشط', 404);
      if (dst.id === src.id) throw new ApiError('لا يمكن التحويل إلى نفس الحساب');
      const spent = get(
        "SELECT COALESCE(SUM(t.amount),0) AS s FROM transactions t JOIN accounts a ON a.id=t.account_id " +
        "WHERE a.customer_id=? AND t.type='transfer_out' AND substr(t.created_at,1,10)=?", ctx.user.id, today).s;
      if (spent + amount > config.dailyTransferLimit * 100) {
        throw new ApiError(`تجاوزت الحد اليومي للتحويلات (${config.dailyTransferLimit.toLocaleString('en-US')} جنيه)`);
      }
      const when = dbm.now();
      const out = applyOrFail(src.id, 'transfer_out', amount, desc, `${dst.account_number} - ${dst.full_name}`, ctx.user.id, when);
      applyOrFail(dst.id, 'transfer_in', amount, desc, `${src.account_number} - ${ctx.user.full_name}`, ctx.user.id, when);
      audit(ctx.user, 'transfer', `from=${src.account_number} to=${dst.account_number} amount=${egp(amount)}`, ctx.ip);
      return [201, { receipt: {
        reference: out.id, from_account: src.account_number, to_account: dst.account_number, to_name: dst.full_name,
        amount: egp(amount), balance: egp(out.balance), description: desc, created_at: when,
      } }];
    });
  });

  route('GET', '/api/me/loans', ['customer'], ctx => ({
    loans: all('SELECT l.*, a.account_number FROM loans l JOIN accounts a ON a.id=l.account_id WHERE l.customer_id=? ORDER BY l.id DESC',
      ctx.user.id).map(loanJson),
  }));

  route('POST', '/api/me/loans', ['customer'], ctx => {
    const d = ctx.body();
    const accountId = toInt(d.account_id, 'حساب الصرف');
    const amount = parseAmount(d.amount, 'مبلغ القرض', config.loanMax);
    if (amount < config.loanMin * 100) throw new ApiError(`الحد الأدنى للقرض ${config.loanMin.toLocaleString('en-US')} جنيه`);
    const months = toInt(d.months, 'مدة القرض');
    if (months < config.monthsMin || months > config.monthsMax) {
      throw new ApiError(`مدة القرض بين ${config.monthsMin} و${config.monthsMax} شهرًا`);
    }
    const purpose = text(d, 'purpose', 'الغرض من القرض', { min: 3, max: 200 });
    return tx(() => {
      const acc = get('SELECT * FROM accounts WHERE id=? AND customer_id=?', accountId, ctx.user.id);
      if (!acc || acc.status !== 'active') throw new ApiError('حساب الصرف غير صالح');
      if (get("SELECT COUNT(*) AS n FROM loans WHERE customer_id=? AND status='pending'", ctx.user.id).n >= 2) {
        throw new ApiError('لديك طلبان معلّقان بالفعل، انتظر البت فيهما');
      }
      const pmt = dbm.monthlyPayment(amount, months, config.loanAnnualRate);
      const r = run('INSERT INTO loans(customer_id,account_id,amount,months,annual_rate,monthly_payment,purpose,created_at) VALUES(?,?,?,?,?,?,?,?)',
        ctx.user.id, accountId, amount, months, config.loanAnnualRate, pmt, purpose, dbm.now());
      audit(ctx.user, 'loan_apply', `loan=${r.lastInsertRowid} amount=${egp(amount)} months=${months}`, ctx.ip);
      return [201, { id: Number(r.lastInsertRowid), monthly_payment: egp(pmt) }];
    });
  });

  /* ───────── لوحة الإدارة: إحصاءات ───────── */
  route('GET', '/api/staff/stats', STAFF, () => {
    const n = (sql, ...p) => Object.values(get(sql, ...p))[0];
    const today = dbm.now().slice(0, 10);
    const volTypes = "type IN ('deposit','withdraw','transfer_out')";
    const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() - (6 - i) * 86_400_000).toISOString().slice(0, 10));
    const perDay = Object.fromEntries(all(
      `SELECT substr(created_at,1,10) AS d, SUM(amount) AS v FROM transactions WHERE ${volTypes} AND substr(created_at,1,10)>=? GROUP BY d`,
      days[0]).map(r => [r.d, r.v]));
    return {
      customers: n("SELECT COUNT(*) FROM users WHERE role='customer'"),
      accounts: n("SELECT COUNT(*) FROM accounts WHERE status!='closed'"),
      total_deposits: egp(n("SELECT COALESCE(SUM(balance),0) FROM accounts WHERE status!='closed'")),
      pending_loans: n("SELECT COUNT(*) FROM loans WHERE status='pending'"),
      unread_messages: n('SELECT COUNT(*) FROM contact_messages WHERE is_read=0'),
      today_count: n(`SELECT COUNT(*) FROM transactions WHERE ${volTypes} AND substr(created_at,1,10)=?`, today),
      today_volume: egp(n(`SELECT COALESCE(SUM(amount),0) FROM transactions WHERE ${volTypes} AND substr(created_at,1,10)=?`, today)),
      daily: days.map(d => ({ date: d, volume: egp(perDay[d] || 0) })),
    };
  });

  /* ───────── لوحة الإدارة: العملاء ───────── */
  /** يتحقق من بيانات مستخدم جديد ويرجع القيم (المستدعي يشفّر كلمة المرور ثم يُدخل داخل معاملة). */
  function validateNewUser(role, d) {
    const isCustomer = role === 'customer';
    const nationalId = text(d, 'national_id', 'الرقم القومي', { required: isCustomer, max: 14 });
    if (nationalId && !/^\d{14}$/.test(nationalId)) throw new ApiError('الرقم القومي يجب أن يتكون من 14 رقمًا');
    const phone = text(d, 'phone', 'الهاتف', { required: isCustomer, max: 20 });
    if (phone && !PHONE_RE.test(phone)) throw new ApiError('رقم الهاتف غير صالح');
    const email = text(d, 'email', 'البريد الإلكتروني', { required: false, max: 120 });
    if (email && !EMAIL_RE.test(email)) throw new ApiError('البريد الإلكتروني غير صالح');
    return {
      username: validUsername(d.username), password: validPassword(d.password), role,
      fullName: text(d, 'full_name', 'الاسم الكامل', { min: 3, max: 80 }),
      nationalId: nationalId || null, phone: phone || null, email: email || null,
      address: text(d, 'address', 'العنوان', { required: false, max: 200 }) || null,
    };
  }
  function insertUser(v, hash) {
    try {
      return Number(run(
        'INSERT INTO users(username,password_hash,role,full_name,national_id,phone,email,address,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
        v.username, hash, v.role, v.fullName, v.nationalId, v.phone, v.email, v.address, dbm.now()).lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new ApiError('اسم المستخدم أو الرقم القومي مستخدم بالفعل', 409);
      throw e;
    }
  }
  function customerOr404(id) {
    const u = get("SELECT * FROM users WHERE id=? AND role='customer'", id);
    if (!u) throw new ApiError('العميل غير موجود', 404);
    return u;
  }

  route('GET', '/api/staff/customers', STAFF, ctx => {
    const q = (ctx.query.get('q') || '').trim().slice(0, 50);
    const l = like(q);
    const rows = all(
      'SELECT u.*, COUNT(a.id) AS accounts_count, COALESCE(SUM(a.balance),0) AS total_balance FROM users u ' +
      "LEFT JOIN accounts a ON a.customer_id=u.id AND a.status!='closed' WHERE u.role='customer' AND (?='' " +
      `OR u.full_name LIKE ?${LIKE_ESC} OR u.username LIKE ?${LIKE_ESC} OR u.national_id LIKE ?${LIKE_ESC} OR u.phone LIKE ?${LIKE_ESC}) ` +
      'GROUP BY u.id ORDER BY u.id DESC LIMIT 200', q, l, l, l, l);
    return { customers: rows.map(r => customerJson(r, { accounts_count: r.accounts_count, total_balance: egp(r.total_balance) })) };
  });

  route('POST', '/api/staff/customers', STAFF, async ctx => {
    const v = validateNewUser('customer', ctx.body());
    const hash = await hashPassword(v.password);
    return tx(() => {
      const id = insertUser(v, hash);
      audit(ctx.user, 'customer_create', `customer=${v.username}`, ctx.ip);
      return [201, { id }];
    });
  });

  route('GET', '/api/staff/customers/:id', STAFF, ctx => {
    const u = customerOr404(ctx.params.id);
    return { customer: customerJson(u), accounts: all('SELECT * FROM accounts WHERE customer_id=? ORDER BY id', u.id).map(accountJson) };
  });

  route('PUT', '/api/staff/customers/:id', STAFF, async ctx => {
    const d = ctx.body();
    const u = customerOr404(ctx.params.id);
    const fullName = text(d, 'full_name', 'الاسم الكامل', { min: 3, max: 80 });
    const phone = text(d, 'phone', 'الهاتف', { max: 20 });
    if (!PHONE_RE.test(phone)) throw new ApiError('رقم الهاتف غير صالح');
    const email = text(d, 'email', 'البريد الإلكتروني', { required: false, max: 120 });
    if (email && !EMAIL_RE.test(email)) throw new ApiError('البريد الإلكتروني غير صالح');
    const address = text(d, 'address', 'العنوان', { required: false, max: 200 });
    const hasActive = 'active' in d;
    if ((hasActive || d.new_password) && ctx.user.role !== 'admin') throw new ApiError('هذا الإجراء للمدير فقط', 403);
    const newHash = d.new_password ? await hashPassword(validPassword(d.new_password)) : null;

    return tx(() => {
      run('UPDATE users SET full_name=?, phone=?, email=?, address=? WHERE id=?', fullName, phone, email || null, address || null, u.id);
      if (hasActive) {
        run('UPDATE users SET active=? WHERE id=?', d.active ? 1 : 0, u.id);
        audit(ctx.user, 'customer_active', `customer=${u.username} active=${!!d.active}`, ctx.ip);
      }
      if (newHash) {
        run('UPDATE users SET password_hash=? WHERE id=?', newHash, u.id);
        run('DELETE FROM sessions WHERE user_id=?', u.id);
        audit(ctx.user, 'customer_reset_password', `customer=${u.username}`, ctx.ip);
      }
      audit(ctx.user, 'customer_update', `customer=${u.username}`, ctx.ip);
      return { ok: true };
    });
  });

  route('POST', '/api/staff/customers/:id/accounts', STAFF, ctx => {
    const d = ctx.body();
    if (d.type !== 'savings' && d.type !== 'current') throw new ApiError('نوع الحساب غير صالح');
    const hasInitial = ![undefined, null, '', 0, '0'].includes(d.initial_deposit);
    const initial = hasInitial ? parseAmount(d.initial_deposit, 'الإيداع الافتتاحي') : 0;
    return tx(() => {
      const u = customerOr404(ctx.params.id);
      if (!u.active) throw new ApiError('حساب العميل معطّل');
      const number = dbm.newAccountNumber(db);
      const r = run("INSERT INTO accounts(account_number,customer_id,type,balance,status,created_at) VALUES(?,?,?,0,'active',?)",
        number, u.id, d.type, dbm.now());
      const id = Number(r.lastInsertRowid);
      if (hasInitial) applyOrFail(id, 'deposit', initial, 'إيداع افتتاحي', null, ctx.user.id);
      audit(ctx.user, 'account_open', `account=${number} customer=${u.username} type=${d.type}`, ctx.ip);
      return [201, { id, account_number: number }];
    });
  });

  /* ───────── لوحة الإدارة: الحسابات والمعاملات ───────── */
  route('GET', '/api/staff/accounts', STAFF, ctx => {
    const q = (ctx.query.get('q') || '').trim().slice(0, 50);
    const l = like(q);
    const rows = all(
      'SELECT a.*, u.full_name AS customer_name, u.id AS cid FROM accounts a JOIN users u ON u.id=a.customer_id ' +
      `WHERE (?='' OR a.account_number LIKE ?${LIKE_ESC} OR u.full_name LIKE ?${LIKE_ESC}) ORDER BY a.id DESC LIMIT 200`, q, l, l);
    return { accounts: rows.map(r => ({ ...accountJson(r), customer_name: r.customer_name, customer_id: r.cid })) };
  });

  route('PATCH', '/api/staff/accounts/:id', ['admin'], ctx => {
    const status = ctx.body().status;
    if (!['active', 'frozen', 'closed'].includes(status)) throw new ApiError('حالة غير صالحة');
    return tx(() => {
      const acc = get('SELECT * FROM accounts WHERE id=?', ctx.params.id);
      if (!acc) throw new ApiError('الحساب غير موجود', 404);
      if (acc.status === 'closed') throw new ApiError('الحساب مغلق نهائيًا');
      if (status === 'closed' && acc.balance !== 0) throw new ApiError('لا يمكن إغلاق حساب رصيده غير صفري');
      run('UPDATE accounts SET status=? WHERE id=?', status, acc.id);
      audit(ctx.user, 'account_status', `account=${acc.account_number} ${acc.status}->${status}`, ctx.ip);
      return { ok: true };
    });
  });

  function cashOperation(kind) {
    return ctx => {
      const d = ctx.body();
      const amount = parseAmount(d.amount, 'المبلغ', 500_000);
      const desc = text(d, 'description', 'البيان', { required: false, max: 120 }) || (kind === 'deposit' ? 'إيداع نقدي' : 'سحب نقدي');
      return tx(() => {
        const acc = get('SELECT * FROM accounts WHERE id=?', ctx.params.id);
        if (!acc) throw new ApiError('الحساب غير موجود', 404);
        if (acc.status !== 'active') throw new ApiError('الحساب غير نشط');
        const r = applyOrFail(acc.id, kind, amount, desc, null, ctx.user.id);
        audit(ctx.user, kind, `account=${acc.account_number} amount=${egp(amount)}`, ctx.ip);
        return [201, { balance: egp(r.balance), reference: r.id }];
      });
    };
  }
  route('POST', '/api/staff/accounts/:id/deposit', STAFF, cashOperation('deposit'));
  route('POST', '/api/staff/accounts/:id/withdraw', STAFF, cashOperation('withdraw'));

  route('GET', '/api/staff/transactions', STAFF, ctx => {
    const number = (ctx.query.get('account') || '').trim().slice(0, 20);
    const limit = Math.max(1, Math.min(parseInt(ctx.query.get('limit') || '200', 10) || 200, 200));
    return {
      transactions: all(
        'SELECT t.*, a.account_number, u.full_name AS customer_name FROM transactions t JOIN accounts a ON a.id=t.account_id ' +
        "JOIN users u ON u.id=a.customer_id WHERE (?='' OR a.account_number=?) ORDER BY t.id DESC LIMIT ?", number, number, limit).map(txJson),
    };
  });

  /* ───────── لوحة الإدارة: القروض ───────── */
  route('GET', '/api/staff/loans', STAFF, ctx => {
    const status = ctx.query.get('status') || '';
    if (!['', 'pending', 'approved', 'rejected'].includes(status)) throw new ApiError('حالة غير صالحة');
    return {
      loans: all(
        'SELECT l.*, a.account_number, u.full_name AS customer_name FROM loans l JOIN accounts a ON a.id=l.account_id ' +
        "JOIN users u ON u.id=l.customer_id WHERE (?='' OR l.status=?) ORDER BY (l.status='pending') DESC, l.id DESC LIMIT 200",
        status, status).map(loanJson),
    };
  });

  route('POST', '/api/staff/loans/:id/decision', ['admin'], ctx => {
    const d = ctx.body();
    if (d.decision !== 'approve' && d.decision !== 'reject') throw new ApiError('قرار غير صالح');
    const note = text(d, 'note', 'ملاحظة', { required: d.decision === 'reject', max: 200 });
    return tx(() => {
      const loan = get('SELECT * FROM loans WHERE id=?', ctx.params.id);
      if (!loan) throw new ApiError('الطلب غير موجود', 404);
      if (loan.status !== 'pending') throw new ApiError('تم البت في هذا الطلب مسبقًا');
      if (d.decision === 'approve') {
        const acc = get('SELECT * FROM accounts WHERE id=?', loan.account_id);
        if (acc.status !== 'active') throw new ApiError('حساب الصرف غير نشط، لا يمكن الموافقة');
        applyOrFail(acc.id, 'deposit', loan.amount, `صرف قرض رقم ${loan.id}`, null, ctx.user.id);
      }
      run('UPDATE loans SET status=?, decided_by=?, decision_note=?, decided_at=? WHERE id=?',
        d.decision === 'approve' ? 'approved' : 'rejected', ctx.user.id, note || null, dbm.now(), loan.id);
      audit(ctx.user, `loan_${d.decision}`, `loan=${loan.id} amount=${egp(loan.amount)}`, ctx.ip);
      return { ok: true };
    });
  });

  /* ───────── لوحة الإدارة: الرسائل والموظفون والتدقيق ───────── */
  route('GET', '/api/staff/messages', STAFF, () => ({ messages: all('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 200') }));
  route('POST', '/api/staff/messages/:id/read', STAFF, ctx => {
    run('UPDATE contact_messages SET is_read=1 WHERE id=?', ctx.params.id);
    return { ok: true };
  });

  route('GET', '/api/staff/employees', ['admin'], () => ({
    employees: all("SELECT * FROM users WHERE role IN ('admin','teller') ORDER BY id").map(r => customerJson(r, { role: r.role })),
  }));

  route('POST', '/api/staff/employees', ['admin'], async ctx => {
    const d = ctx.body();
    if (!STAFF.includes(d.role)) throw new ApiError('الدور غير صالح');
    const v = validateNewUser(d.role, d);
    const hash = await hashPassword(v.password);
    return tx(() => {
      const id = insertUser(v, hash);
      audit(ctx.user, 'employee_create', `employee=${v.username} role=${d.role}`, ctx.ip);
      return [201, { id }];
    });
  });

  route('PATCH', '/api/staff/employees/:id', ['admin'], async ctx => {
    const d = ctx.body();
    const u = get("SELECT * FROM users WHERE id=? AND role IN ('admin','teller')", ctx.params.id);
    if (!u) throw new ApiError('الموظف غير موجود', 404);
    if ('active' in d && u.id === ctx.user.id && !d.active) throw new ApiError('لا يمكنك تعطيل حسابك بنفسك');
    const newHash = d.new_password ? await hashPassword(validPassword(d.new_password)) : null;
    return tx(() => {
      if ('active' in d) {
        run('UPDATE users SET active=? WHERE id=?', d.active ? 1 : 0, u.id);
        audit(ctx.user, 'employee_active', `employee=${u.username} active=${!!d.active}`, ctx.ip);
      }
      if (newHash) {
        run('UPDATE users SET password_hash=? WHERE id=?', newHash, u.id);
        run('DELETE FROM sessions WHERE user_id=? AND token_hash!=?', u.id, ctx.sessionHash);
        audit(ctx.user, 'employee_reset_password', `employee=${u.username}`, ctx.ip);
      }
      return { ok: true };
    });
  });

  route('GET', '/api/staff/audit', ['admin'], () => ({ entries: all('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200') }));

  /* ───────── معالجة الطلبات ───────── */
  const normIp = a => (a || '').replace(/^::ffff:/, '');

  function readBody(req) {
    return new Promise(resolve => {
      const chunks = [];
      let size = 0, tooBig = false;
      req.on('data', c => {
        size += c.length;
        if (size > MAX_BODY) tooBig = true; else chunks.push(c);
      });
      req.on('end', () => resolve({ raw: Buffer.concat(chunks).toString('utf8'), tooBig }));
      req.on('error', () => resolve({ raw: '', tooBig: false }));
    });
  }

  function send(ctx, status, body, contentType, extraHeaders = {}) {
    const { res } = ctx;
    res.writeHead(status, {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': CSP,
      ...(ctx.isApi ? { 'Cache-Control': 'no-store' } : {}),
      ...(ctx.cookieOut ? { 'Set-Cookie': ctx.cookieOut } : {}),
      ...extraHeaders,
    });
    res.end(body);
  }
  const sendJson = (ctx, status, obj) => send(ctx, status, JSON.stringify(obj), 'application/json; charset=utf-8');

  async function serveStatic(ctx, rel) {
    const file = path.resolve(STATIC_DIR, rel);
    if (!file.startsWith(STATIC_DIR + path.sep)) throw new ApiError('غير موجود', 404);
    let data;
    try { data = await fs.readFile(file); } catch { throw new ApiError('غير موجود', 404); }
    send(ctx, 200, data, MIME[path.extname(file)] || 'application/octet-stream');
  }

  async function handle(req, res) {
    const ctx = {
      req, res, ip: normIp(req.socket.remoteAddress), url: new URL(req.url, 'http://localhost'),
      cookieOut: null, user: null, params: {}, isApi: false,
    };
    ctx.query = ctx.url.searchParams;
    try {
      const p = ctx.url.pathname;
      if ((req.method === 'GET' || req.method === 'HEAD') && PAGES[p]) return await serveStatic(ctx, PAGES[p]);
      if ((req.method === 'GET' || req.method === 'HEAD') && p.startsWith('/static/')) {
        return await serveStatic(ctx, decodeURIComponent(p.slice('/static/'.length)));
      }
      ctx.isApi = true;
      if (!p.startsWith('/api/')) throw new ApiError('غير موجود', 404);

      const { raw, tooBig } = await readBody(req);
      // اشتراط JSON في طلبات التعديل يمنع هجمات CSRF من النماذج العادية (مع SameSite=Lax على الكوكي)
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
          !/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) {
        throw new ApiError('يجب أن يكون الطلب بصيغة JSON', 415);
      }
      if (tooBig) throw new ApiError('حجم الطلب كبير جدًا', 413);
      let parsed;
      ctx.body = () => {
        if (parsed !== undefined) return parsed;
        let v;
        try { v = JSON.parse(raw); } catch { throw new ApiError('بيانات غير صالحة'); }
        if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new ApiError('بيانات غير صالحة');
        return (parsed = v);
      };

      let pathMatched = false;
      for (const r of routes) {
        const m = r.re.exec(p);
        if (!m) continue;
        pathMatched = true;
        if (r.method !== req.method) continue;
        r.keys.forEach((k, i) => { ctx.params[k] = Number(m[i + 1]); });
        if (r.auth) authenticate(ctx, r.auth);
        const out = await r.handler(ctx);
        return Array.isArray(out) ? sendJson(ctx, out[0], out[1]) : sendJson(ctx, 200, out);
      }
      throw new ApiError(pathMatched ? 'الطريقة غير مسموحة' : 'غير موجود', pathMatched ? 405 : 404);
    } catch (err) {
      if (err instanceof ApiError) return sendJson(ctx, err.status, { error: err.message });
      console.error('unhandled error:', err);
      return sendJson(ctx, 500, { error: 'حدث خطأ داخلي في الخادم' });
    }
  }

  const server = http.createServer((req, res) => { handle(req, res); });
  return {
    server, db, config, loginFails, contactHits,
    close() { return new Promise(resolve => server.close(() => { db.close(); resolve(); })); },
  };
}

module.exports = { createApp };
