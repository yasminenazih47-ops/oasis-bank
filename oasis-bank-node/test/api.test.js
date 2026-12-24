'use strict';
/* اختبارات آلية للـ API. التشغيل:  npm test  (أو node --test test/) */
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('../src/app');

let app, base, tmp;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-'));
  app = createApp({ dbPath: path.join(tmp, 'test.db') });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => { await app.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => { app.loginFails.clear(); app.contactHits.clear(); });

/** عميل HTTP بسيط يحتفظ بالكوكي مثل المتصفح. */
function client() {
  let cookie = '';
  async function call(method, url, body, headers = {}) {
    const init = { method, headers: { ...headers } };
    if (cookie) init.headers.Cookie = cookie;
    if (body !== undefined) {
      if (typeof body === 'string') init.body = body;
      else { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json'; }
    }
    const res = await fetch(base + url, init);
    const set = res.headers.get('set-cookie');
    if (set) { const pair = set.split(';')[0]; cookie = pair.endsWith('=') ? '' : pair; }
    let json = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('json')) json = await res.json(); else await res.arrayBuffer();
    return { status: res.status, json, headers: res.headers };
  }
  return {
    get: (u) => call('GET', u), post: (u, b) => call('POST', u, b ?? {}), put: (u, b) => call('PUT', u, b),
    patch: (u, b) => call('PATCH', u, b), raw: (u, b, h) => call('POST', u, b, h),
  };
}
async function loggedIn(user, pw, portal) {
  const c = client();
  const r = await c.post('/api/auth/login', { username: user, password: pw, portal });
  assert.equal(r.status, 200, `login ${user}: ${JSON.stringify(r.json)}`);
  return c;
}
const login = (c, user, pw, portal) => c.post('/api/auth/login', { username: user, password: pw, portal });
const num = v => Number(v);

// ───────── المصادقة والصلاحيات ─────────
test('الدخول وفصل البوابات', async () => {
  assert.equal((await login(client(), 'admin', 'admin123', 'staff')).status, 200);
  assert.equal((await login(client(), 'ahmed', 'ahmed123', 'staff')).status, 401);
  assert.equal((await login(client(), 'admin', 'admin123', 'customer')).status, 401);
  assert.equal((await login(client(), 'admin', 'wrong', 'staff')).status, 401);
  assert.equal((await login(client(), 'AHMED', 'ahmed123', 'customer')).status, 200, 'اسم المستخدم غير حساس لحالة الأحرف');
});

test('قفل مؤقت بعد 5 محاولات خاطئة', async () => {
  const c = client();
  for (let i = 0; i < 5; i++) await login(c, 'teller', 'bad-pass', 'staff');
  assert.equal((await login(c, 'teller', 'teller123', 'staff')).status, 429);
});

test('المصادقة والأدوار', async () => {
  assert.equal((await client().get('/api/staff/stats')).status, 401);
  const cust = await loggedIn('ahmed', 'ahmed123', 'customer');
  assert.equal((await cust.get('/api/staff/stats')).status, 403);
  const t = await loggedIn('teller', 'teller123', 'staff');
  assert.equal((await t.get('/api/staff/audit')).status, 403);
  assert.equal((await t.get('/api/staff/employees')).status, 403);
  assert.equal((await t.get('/api/me/accounts')).status, 403);
});

