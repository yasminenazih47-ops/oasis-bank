/* api-shim.js — نسخة ثابتة (GitHub Pages): يعترض كل نداءات fetch إلى /api/*
 * ويعيد بيانات تجريبية مطابقة لبيانات الخادم الأصلية. كل شيء داخل المتصفح، لا يوجد خادم. */
(function () {
  'use strict';
  var RAW = window.__OASIS_DEMO__;
  if (!RAW) { console.error('demo data missing'); return; }

  var SESSION_KEY = 'oasis-demo-uid';
  var origFetch = window.fetch.bind(window);
  var iso = function (ms) { return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z'); };
  var nowIso = function () { return iso(Date.now()); };
  var delta = Date.now() - new Date(RAW.captured_at).getTime();
  var shift = function (s) { return s ? iso(new Date(s).getTime() + delta) : s; };

  /* ── الحالة التجريبية (نسخة قابلة للتعديل في الذاكرة) ── */
  var S = JSON.parse(JSON.stringify(RAW));
  S.users.forEach(function (u) { u.created_at = shift(u.created_at); });
  S.accounts.forEach(function (a) { a.created_at = shift(a.created_at); });
  S.transactions.forEach(function (t) { t.created_at = shift(t.created_at); });
  S.loans.forEach(function (l) { l.created_at = shift(l.created_at); l.decided_at = shift(l.decided_at); });
  S.messages.forEach(function (m) { m.created_at = shift(m.created_at); });
  S.audit.forEach(function (e) { e.created_at = shift(e.created_at); });
  var seq = function (arr) { return arr.reduce(function (m, x) { return Math.max(m, x.id); }, 0); };
  var nextId = { user: seq(S.users), account: seq(S.accounts), tx: seq(S.transactions), loan: seq(S.loans), message: seq(S.messages), audit: seq(S.audit) };

  /* ── أدوات ── */
  function err(message, status) { var e = new Error(message); e.status = status || 400; return e; }
  function money(str) { return Number(str); }
  function toCents(str) { return Math.round(Number(str) * 100); }
  function fromCents(c) { return (c / 100).toFixed(2); }
  function round2(n) { return (Math.round(n * 100) / 100).toFixed(2); }
  function findUser(id) { return S.users.find(function (u) { return u.id === id; }) || null; }
  function byUsername(name) { var n = String(name || '').toLowerCase(); return S.users.find(function (u) { return u.username.toLowerCase() === n; }) || null; }
  function findAccount(id) { return S.accounts.find(function (a) { return a.id === Number(id); }) || null; }
  function acctByNumber(num) { return S.accounts.find(function (a) { return a.account_number === String(num); }) || null; }
  function pubUser(u) { return { id: u.id, username: u.username, full_name: u.full_name, role: u.role, phone: u.phone, email: u.email, national_id: u.national_id, address: u.address }; }
  function acctJson(a) { return { id: a.id, account_number: a.account_number, type: a.type, balance: a.balance, status: a.status, created_at: a.created_at }; }
  function txJson(t) {
    var o = { id: t.id, type: t.type, amount: t.amount, balance_after: t.balance_after, counterparty: t.counterparty, description: t.description, created_at: t.created_at };
    var a = findAccount(t.account_id), u = a && findUser(a.customer_id);
    if (a) { o.account_number = a.account_number; o.customer_name = u ? u.full_name : ''; }
    return o;
  }
  function loanJson(l) {
    var a = findAccount(l.account_id), u = findUser(l.customer_id);
    return { id: l.id, amount: l.amount, months: l.months, annual_rate: l.annual_rate, monthly_payment: l.monthly_payment,
      purpose: l.purpose, status: l.status, decision_note: l.decision_note, created_at: l.created_at, decided_at: l.decided_at,
      account_number: a ? a.account_number : '', customer_name: u ? u.full_name : '' };
  }
  function audit(user, action, details) {
    S.audit.push({ id: ++nextId.audit, user_id: user ? user.id : null, username: user ? user.username : null, action: action, details: details || '', ip: '127.0.0.1', created_at: nowIso() });
  }
  function applyTx(account, type, cents, description, counterparty, createdAt) {
    var balance = toCents(account.balance) + (type === 'deposit' || type === 'transfer_in' ? cents : -cents);
    if (balance < 0) throw err('الرصيد غير كافٍ');
    account.balance = fromCents(balance);
    var t = { id: ++nextId.tx, account_id: account.id, type: type, amount: fromCents(cents), balance_after: account.balance,
      counterparty: counterparty || null, description: description, created_at: createdAt || nowIso() };
    S.transactions.push(t);
    return t;
  }
  function needText(v, label, min, max) {
    var t = typeof v === 'string' ? v.trim() : '';
    if (!t) throw err('الحقل مطلوب: ' + label);
    if (min && t.length < min) throw err(label + ' قصير جدًا');
    if (max && t.length > max) throw err(label + ' طويل جدًا');
    return t;
  }
  function amountOf(v, label, maxEgp) {
    if (typeof v !== 'string' && typeof v !== 'number') throw err((label || 'المبلغ') + ' غير صالح');
    var s = String(v).trim(), m = /^(\d{1,15})(?:\.(\d+))?$/.exec(s);
    if (!m) throw err((label || 'المبلغ') + ' غير صالح');
    var frac = (m[2] || '').replace(/0+$/, '');
    if (frac.length > 2) throw err((label || 'المبلغ') + ' لا يقبل أكثر من خانتين عشريتين');
    var cents = Number(m[1]) * 100 + Number((frac + '00').slice(0, 2));
    if (!cents) throw err((label || 'المبلغ') + ' يجب أن يكون أكبر من صفر');
    if (maxEgp && cents > maxEgp * 100) throw err((label || 'المبلغ') + ' يتجاوز الحد المسموح');
    return cents;
  }
  function monthlyPayment(principalCents, months, rate) {
    var r = rate / 12;
    return Math.round(principalCents * r / (1 - Math.pow(1 + r, -months)));
  }
  function newAccountNumber() {
    var n;
    do { n = '10' + String(Math.floor(Math.random() * 1e10)).padStart(10, '0'); } while (acctByNumber(n));
    return n;
  }

  /* ── الجلسة ── */
  function session() {
    var id = Number(sessionStorage.getItem(SESSION_KEY) || 0);
    var u = id ? findUser(id) : null;
    return u && u.active ? u : null;
  }
  function setSession(u) { sessionStorage.setItem(SESSION_KEY, String(u.id)); }
  function clearSession() { sessionStorage.removeItem(SESSION_KEY); }
  function auth(roles) {
    var u = session();
    if (!u) throw err('يجب تسجيل الدخول', 401);
    if (roles && roles.length && roles.indexOf(u.role) < 0) throw err('ليس لديك صلاحية لهذا الإجراء', 403);
    return u;
  }
  function isAdmin(u) { return u.role === 'admin'; }

  /* ── المسارات ── */
  var routes = [];
  function route(method, pattern, roles, fn) {
    var re = new RegExp('^' + pattern.replace(/:\w+/g, '(\\d+)') + '$');
    var keys = (pattern.match(/:\w+/g) || []).map(function (k) { return k.slice(1); });
    routes.push({ method: method, re: re, keys: keys, roles: roles, fn: fn });
  }

  /* الموقع التعريفي */
  route('GET', '/api/public/info', null, function () { return S.info; });
  route('POST', '/api/public/contact', null, function (ctx) {
    var d = ctx.body;
    var name = needText(d.name, 'الاسم', 2, 80);
    var email = needText(d.email, 'البريد الإلكتروني', 0, 120);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw err('البريد الإلكتروني غير صالح');
    var phone = (d.phone || '').trim();
    if (phone && !/^\+?\d{8,15}$/.test(phone)) throw err('رقم الهاتف غير صالح');
    var subject = needText(d.subject, 'الموضوع', 3, 120);
    var message = needText(d.message, 'الرسالة', 10, 1000);
    S.messages.push({ id: ++nextId.message, name: name, email: email, phone: phone || null, subject: subject, message: message, is_read: 0, created_at: nowIso() });
    return [201, { ok: true }];
  });

  /* المصادقة */
  route('POST', '/api/auth/login', null, function (ctx) {
    var d = ctx.body;
    var username = needText(d.username, 'اسم المستخدم', 0, 50);
    var password = typeof d.password === 'string' ? d.password : '';
    if (d.portal !== 'staff' && d.portal !== 'customer') throw err('بوابة غير معروفة');
    var u = byUsername(username);
    var allowed = d.portal === 'staff' ? ['admin', 'teller'] : ['customer'];
    if (!u || !u.active || S.passwords[u.username.toLowerCase()] !== password || allowed.indexOf(u.role) < 0) {
      audit(null, 'login_failed', 'username=' + username + ' portal=' + d.portal);
      throw err('اسم المستخدم أو كلمة المرور غير صحيحة', 401);
    }
    setSession(u);
    audit(u, 'login', 'portal=' + d.portal);
    return { user: pubUser(u) };
  });
  route('POST', '/api/auth/logout', null, function () {
    var u = session();
    if (u) audit(u, 'logout', '');
    clearSession();
    return { ok: true };
  });
  route('GET', '/api/auth/me', [], function () { return { user: pubUser(auth()) }; });
  route('POST', '/api/auth/change-password', [], function (ctx) {
    var u = auth(), d = ctx.body;
    if (S.passwords[u.username.toLowerCase()] !== d.current_password) throw err('كلمة المرور الحالية غير صحيحة', 403);
    var next = typeof d.new_password === 'string' ? d.new_password : '';
    if (next.length < 8 || next.length > 128) throw err('كلمة المرور يجب ألا تقل عن 8 أحرف');
    if (!(/[A-Za-z]/.test(next) && /\d/.test(next))) throw err('كلمة المرور يجب أن تحتوي على حروف وأرقام');
    if (next === d.current_password) throw err('كلمة المرور الجديدة يجب أن تختلف عن الحالية');
    S.passwords[u.username.toLowerCase()] = next;
    audit(u, 'change_password', '');
    return { ok: true };
  });

  /* بوابة العملاء */
  route('GET', '/api/me/accounts', ['customer'], function () {
    var u = auth(['customer']);
    return { accounts: S.accounts.filter(function (a) { return a.customer_id === u.id && a.status !== 'closed'; }).map(acctJson) };
  });
  route('GET', '/api/me/accounts/:id/transactions', ['customer'], function (ctx) {
    var u = auth(['customer']);
    var a = findAccount(ctx.params.id);
    if (!a || a.customer_id !== u.id) throw err('الحساب غير موجود', 404);
    var list = S.transactions.filter(function (t) { return t.account_id === a.id; })
      .sort(function (x, y) { return y.id - x.id; }).slice(0, 200).map(txJson);
    return { account: acctJson(a), transactions: list };
  });
  route('POST', '/api/me/transfer', ['customer'], function (ctx) {
    var u = auth(['customer']), d = ctx.body;
    var src = findAccount(d.from_account_id);
    var toNumber = needText(d.to_account_number, 'رقم حساب المستفيد', 0, 20);
    if (!/^\d{12}$/.test(toNumber)) throw err('رقم الحساب يجب أن يتكون من 12 رقمًا');
    var cents = amountOf(d.amount, 'المبلغ', 100000);
    var desc = (d.description || '').trim().slice(0, 120) || 'تحويل';
    if (!src || src.customer_id !== u.id) throw err('الحساب المحوَّل منه غير موجود', 404);
    if (src.status !== 'active') throw err('حسابك غير نشط، تواصل مع البنك');
    var dst = acctByNumber(toNumber);
    if (!dst || dst.status !== 'active') throw err('حساب المستفيد غير موجود أو غير نشط', 404);
    if (dst.id === src.id) throw err('لا يمكن التحويل إلى نفس الحساب');
    var today = nowIso().slice(0, 10);
    var spent = S.transactions.filter(function (t) {
      var a = findAccount(t.account_id);
      return a && a.customer_id === u.id && t.type === 'transfer_out' && t.created_at.slice(0, 10) === today;
    }).reduce(function (s, t) { return s + toCents(t.amount); }, 0);
    if (spent + cents > 200000 * 100) throw err('تجاوزت الحد اليومي للتحويلات (200,000 جنيه)');
    var dstUser = findUser(dst.customer_id);
    var when = nowIso();
    var o = applyTx(src, 'transfer_out', cents, desc, dst.account_number + ' - ' + dstUser.full_name, when);
    applyTx(dst, 'transfer_in', cents, desc, src.account_number + ' - ' + u.full_name, when);
    audit(u, 'transfer', 'from=' + src.account_number + ' to=' + dst.account_number + ' amount=' + fromCents(cents));
    return [201, { receipt: { reference: o.id, from_account: src.account_number, to_account: dst.account_number,
      to_name: dstUser.full_name, amount: fromCents(cents), balance: o.balance_after, description: desc, created_at: when } }];
  });
  route('GET', '/api/me/loans', ['customer'], function () {
    var u = auth(['customer']);
    return { loans: S.loans.filter(function (l) { return l.customer_id === u.id; }).sort(function (x, y) { return y.id - x.id; }).map(loanJson) };
  });
  route('POST', '/api/me/loans', ['customer'], function (ctx) {
    var u = auth(['customer']), d = ctx.body;
    var acc = findAccount(d.account_id);
    var cents = amountOf(d.amount, 'مبلغ القرض', 1000000);
    if (cents < 5000 * 100) throw err('الحد الأدنى للقرض 5,000 جنيه');
    var months = Number(d.months);
    if (!(months >= 6 && months <= 84)) throw err('مدة القرض بين 6 و84 شهرًا');
    var purpose = needText(d.purpose, 'الغرض من القرض', 3, 200);
    if (!acc || acc.customer_id !== u.id || acc.status !== 'active') throw err('حساب الصرف غير صالح');
    var pending = S.loans.filter(function (l) { return l.customer_id === u.id && l.status === 'pending'; }).length;
    if (pending >= 2) throw err('لديك طلبان معلّقان بالفعل، انتظر البت فيهما');
    var pmt = monthlyPayment(cents, months, S.info.loan_annual_rate);
    var l = { id: ++nextId.loan, customer_id: u.id, account_id: acc.id, amount: fromCents(cents), months: months,
      annual_rate: S.info.loan_annual_rate, monthly_payment: fromCents(pmt), purpose: purpose, status: 'pending',
      decision_note: null, created_at: nowIso(), decided_at: null };
    S.loans.push(l);
    audit(u, 'loan_apply', 'loan=' + l.id + ' amount=' + l.amount + ' months=' + months);
    return [201, { id: l.id, monthly_payment: l.monthly_payment }];
  });

  /* لوحة الإدارة */
  var STAFF = ['admin', 'teller'];
  function customerOf(id) {
    var u = findUser(Number(id));
    if (!u || u.role !== 'customer') throw err('العميل غير موجود', 404);
    return u;
  }
  function custJson(u, extra) {
    return Object.assign({ id: u.id, username: u.username, full_name: u.full_name, national_id: u.national_id,
      phone: u.phone, email: u.email, address: u.address, active: u.active, created_at: u.created_at }, extra || {});
  }
  route('GET', '/api/staff/stats', STAFF, function () {
    auth(STAFF);
    var open = S.accounts.filter(function (a) { return a.status !== 'closed'; });
    var total = open.reduce(function (s, a) { return s + toCents(a.balance); }, 0);
    var today = nowIso().slice(0, 10);
    var volTypes = ['deposit', 'withdraw', 'transfer_out'];
    var days = [];
    for (var i = 6; i >= 0; i--) days.push(iso(Date.now() - i * 86400000).slice(0, 10));
    var perDay = {};
    S.transactions.forEach(function (t) {
      if (volTypes.indexOf(t.type) < 0) return;
      var d = t.created_at.slice(0, 10);
      if (days.indexOf(d) < 0) return;
      perDay[d] = (perDay[d] || 0) + toCents(t.amount);
    });
    var todayTx = S.transactions.filter(function (t) { return volTypes.indexOf(t.type) >= 0 && t.created_at.slice(0, 10) === today; });
    return {
      customers: S.users.filter(function (u) { return u.role === 'customer'; }).length,
      accounts: open.length,
      total_deposits: fromCents(total),
      pending_loans: S.loans.filter(function (l) { return l.status === 'pending'; }).length,
      unread_messages: S.messages.filter(function (m) { return !m.is_read; }).length,
      today_count: todayTx.length,
      today_volume: fromCents(todayTx.reduce(function (s, t) { return s + toCents(t.amount); }, 0)),
      daily: days.map(function (d) { return { date: d, volume: fromCents(perDay[d] || 0) }; }),
    };
  });

  route('GET', '/api/staff/customers', STAFF, function (ctx) {
    auth(STAFF);
    var q = (ctx.query.q || '').trim().toLowerCase();
    var list = S.users.filter(function (u) {
      if (u.role !== 'customer') return false;
      if (!q) return true;
      return [u.full_name, u.username, u.national_id, u.phone].some(function (v) { return String(v || '').toLowerCase().indexOf(q) >= 0; });
    }).sort(function (a, b) { return b.id - a.id; }).slice(0, 200);
    return { customers: list.map(function (u) {
      var accs = S.accounts.filter(function (a) { return a.customer_id === u.id && a.status !== 'closed'; });
      return custJson(u, { accounts_count: accs.length, total_balance: fromCents(accs.reduce(function (s, a) { return s + toCents(a.balance); }, 0)) });
    }) };
  });
  route('POST', '/api/staff/customers', STAFF, function (ctx) {
    var me = auth(STAFF), d = ctx.body;
    var username = String(d.username || '').trim();
    if (!/^[A-Za-z0-9_.-]{3,30}$/.test(username)) throw err('اسم المستخدم: 3-30 حرفًا إنجليزيًا أو أرقامًا (يسمح بـ _ . -)');
    if (byUsername(username)) throw err('اسم المستخدم أو الرقم القومي مستخدم بالفعل', 409);
    var password = String(d.password || '');
    if (password.length < 8 || !(/[A-Za-z]/.test(password) && /\d/.test(password))) throw err('كلمة المرور يجب أن تحتوي على حروف وأرقام (8 أحرف على الأقل)');
    var u = { id: ++nextId.user, username: username, role: 'customer', full_name: needText(d.full_name, 'الاسم الكامل', 3, 80),
      national_id: (d.national_id || '').trim() || null, phone: (d.phone || '').trim() || null, email: (d.email || '').trim() || null,
      address: (d.address || '').trim() || null, active: 1, created_at: nowIso() };
    S.users.push(u); S.passwords[username.toLowerCase()] = password;
    audit(me, 'customer_create', 'customer=' + username);
    return [201, { id: u.id }];
  });
  route('GET', '/api/staff/customers/:id', STAFF, function (ctx) {
    auth(STAFF);
    var u = customerOf(ctx.params.id);
    return { customer: custJson(u), accounts: S.accounts.filter(function (a) { return a.customer_id === u.id; }).map(acctJson) };
  });
  route('PUT', '/api/staff/customers/:id', STAFF, function (ctx) {
    var me = auth(STAFF), d = ctx.body, u = customerOf(ctx.params.id);
    if (('active' in d || d.new_password) && !isAdmin(me)) throw err('هذا الإجراء للمدير فقط', 403);
    u.full_name = needText(d.full_name, 'الاسم الكامل', 3, 80);
    u.phone = needText(d.phone, 'الهاتف', 0, 20);
    if (!/^\+?\d{8,15}$/.test(u.phone)) throw err('رقم الهاتف غير صالح');
    u.email = (d.email || '').trim() || null;
    u.address = (d.address || '').trim() || null;
    if ('active' in d) { u.active = d.active ? 1 : 0; audit(me, 'customer_active', 'customer=' + u.username + ' active=' + !!d.active); }
    if (d.new_password) {
      var np = String(d.new_password);
      if (np.length < 8 || !(/[A-Za-z]/.test(np) && /\d/.test(np))) throw err('كلمة المرور يجب أن تحتوي على حروف وأرقام (8 أحرف على الأقل)');
      S.passwords[u.username.toLowerCase()] = np;
      audit(me, 'customer_reset_password', 'customer=' + u.username);
    }
    audit(me, 'customer_update', 'customer=' + u.username);
    return { ok: true };
  });
  route('POST', '/api/staff/customers/:id/accounts', STAFF, function (ctx) {
    var me = auth(STAFF), d = ctx.body, u = customerOf(ctx.params.id);
    if (d.type !== 'savings' && d.type !== 'current') throw err('نوع الحساب غير صالح');
    if (!u.active) throw err('حساب العميل معطّل');
    var number = newAccountNumber();
    var a = { id: ++nextId.account, account_number: number, customer_id: u.id, type: d.type, balance: '0.00', status: 'active', created_at: nowIso() };
    S.accounts.push(a);
    var hasInitial = ![undefined, null, '', 0, '0'].indexOf(d.initial_deposit) < 0 && d.initial_deposit !== '';
    if (hasInitial) { var c = amountOf(d.initial_deposit, 'الإيداع الافتتاحي', 10000000); applyTx(a, 'deposit', c, 'إيداع افتتاحي', null); }
    audit(me, 'account_open', 'account=' + number + ' customer=' + u.username + ' type=' + d.type);
    return [201, { id: a.id, account_number: number }];
  });

  route('GET', '/api/staff/accounts', STAFF, function (ctx) {
    auth(STAFF);
    var q = (ctx.query.q || '').trim().toLowerCase();
    return { accounts: S.accounts.filter(function (a) {
      if (!q) return true;
      var u = findUser(a.customer_id);
      return a.account_number.indexOf(q) >= 0 || String(u && u.full_name || '').toLowerCase().indexOf(q) >= 0;
    }).sort(function (x, y) { return y.id - x.id; }).slice(0, 200).map(function (a) {
      var u = findUser(a.customer_id);
      return Object.assign(acctJson(a), { customer_name: u ? u.full_name : '', customer_id: a.customer_id });
    }) };
  });
  route('PATCH', '/api/staff/accounts/:id', ['admin'], function (ctx) {
    var me = auth(['admin']), a = findAccount(ctx.params.id);
    if (!a) throw err('الحساب غير موجود', 404);
    var status = ctx.body.status;
    if (['active', 'frozen', 'closed'].indexOf(status) < 0) throw err('حالة غير صالحة');
    if (a.status === 'closed') throw err('الحساب مغلق نهائيًا');
    if (status === 'closed' && toCents(a.balance) !== 0) throw err('لا يمكن إغلاق حساب رصيده غير صفري');
    audit(me, 'account_status', 'account=' + a.account_number + ' ' + a.status + '->' + status);
    a.status = status;
    return { ok: true };
  });
  function cashRoute(kind) {
    return function (ctx) {
      var me = auth(STAFF), a = findAccount(ctx.params.id), d = ctx.body;
      var cents = amountOf(d.amount, 'المبلغ', 500000);
      var desc = (d.description || '').trim().slice(0, 120) || (kind === 'deposit' ? 'إيداع نقدي' : 'سحب نقدي');
      if (!a) throw err('الحساب غير موجود', 404);
      if (a.status !== 'active') throw err('الحساب غير نشط');
      var t = applyTx(a, kind, cents, desc, null);
      audit(me, kind, 'account=' + a.account_number + ' amount=' + fromCents(cents));
      return [201, { balance: t.balance_after, reference: t.id }];
    };
  }
  route('POST', '/api/staff/accounts/:id/deposit', STAFF, cashRoute('deposit'));
  route('POST', '/api/staff/accounts/:id/withdraw', STAFF, cashRoute('withdraw'));

  route('GET', '/api/staff/transactions', STAFF, function (ctx) {
    auth(STAFF);
    var number = (ctx.query.account || '').trim();
    var limit = Math.max(1, Math.min(parseInt(ctx.query.limit || '200', 10) || 200, 200));
    var list = S.transactions.filter(function (t) {
      if (!number) return true;
      var a = findAccount(t.account_id);
      return a && a.account_number === number;
    }).sort(function (x, y) { return y.id - x.id; }).slice(0, limit).map(txJson);
    return { transactions: list };
  });

  route('GET', '/api/staff/loans', STAFF, function (ctx) {
    auth(STAFF);
    var status = ctx.query.status || '';
    if (['', 'pending', 'approved', 'rejected'].indexOf(status) < 0) throw err('حالة غير صالحة');
    return { loans: S.loans.filter(function (l) { return !status || l.status === status; })
      .sort(function (x, y) { return (y.status === 'pending') - (x.status === 'pending') || y.id - x.id; }).slice(0, 200).map(loanJson) };
  });
  route('POST', '/api/staff/loans/:id/decision', ['admin'], function (ctx) {
    var me = auth(['admin']), d = ctx.body;
    if (d.decision !== 'approve' && d.decision !== 'reject') throw err('قرار غير صالح');
    var l = S.loans.find(function (x) { return x.id === Number(ctx.params.id); });
    if (!l) throw err('الطلب غير موجود', 404);
    if (l.status !== 'pending') throw err('تم البت في هذا الطلب مسبقًا');
    var note = (d.note || '').trim();
    if (d.decision === 'reject' && !note) throw err('الحقل مطلوب: ملاحظة');
    if (d.decision === 'approve') {
      var a = findAccount(l.account_id);
      if (!a || a.status !== 'active') throw err('حساب الصرف غير نشط، لا يمكن الموافقة');
      applyTx(a, 'deposit', toCents(l.amount), 'صرف قرض رقم ' + l.id, null);
    }
    l.status = d.decision === 'approve' ? 'approved' : 'rejected';
    l.decision_note = note || null;
    l.decided_at = nowIso();
    audit(me, 'loan_' + d.decision, 'loan=' + l.id + ' amount=' + l.amount);
    return { ok: true };
  });

  route('GET', '/api/staff/messages', STAFF, function () {
    auth(STAFF);
    return { messages: S.messages.slice().sort(function (x, y) { return y.id - x.id; }).slice(0, 200) };
  });
  route('POST', '/api/staff/messages/:id/read', STAFF, function (ctx) {
    auth(STAFF);
    var m = S.messages.find(function (x) { return x.id === Number(ctx.params.id); });
    if (m) m.is_read = 1;
    return { ok: true };
  });
  route('GET', '/api/staff/employees', ['admin'], function () {
    auth(['admin']);
    return { employees: S.users.filter(function (u) { return u.role === 'admin' || u.role === 'teller'; })
      .sort(function (a, b) { return a.id - b.id; }).map(function (u) { return custJson(u, { role: u.role }); }) };
  });
  route('POST', '/api/staff/employees', ['admin'], function (ctx) {
    var me = auth(['admin']), d = ctx.body;
    if (['admin', 'teller'].indexOf(d.role) < 0) throw err('الدور غير صالح');
    var username = String(d.username || '').trim();
    if (!/^[A-Za-z0-9_.-]{3,30}$/.test(username)) throw err('اسم المستخدم: 3-30 حرفًا إنجليزيًا أو أرقامًا (يسمح بـ _ . -)');
    if (byUsername(username)) throw err('اسم المستخدم أو الرقم القومي مستخدم بالفعل', 409);
    var password = String(d.password || '');
    if (password.length < 8 || !(/[A-Za-z]/.test(password) && /\d/.test(password))) throw err('كلمة المرور يجب أن تحتوي على حروف وأرقام (8 أحرف على الأقل)');
    var u = { id: ++nextId.user, username: username, role: d.role, full_name: needText(d.full_name, 'الاسم الكامل', 3, 80),
      national_id: null, phone: null, email: (d.email || '').trim() || null, address: null, active: 1, created_at: nowIso() };
    S.users.push(u); S.passwords[username.toLowerCase()] = password;
    audit(me, 'employee_create', 'employee=' + username + ' role=' + d.role);
    return [201, { id: u.id }];
  });
  route('PATCH', '/api/staff/employees/:id', ['admin'], function (ctx) {
    var me = auth(['admin']), d = ctx.body;
    var u = findUser(Number(ctx.params.id));
    if (!u || (u.role !== 'admin' && u.role !== 'teller')) throw err('الموظف غير موجود', 404);
    if ('active' in d && u.id === me.id && !d.active) throw err('لا يمكنك تعطيل حسابك بنفسك');
    if ('active' in d) { u.active = d.active ? 1 : 0; audit(me, 'employee_active', 'employee=' + u.username + ' active=' + !!d.active); }
    if (d.new_password) {
      var np = String(d.new_password);
      if (np.length < 8 || !(/[A-Za-z]/.test(np) && /\d/.test(np))) throw err('كلمة المرور يجب أن تحتوي على حروف وأرقام (8 أحرف على الأقل)');
      S.passwords[u.username.toLowerCase()] = np;
      audit(me, 'employee_reset_password', 'employee=' + u.username);
    }
    return { ok: true };
  });
  route('GET', '/api/staff/audit', ['admin'], function () {
    auth(['admin']);
    return { entries: S.audit.slice().sort(function (x, y) { return y.id - x.id; }).slice(0, 200) };
  });

  /* ── اعتراض fetch ── */
  function respond(status, body) {
    return new Response(JSON.stringify(body), { status: status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  }
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var full = new URL(url, window.location.href);
    var idx = full.pathname.indexOf('/api/');
    if (idx < 0) return origFetch(input, init);
    var apiPath = full.pathname.slice(idx);
    var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    var raw = (init && init.body) || '';
    var body = {};
    if (raw) { try { body = JSON.parse(raw); } catch (e) { body = {}; } }
    var ctx = { path: apiPath, method: method, body: body, query: {} };
    full.searchParams.forEach(function (v, k) { ctx.query[k] = v; });

    return new Promise(function (resolve) {
      setTimeout(function () {
        try {
          var pathMatched = false;
          for (var i = 0; i < routes.length; i++) {
            var r = routes[i], m = r.re.exec(apiPath);
            if (!m) continue;
            pathMatched = true;
            if (r.method !== method) continue;
            ctx.params = {};
            r.keys.forEach(function (k, j) { ctx.params[k] = Number(m[j + 1]); });
            var res = r.fn(ctx);
            resolve(Array.isArray(res) ? respond(res[0], res[1]) : respond(200, res));
            return;
          }
          resolve(respond(pathMatched ? 405 : 404, { error: pathMatched ? 'الطريقة غير مسموحة' : 'غير موجود' }));
        } catch (e) {
          resolve(respond(e.status || 400, { error: e.message || 'حدث خطأ غير متوقع' }));
        }
      }, 120);
    });
  };
})();