test('طلبات التعديل بغير JSON مرفوضة (حماية CSRF) والجلسة تنتهي بعد الخروج', async () => {
  const t = await loggedIn('teller', 'teller123', 'staff');
  assert.equal((await t.raw('/api/staff/customers', 'full_name=x', { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal((await t.post('/api/auth/logout')).status, 200);
  assert.equal((await t.get('/api/auth/me')).status, 401);
});

test('ترويسات الأمان، والكوكي HttpOnly، ومنع الخروج من مجلد static', async () => {
  const c = client();
  const r = await c.get('/');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  const res = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123', portal: 'staff' }),
  });
  assert.match(res.headers.get('set-cookie'), /HttpOnly/);
  assert.match(res.headers.get('set-cookie'), /SameSite=Lax/);
  for (const p of ['/static/../server.js', '/static/%2e%2e/server.js', '/static/..%2fpackage.json']) {
    const x = await fetch(base + p);
    assert.equal(x.status, 404, p);
  }
});

test('كلمات المرور مشفّرة', () => {
  const row = app.db.prepare("SELECT password_hash FROM users WHERE username='admin'").get();
  assert.ok(row.password_hash.startsWith('scrypt$'));
  assert.ok(!row.password_hash.includes('admin123'));
});

// ───────── العمليات المالية ─────────
test('إيداع وسحب ورفض المبالغ غير الصالحة', async () => {
  const t = await loggedIn('teller', 'teller123', 'staff');
  const acc = (await t.get('/api/staff/accounts?q=')).json.accounts[0];
  const before = num(acc.balance);
  const r = await t.post(`/api/staff/accounts/${acc.id}/deposit`, { amount: '100.50' });
  assert.equal(r.status, 201);
  assert.ok(Math.abs(num(r.json.balance) - (before + 100.5)) < 0.001);
  assert.equal((await t.post(`/api/staff/accounts/${acc.id}/withdraw`, { amount: '9999999' })).status, 400);
  for (const bad of ['-5', '0', 'abc', '1.234', 'NaN', 'Infinity', '1e3', '', null, {}, [1]]) {
    assert.equal((await t.post(`/api/staff/accounts/${acc.id}/deposit`, { amount: bad })).status, 400, `amount=${JSON.stringify(bad)}`);
  }
  assert.equal((await t.post(`/api/staff/accounts/${acc.id}/deposit`, { amount: 12.5 })).status, 201, 'رقم JSON مقبول');
});

test('تدفق التحويل والملكية والحدود', async () => {
  const a = await loggedIn('ahmed', 'ahmed123', 'customer');
  const m = await loggedIn('mona', 'mona1234', 'customer');
  const y = await loggedIn('youssef', 'youssef123', 'customer');
  const src = (await a.get('/api/me/accounts')).json.accounts[0];
  const dst = (await m.get('/api/me/accounts')).json.accounts[0];
  const srcBefore = num(src.balance), dstBefore = num(dst.balance);

  const r = await a.post('/api/me/transfer', { from_account_id: src.id, to_account_number: dst.account_number, amount: '250.25' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.ok(Math.abs(num(r.json.receipt.balance) - (srcBefore - 250.25)) < 0.001);
  assert.ok(Math.abs(num((await m.get('/api/me/accounts')).json.accounts[0].balance) - (dstBefore + 250.25)) < 0.001);

  // لا يمكن التحويل من حساب شخص آخر ولا رؤية كشفه
  assert.equal((await a.post('/api/me/transfer', { from_account_id: dst.id, to_account_number: src.account_number, amount: '1' })).status, 404);
  assert.equal((await a.get(`/api/me/accounts/${dst.id}/transactions`)).status, 404);
  // نفس الحساب / حساب غير موجود
  assert.equal((await a.post('/api/me/transfer', { from_account_id: src.id, to_account_number: src.account_number, amount: '1' })).status, 400);
  assert.equal((await a.post('/api/me/transfer', { from_account_id: src.id, to_account_number: '999999999999', amount: '1' })).status, 404);
  // يتجاوز حد التحويلة الواحدة
  assert.equal((await a.post('/api/me/transfer', { from_account_id: src.id, to_account_number: dst.account_number, amount: '100000.01' })).status, 400);
  // رصيد غير كافٍ
  const ysrc = (await y.get('/api/me/accounts')).json.accounts[0];
  const poor = await y.post('/api/me/transfer', { from_account_id: ysrc.id, to_account_number: dst.account_number, amount: '50000' });
  assert.deepEqual([poor.status, poor.json.error], [400, 'الرصيد غير كافٍ']);

  // الحد اليومي (نخفضه مؤقتًا لأن رصيد أحمد لا يصل إلى 200 ألف)
  const original = app.config.dailyTransferLimit;
  app.config.dailyTransferLimit = 100_300;
  try {
    const r1 = await a.post('/api/me/transfer', { from_account_id: src.id, to_account_number: dst.account_number, amount: '100000' });
    assert.equal(r1.status, 201, JSON.stringify(r1.json));
    const r2 = await a.post('/api/me/transfer', { from_account_id: src.id, to_account_number: dst.account_number, amount: '100' });
    assert.equal(r2.status, 400);
    assert.match(r2.json.error, /الحد اليومي/);
  } finally { app.config.dailyTransferLimit = original; }
});

test('التحويل يحافظ على إجمالي الأموال', async () => {
  const ad = await loggedIn('admin', 'admin123', 'staff');
  const total = async () => num((await ad.get('/api/staff/stats')).json.total_deposits);
  const before = await total();
  const a = await loggedIn('ahmed', 'ahmed123', 'customer');
  const accs = (await a.get('/api/me/accounts')).json.accounts;
  await a.post('/api/me/transfer', { from_account_id: accs[0].id, to_account_number: accs[1].account_number, amount: '10' });
  assert.ok(Math.abs((await total()) - before) < 0.001);
});

test('التحويلات المتزامنة لا تسبّب رصيدًا سالبًا ولا تُنشئ أموالًا', async () => {
  const ad = await loggedIn('admin', 'admin123', 'staff');
  const total = async () => num((await ad.get('/api/staff/stats')).json.total_deposits);
  const before = await total();
  const y = await loggedIn('youssef', 'youssef123', 'customer');
  const m = await loggedIn('mona', 'mona1234', 'customer');
  const ysrc = (await y.get('/api/me/accounts')).json.accounts[0];
  const dst = (await m.get('/api/me/accounts')).json.accounts[0];
  const bal = num(ysrc.balance);
  // 8 تحويلات بالتوازي، كل واحدة تساوي نصف الرصيد تقريبًا: لا يمكن أن ينجح أكثر من واحدة
  const each = (Math.floor(bal / 2 * 100) / 100 + 0.01).toFixed(2);
  const results = await Promise.all(Array.from({ length: 8 }, () =>
    y.post('/api/me/transfer', { from_account_id: ysrc.id, to_account_number: dst.account_number, amount: each })));
  const ok = results.filter(r => r.status === 201).length;
  assert.ok(ok <= 1, `نجح ${ok} تحويل`);
  assert.ok(num((await y.get('/api/me/accounts')).json.accounts[0].balance) >= 0);
  assert.ok(Math.abs((await total()) - before) < 0.001);
});

// ───────── القروض ─────────
test('دورة القرض', async () => {
  const y = await loggedIn('youssef', 'youssef123', 'customer');
  const acc = (await y.get('/api/me/accounts')).json.accounts[0];
  assert.equal((await y.post('/api/me/loans', { account_id: acc.id, amount: '100', months: 12, purpose: 'اختبار' })).status, 400);
  const r = await y.post('/api/me/loans', { account_id: acc.id, amount: '12000', months: 12, purpose: 'اختبار' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const loanId = r.json.id;
  assert.equal(r.json.monthly_payment, '1077.45', 'القسط = 12000 على 12 شهرًا بفائدة 14%');

  const t = await loggedIn('teller', 'teller123', 'staff');
  assert.equal((await t.post(`/api/staff/loans/${loanId}/decision`, { decision: 'approve' })).status, 403);

  const ad = await loggedIn('admin', 'admin123', 'staff');
  const before = num((await y.get('/api/me/accounts')).json.accounts[0].balance);
  assert.equal((await ad.post(`/api/staff/loans/${loanId}/decision`, { decision: 'approve' })).status, 200);
  const after = num((await y.get('/api/me/accounts')).json.accounts[0].balance);
  assert.ok(Math.abs(after - (before + 12000)) < 0.001);
  assert.equal((await ad.post(`/api/staff/loans/${loanId}/decision`, { decision: 'reject', note: 'x' })).status, 400, 'لا يُبَتّ في الطلب مرتين');
});

// ───────── إدارة العملاء ─────────
test('إنشاء عميل: التحقق والتدقيق والصلاحيات', async () => {
  const t = await loggedIn('teller', 'teller123', 'staff');
  const good = { username: 'newcust', password: 'pass1234', full_name: 'عميل جديد', national_id: '29912120111111', phone: '01000000000' };
  assert.equal((await t.post('/api/staff/customers', { ...good, password: 'short' })).status, 400);
  assert.equal((await t.post('/api/staff/customers', { ...good, national_id: '123' })).status, 400);
  const r = await t.post('/api/staff/customers', good);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal((await t.post('/api/staff/customers', good)).status, 409);
  const cid = r.json.id;
  const a = await t.post(`/api/staff/customers/${cid}/accounts`, { type: 'savings', initial_deposit: '500' });
  assert.equal(a.status, 201);
  const accs = (await t.get('/api/staff/accounts?q=' + a.json.account_number)).json.accounts;
  assert.equal(num(accs.find(x => x.account_number === a.json.account_number).balance), 500);
  // الأمين لا يعطّل العملاء
  assert.equal((await t.put(`/api/staff/customers/${cid}`, { full_name: 'عميل جديد', phone: '01000000000', active: false })).status, 403);
  const ad = await loggedIn('admin', 'admin123', 'staff');
  const actions = (await ad.get('/api/staff/audit')).json.entries.map(e => e.action);
  assert.ok(actions.includes('customer_create'));
  assert.ok(actions.includes('account_open'));
});

test('العميل المعطَّل لا يستطيع الدخول وتنتهي جلسته فورًا', async () => {
  const ad = await loggedIn('admin', 'admin123', 'staff');
  const made = await ad.post('/api/staff/customers', { username: 'tmpuser', password: 'tmppass123', full_name: 'مستخدم مؤقت', national_id: '29801010101010', phone: '01011112222' });
  const c = await loggedIn('tmpuser', 'tmppass123', 'customer');
  assert.equal((await c.get('/api/me/accounts')).status, 200);
  const cu = (await ad.get(`/api/staff/customers/${made.json.id}`)).json.customer;
  assert.equal((await ad.put(`/api/staff/customers/${made.json.id}`, { full_name: cu.full_name, phone: cu.phone, active: false })).status, 200);
  assert.equal((await c.get('/api/me/accounts')).status, 401);
  assert.equal((await login(client(), 'tmpuser', 'tmppass123', 'customer')).status, 401);
});

test('إغلاق الحساب يتطلب رصيدًا صفريًا والحساب المجمّد لا يقبل عمليات', async () => {
  const ad = await loggedIn('admin', 'admin123', 'staff');
  const acc = (await ad.get('/api/staff/accounts')).json.accounts.find(a => num(a.balance) > 0 && a.status === 'active');
  assert.equal((await ad.patch(`/api/staff/accounts/${acc.id}`, { status: 'closed' })).status, 400);
  assert.equal((await ad.patch(`/api/staff/accounts/${acc.id}`, { status: 'frozen' })).status, 200);
  const t = await loggedIn('teller', 'teller123', 'staff');
  assert.equal((await t.post(`/api/staff/accounts/${acc.id}/deposit`, { amount: '1' })).status, 400);
  assert.equal((await t.patch(`/api/staff/accounts/${acc.id}`, { status: 'active' })).status, 403, 'الأمين لا يغيّر حالة الحساب');
  await ad.patch(`/api/staff/accounts/${acc.id}`, { status: 'active' });
});

test('تغيير كلمة المرور', async () => {
  const c = await loggedIn('youssef', 'youssef123', 'customer');
  assert.equal((await c.post('/api/auth/change-password', { current_password: 'nope', new_password: 'newpass99' })).status, 403);
  assert.equal((await c.post('/api/auth/change-password', { current_password: 'youssef123', new_password: 'weak' })).status, 400);
  assert.equal((await c.post('/api/auth/change-password', { current_password: 'youssef123', new_password: 'newpass99' })).status, 200);
  assert.equal((await login(client(), 'youssef', 'newpass99', 'customer')).status, 200);
  assert.equal((await login(client(), 'youssef', 'youssef123', 'customer')).status, 401);
  assert.equal((await c.post('/api/auth/change-password', { current_password: 'newpass99', new_password: 'youssef123' })).status, 200);
});

// ───────── الموقع العام والحقن ─────────
test('المسارات العامة وصفحات الواجهات', async () => {
  const c = client();
  const info = (await c.get('/api/public/info')).json;
  assert.equal(info.branches.length, 3);
  const msg = { name: 'زائر', email: 'v@example.com', subject: 'استفسار', message: 'هذه رسالة اختبار طويلة' };
  assert.equal((await c.post('/api/public/contact', msg)).status, 201);
  assert.equal((await c.post('/api/public/contact', { ...msg, email: 'bad' })).status, 400);
  for (const p of ['/', '/online', '/staff']) assert.equal((await fetch(base + p)).status, 200, p);
  assert.equal((await c.get('/api/nope')).status, 404);
  assert.equal((await c.get('/api/auth/login')).status, 405);
});

test('حقن SQL لا يؤثر، وJSON التالف لا يسقط الخادم', async () => {
  const t = await loggedIn('teller', 'teller123', 'staff');
  const r = await t.get('/api/staff/customers?q=' + encodeURIComponent("' OR 1=1 --"));
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.customers, []);
  assert.equal((await t.get('/api/staff/customers?q=' + encodeURIComponent('%'))).json.customers.length, 0, 'علامة % تُعامل كحرف عادي');
  assert.equal((await login(client(), "admin' --", 'x', 'staff')).status, 401);
  const bad = await t.raw('/api/staff/customers', '{not json', { 'Content-Type': 'application/json' });
  assert.equal(bad.status, 400);
  const huge = await t.raw('/api/public/contact', JSON.stringify({ message: 'x'.repeat(100_000) }), { 'Content-Type': 'application/json' });
  assert.equal(huge.status, 413);
  assert.equal((await t.get('/api/auth/me')).status, 200, 'الخادم ما زال يعمل');
});

// ───────── التطبيق (PWA) ─────────
test('PWA: الـ manifest والأيقونات والـ service worker تُخدَّم صحيحة', async () => {
  const m = await fetch(base + '/manifest.webmanifest');
  assert.equal(m.status, 200);
  assert.match(m.headers.get('content-type'), /application\/manifest\+json/);
  const manifest = await m.json();
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/online');
  assert.equal(manifest.dir, 'rtl');
  const sizes = manifest.icons.map(i => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'), 'لازم أيقونتا 192 و512');
  for (const icon of manifest.icons) {
    const r = await fetch(base + icon.src);
    assert.equal(r.status, 200, icon.src);
    assert.equal(r.headers.get('content-type'), 'image/png');
  }
  const sw = await fetch(base + '/sw.js');
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get('content-type'), /javascript/);
  const swText = await sw.text();
  assert.match(swText, /startsWith\('\/api\/'\)/, 'الـ service worker يتجاوز /api/ ولا يخزّنه');
  // كل ملف في قائمة التخزين المسبق موجود فعلًا (وإلا فشل تثبيت الـ service worker كله)
  const shellSrc = /const SHELL = \[([\s\S]*?)\];/.exec(swText)[1];
  const shell = [...shellSrc.matchAll(/'(\/[^']+)'/g)].map(x => x[1]);
  assert.ok(shell.length >= 5, 'قائمة التخزين المسبق غير فارغة');
  for (const p of shell) assert.equal((await fetch(base + p)).status, 200, `shell: ${p}`);
});

test('PWA: بوابة العملاء تربط الـ manifest، وردود الـ API لا تُخزَّن', async () => {
  const html = await (await fetch(base + '/online')).text();
  assert.match(html, /rel="manifest"/);
  assert.match(html, /\/static\/js\/pwa\.js/);
  const c = await loggedIn('ahmed', 'ahmed123', 'customer');
  const r = await c.get('/api/me/accounts');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});
