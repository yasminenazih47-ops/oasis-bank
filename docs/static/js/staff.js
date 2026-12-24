/* لوحة إدارة البنك (مدير / أمين صندوق) */
const loginView = $('#login-view'), appView = $('#app-view'), view = $('#view');
let ME = null, renderToken = 0, PARAMS = new URLSearchParams(), CUSTOMER = null;
const isAdmin = () => ME && ME.role === 'admin';

const NAV = [
  ['dashboard', 'لوحة المعلومات'], ['customers', 'العملاء'], ['accounts', 'الحسابات'],
  ['transactions', 'المعاملات'], ['loans', 'القروض'], ['messages', 'رسائل التواصل'],
  ['employees', 'الموظفون', true], ['audit', 'سجل التدقيق', true],
];
const AUDIT_LABELS = {
  login: 'تسجيل دخول', login_failed: 'محاولة دخول فاشلة', logout: 'تسجيل خروج', change_password: 'تغيير كلمة المرور',
  deposit: 'إيداع', withdraw: 'سحب', transfer: 'تحويل', customer_create: 'إنشاء عميل', customer_update: 'تعديل عميل',
  customer_active: 'تفعيل/تعطيل عميل', customer_reset_password: 'إعادة تعيين كلمة مرور عميل', account_open: 'فتح حساب',
  account_status: 'تغيير حالة حساب', loan_apply: 'طلب قرض', loan_approve: 'قبول قرض', loan_reject: 'رفض قرض',
  employee_create: 'إنشاء موظف', employee_active: 'تفعيل/تعطيل موظف', employee_reset_password: 'إعادة تعيين كلمة مرور موظف',
  system_seed: 'تهيئة النظام',
};

window.onUnauthorized = msg => showLogin(msg);

function showLogin(msg = '') {
  ME = null; appView.hidden = true; loginView.hidden = false;
  $('#login-error').textContent = msg; $('#password').value = '';
}

function showApp() {
  loginView.hidden = true; appView.hidden = false;
  $('#me-name').textContent = ME.full_name;
  $('#me-role').textContent = LABELS.role[ME.role];
  $('#nav').innerHTML = NAV.filter(n => !n[2] || isAdmin())
    .map(([key, label]) => `<a class="nav" href="#/${key}" data-key="${key}">${esc(label)}</a>`).join('');
  render();
}

async function boot() {
  try {
    const r = await api('/api/auth/me', { noAuthRedirect: true });
    if (!['admin', 'teller'].includes(r.user.role)) throw new Error('not staff');
    ME = r.user; showApp();
  } catch { showLogin(); }
}

$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('button[type=submit]', e.target);
  $('#login-error').textContent = ''; btn.disabled = true;
  try {
    const r = await api('/api/auth/login', {
      method: 'POST', noAuthRedirect: true,
      body: { username: $('#username').value, password: $('#password').value, portal: 'staff' },
    });
    ME = r.user; location.hash = '#/dashboard'; showApp();
  } catch (err) { $('#login-error').textContent = err.message; }
  finally { btn.disabled = false; }
});
$('#btn-logout').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST', noAuthRedirect: true }); } catch { /* ignore */ }
  showLogin();
});
$('#btn-pass').addEventListener('click', changePasswordModal);

/* ───────── التوجيه ───────── */
const ROUTES = {
  dashboard: vDashboard, customers: vCustomers, accounts: vAccounts, transactions: vTransactions,
  loans: vLoans, messages: vMessages, employees: vEmployees, audit: vAudit,
};

async function render() {
  if (!ME) return;
  const [path, qs] = location.hash.split('?');
  PARAMS = new URLSearchParams(qs || '');
  const [, name = 'dashboard', param] = path.split('/');
  const adminOnly = NAV.find(n => n[0] === name)?.[2];
  const key = ROUTES[name] && (!adminOnly || isAdmin()) ? name : 'dashboard';
  $$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.key === key));
  const token = ++renderToken;
  view.innerHTML = '<p class="muted">جارٍ التحميل…</p>';
  try {
    const fn = key === 'customers' && param ? vCustomer : ROUTES[key];
    const html = await fn(param);
    if (token !== renderToken) return;
    view.innerHTML = html;
    if (fn.after) fn.after();
  } catch (err) {
    if (token === renderToken) view.innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
  }
}
window.addEventListener('hashchange', render);

/* ───────── أزرار الإجراءات (تفويض الأحداث) ───────── */
view.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { act, id, status, active } = b.dataset;
  const handlers = {
    'new-customer': newCustomer, 'edit-customer': editCustomer, 'open-account': () => openAccount(id),
    deposit: () => cashOp(id, 'deposit', b.dataset.number), withdraw: () => cashOp(id, 'withdraw', b.dataset.number),
    'account-status': () => setAccountStatus(id, status, b.dataset.number),
    'loan-approve': () => approveLoan(id), 'loan-reject': () => rejectLoan(id),
    'msg-read': () => markRead(id), 'new-employee': newEmployee,
    'emp-toggle': () => toggleEmployee(id, active === '1'), 'emp-reset': () => resetEmployee(id),
    go: () => { location.hash = b.dataset.href; },
  };
  if (handlers[act]) handlers[act]();
});

const done = msg => { toast(msg, 'ok'); render(); };

/* ───────── لوحة المعلومات ───────── */
async function vDashboard() {
  const [st, tx] = await Promise.all([api('/api/staff/stats'), api('/api/staff/transactions?limit=8')]);
  const max = Math.max(1, ...st.daily.map(d => Number(d.volume)));
  const stat = (label, val) => `<div class="stat"><small>${esc(label)}</small><strong>${val}</strong></div>`;
  return `<h1>لوحة المعلومات</h1>
    <div class="stats">
      ${stat('العملاء', esc(st.customers))}${stat('الحسابات النشطة', esc(st.accounts))}
      ${stat('إجمالي الودائع', egp(st.total_deposits))}${stat('عمليات اليوم', esc(st.today_count))}
      ${stat('حجم تداول اليوم', egp(st.today_volume))}${stat('قروض معلّقة', esc(st.pending_loans))}
      ${stat('رسائل غير مقروءة', esc(st.unread_messages))}
    </div>
    <div class="grid grid-2">
      <div class="card"><h3>حجم المعاملات آخر 7 أيام (ج.م)</h3>
        <div class="bars">${st.daily.map(d => `<div class="bar" title="${esc(d.date)}: ${esc(money(d.volume))} ج.م">
          <span>${esc(Math.round(Number(d.volume)).toLocaleString('en-US'))}</span>
          <div class="bar-fill" style="height:${Math.round(Number(d.volume) / max * 72)}%"></div>
          <span>${esc(d.date.slice(5))}</span></div>`).join('')}</div></div>
      <div class="card"><h3>آخر المعاملات</h3>${txTable(tx.transactions, true)}</div>
    </div>`;
}

function txTable(list, compact = false) {
  const headers = compact ? ['الحساب', 'النوع', 'المبلغ'] : ['#', 'التاريخ', 'الحساب', 'العميل', 'النوع', 'البيان', 'الطرف الآخر', 'المبلغ'];
  return table(headers, list.map(t => compact
    ? [`<span class="num">${esc(t.account_number)}</span>`, esc(LABELS.tx[t.type]), txAmount(t)]
    : [esc(t.id), esc(dt(t.created_at)), `<span class="num">${esc(t.account_number)}</span>`, esc(t.customer_name),
      esc(LABELS.tx[t.type]), `<span class="wrap">${esc(t.description || '')}</span>`, esc(t.counterparty || '—'), txAmount(t)]),
  'لا توجد معاملات');
}

/* ───────── العملاء ───────── */
function custRows(list) {
  return table(['الاسم', 'المستخدم', 'الرقم القومي', 'الهاتف', 'الحسابات', 'إجمالي الأرصدة', 'الحالة', ''],
    list.map(c => [esc(c.full_name), `<span class="num">${esc(c.username)}</span>`, `<span class="num">${esc(c.national_id || '—')}</span>`,
      `<span class="num">${esc(c.phone || '—')}</span>`, esc(c.accounts_count), egp(c.total_balance),
      c.active ? '<span class="badge b-ok">مفعّل</span>' : '<span class="badge b-bad">معطّل</span>',
      `<button class="btn btn-sm" data-act="go" data-href="#/customers/${esc(c.id)}">عرض</button>`]), 'لا يوجد عملاء مطابقون');
}

async function vCustomers() {
  const { customers } = await api('/api/staff/customers');
  vCustomers.after = () => {
    $('#cust-search').addEventListener('input', debounce(async ev => {
      try {
        const r = await api('/api/staff/customers?q=' + encodeURIComponent(ev.target.value.trim()));
        $('#cust-table').innerHTML = custRows(r.customers);
      } catch (err) { toast(err.message, 'err'); }
    }));
  };
  return `<h1>العملاء</h1><div class="toolbar">
      <input id="cust-search" type="search" placeholder="بحث بالاسم / الهاتف / الرقم القومي / المستخدم" aria-label="بحث">
      <span class="spacer"></span><button class="btn btn-gold" data-act="new-customer">+ عميل جديد</button></div>
    <div id="cust-table">${custRows(customers)}</div>`;
}

function newCustomer() {
  formModal({
    title: 'إضافة عميل جديد', submitLabel: 'إنشاء العميل',
    note: 'سيستخدم العميل اسم المستخدم وكلمة المرور للدخول إلى بوابة العملاء.',
    fields: [
      { name: 'full_name', label: 'الاسم الكامل', required: true, maxlength: 80 },
      { name: 'national_id', label: 'الرقم القومي (14 رقمًا)', required: true, pattern: '\\d{14}', maxlength: 14, inputmode: 'numeric' },
      { name: 'phone', label: 'الهاتف', type: 'tel', required: true, pattern: '\\+?\\d{8,15}' },
      { name: 'email', label: 'البريد الإلكتروني', type: 'email' },
      { name: 'address', label: 'العنوان', maxlength: 200 },
      { name: 'username', label: 'اسم المستخدم', required: true, pattern: '[A-Za-z0-9_.\\-]{3,30}', hint: 'حروف إنجليزية وأرقام (3-30)' },
      { name: 'password', label: 'كلمة المرور المبدئية', type: 'password', required: true, minlength: 8, autocomplete: 'new-password', hint: '8 أحرف على الأقل، بها حروف وأرقام' },
    ],
    onSubmit: async v => { const r = await api('/api/staff/customers', { method: 'POST', body: v }); done('تم إنشاء العميل'); location.hash = `#/customers/${r.id}`; },
  });
}

function acctActions(a) {
  const n = `data-id="${esc(a.id)}" data-number="${esc(a.account_number)}"`;
  const parts = [];
  if (a.status === 'active') parts.push(`<button class="btn btn-ok btn-sm" data-act="deposit" ${n}>إيداع</button>`,
    `<button class="btn btn-sm" data-act="withdraw" ${n}>سحب</button>`);
  if (isAdmin() && a.status !== 'closed') {
    parts.push(a.status === 'active'
      ? `<button class="btn btn-ghost btn-sm" data-act="account-status" data-status="frozen" ${n}>تجميد</button>`
      : `<button class="btn btn-ghost btn-sm" data-act="account-status" data-status="active" ${n}>تفعيل</button>`,
    `<button class="btn btn-danger btn-sm" data-act="account-status" data-status="closed" ${n}>إغلاق</button>`);
  }
  parts.push(`<button class="btn btn-ghost btn-sm" data-act="go" data-href="#/transactions?account=${esc(a.account_number)}">الحركات</button>`);
  return `<div class="row">${parts.join('')}</div>`;
}

async function vCustomer(id) {
  const { customer: c, accounts } = await api(`/api/staff/customers/${encodeURIComponent(id)}`);
  CUSTOMER = c;
  return `<div class="toolbar"><a class="btn btn-ghost btn-sm" href="#/customers">← العملاء</a></div>
    <div class="card" style="margin-bottom:1rem">
      <div class="toolbar"><h2 style="margin:0">${esc(c.full_name)}</h2>
        ${c.active ? '<span class="badge b-ok">مفعّل</span>' : '<span class="badge b-bad">معطّل</span>'}
        <span class="spacer"></span><button class="btn btn-ghost btn-sm" data-act="edit-customer">تعديل البيانات</button></div>
      <dl class="kv"><dt>اسم المستخدم</dt><dd class="num">${esc(c.username)}</dd>
        <dt>الرقم القومي</dt><dd class="num">${esc(c.national_id || '—')}</dd>
        <dt>الهاتف</dt><dd class="num">${esc(c.phone || '—')}</dd>
        <dt>البريد</dt><dd>${esc(c.email || '—')}</dd><dt>العنوان</dt><dd>${esc(c.address || '—')}</dd>
        <dt>تاريخ التسجيل</dt><dd>${esc(dt(c.created_at))}</dd></dl></div>
    <div class="toolbar"><h2 style="margin:0">الحسابات</h2><span class="spacer"></span>
      <button class="btn btn-gold btn-sm" data-act="open-account" data-id="${esc(c.id)}" ${c.active ? '' : 'disabled'}>+ فتح حساب</button></div>
    ${table(['رقم الحساب', 'النوع', 'الرصيد', 'الحالة', 'تاريخ الفتح', 'إجراءات'],
      accounts.map(a => [`<span class="num">${esc(a.account_number)}</span>`, esc(LABELS.accType[a.type]), egp(a.balance),
        badge('account', a.status), esc(dt(a.created_at)), acctActions(a)]), 'لا توجد حسابات لهذا العميل')}`;
}

function editCustomer() {
  const c = CUSTOMER;
  const fields = [
    { name: 'full_name', label: 'الاسم الكامل', required: true, value: c.full_name, maxlength: 80 },
    { name: 'phone', label: 'الهاتف', type: 'tel', required: true, value: c.phone, pattern: '\\+?\\d{8,15}' },
    { name: 'email', label: 'البريد الإلكتروني', type: 'email', value: c.email },
    { name: 'address', label: 'العنوان', value: c.address, maxlength: 200 },
  ];
  if (isAdmin()) fields.push(
    { name: 'active', label: 'حالة الحساب', type: 'select', value: c.active ? '1' : '0', options: [{ value: '1', label: 'مفعّل' }, { value: '0', label: 'معطّل (لا يستطيع الدخول)' }] },
    { name: 'new_password', label: 'كلمة مرور جديدة (اختياري)', type: 'password', minlength: 8, autocomplete: 'new-password', hint: 'اتركها فارغة بدون تغيير' });
  formModal({
    title: 'تعديل بيانات العميل', fields,
    onSubmit: async v => {
      const body = { ...v };
      if ('active' in body) body.active = body.active === '1';
      if (!body.new_password) delete body.new_password;
      await api(`/api/staff/customers/${c.id}`, { method: 'PUT', body });
      done('تم حفظ التعديلات');
    },
  });
}

function openAccount(customerId) {
  formModal({
    title: 'فتح حساب جديد', submitLabel: 'فتح الحساب',
    fields: [
      { name: 'type', label: 'نوع الحساب', type: 'select', options: [{ value: 'savings', label: 'توفير' }, { value: 'current', label: 'جاري' }] },
      { name: 'initial_deposit', label: 'إيداع افتتاحي (اختياري)', type: 'number', min: '0.01', step: '0.01', inputmode: 'decimal' },
    ],
    onSubmit: async v => {
      const r = await api(`/api/staff/customers/${customerId}/accounts`, { method: 'POST', body: v });
      done(`تم فتح الحساب ${r.account_number}`);
    },
  });
}

function cashOp(accountId, kind, number) {
  const label = kind === 'deposit' ? 'إيداع' : 'سحب';
  formModal({
    title: `${label} نقدي — حساب ${number}`, submitLabel: `تنفيذ ${label}`,
    fields: [
      { name: 'amount', label: 'المبلغ (ج.م)', type: 'number', required: true, min: '0.01', step: '0.01', inputmode: 'decimal' },
      { name: 'description', label: 'البيان (اختياري)', maxlength: 120 },
    ],
    onSubmit: async v => {
      const r = await api(`/api/staff/accounts/${accountId}/${kind}`, { method: 'POST', body: v });
      done(`تم ال${label} — الرصيد الجديد ${money(r.balance)} ج.م`);
    },
  });
}

async function setAccountStatus(id, status, number) {
  const names = { frozen: 'تجميد', active: 'تفعيل', closed: 'إغلاق' };
  const ok = await confirmModal({
    title: `${names[status]} الحساب`, danger: status === 'closed', confirmLabel: names[status],
    message: `<p>هل تريد ${esc(names[status])} الحساب <span class="num">${esc(number)}</span>؟${status === 'closed' ? ' الإغلاق نهائي ويتطلب رصيدًا صفريًا.' : ''}</p>`,
  });
  if (!ok) return;
  try { await api(`/api/staff/accounts/${id}`, { method: 'PATCH', body: { status } }); done('تم تحديث حالة الحساب'); }
  catch (err) { toast(err.message, 'err'); }
}

/* ───────── الحسابات ───────── */
function accRows(list) {
  return table(['رقم الحساب', 'العميل', 'النوع', 'الرصيد', 'الحالة', 'إجراءات'],
    list.map(a => [`<span class="num">${esc(a.account_number)}</span>`,
      `<a href="#/customers/${esc(a.customer_id)}">${esc(a.customer_name)}</a>`, esc(LABELS.accType[a.type]), egp(a.balance),
      badge('account', a.status), acctActions(a)]), 'لا توجد حسابات مطابقة');
}
async function vAccounts() {
  const { accounts } = await api('/api/staff/accounts');
  vAccounts.after = () => $('#acc-search').addEventListener('input', debounce(async ev => {
    try {
      const r = await api('/api/staff/accounts?q=' + encodeURIComponent(ev.target.value.trim()));
      $('#acc-table').innerHTML = accRows(r.accounts);
    } catch (err) { toast(err.message, 'err'); }
  }));
  return `<h1>الحسابات</h1><div class="toolbar"><input id="acc-search" type="search" placeholder="بحث برقم الحساب أو اسم العميل" aria-label="بحث"></div>
    <div id="acc-table">${accRows(accounts)}</div>`;
}

/* ───────── المعاملات ───────── */
async function vTransactions() {
  const number = (PARAMS.get('account') || '').trim();
  const { transactions } = await api('/api/staff/transactions?account=' + encodeURIComponent(number));
  vTransactions.after = () => {
    $('#tx-filter').addEventListener('submit', ev => {
      ev.preventDefault();
      const v = $('#tx-account').value.trim();
      location.hash = '#/transactions' + (v ? `?account=${encodeURIComponent(v)}` : '');
    });
  };
  return `<h1>المعاملات</h1>
    <form id="tx-filter" class="toolbar"><input id="tx-account" value="${esc(number)}" placeholder="رقم الحساب (اتركه فارغًا لعرض الكل)" inputmode="numeric" aria-label="رقم الحساب">
      <button class="btn btn-sm" type="submit">تصفية</button></form>
    ${txTable(transactions)}`;
}

/* ───────── القروض ───────── */
async function vLoans() {
  const status = PARAMS.get('status') || '';
  const { loans } = await api('/api/staff/loans?status=' + encodeURIComponent(status));
  vLoans.after = () => $('#loan-filter').addEventListener('change', ev => {
    location.hash = '#/loans' + (ev.target.value ? `?status=${ev.target.value}` : '');
  });
  const opt = (v, l) => `<option value="${v}" ${status === v ? 'selected' : ''}>${l}</option>`;
  return `<h1>طلبات القروض</h1>
    <div class="toolbar"><label for="loan-filter">الحالة:</label>
      <select id="loan-filter" style="max-width:200px">${opt('', 'الكل')}${opt('pending', 'قيد المراجعة')}${opt('approved', 'مقبولة')}${opt('rejected', 'مرفوضة')}</select></div>
    ${table(['#', 'التاريخ', 'العميل', 'المبلغ', 'المدة', 'القسط', 'الغرض', 'حساب الصرف', 'الحالة', 'إجراء'],
      loans.map(l => [esc(l.id), esc(dt(l.created_at)), esc(l.customer_name), egp(l.amount), `${esc(l.months)} شهرًا`, egp(l.monthly_payment),
        `<span class="wrap">${esc(l.purpose)}</span>`, `<span class="num">${esc(l.account_number)}</span>`, badge('loan', l.status) + (l.decision_note ? `<br><small class="muted">${esc(l.decision_note)}</small>` : ''),
        l.status === 'pending'
          ? (isAdmin() ? `<div class="row"><button class="btn btn-ok btn-sm" data-act="loan-approve" data-id="${esc(l.id)}">قبول</button>
              <button class="btn btn-danger btn-sm" data-act="loan-reject" data-id="${esc(l.id)}">رفض</button></div>` : '<span class="muted">بانتظار المدير</span>')
          : '—']), 'لا توجد طلبات')}`;
}

async function approveLoan(id) {
  const ok = await confirmModal({ title: 'قبول القرض', confirmLabel: 'قبول وصرف',
    message: '<p>سيتم إيداع مبلغ القرض فورًا في حساب العميل المحدد. هل تريد المتابعة؟</p>' });
  if (!ok) return;
  try { await api(`/api/staff/loans/${id}/decision`, { method: 'POST', body: { decision: 'approve' } }); done('تم قبول القرض وصرفه'); }
  catch (err) { toast(err.message, 'err'); }
}
function rejectLoan(id) {
  formModal({
    title: 'رفض طلب القرض', submitLabel: 'رفض الطلب', danger: true,
    fields: [{ name: 'note', label: 'سبب الرفض', type: 'textarea', required: true, maxlength: 200 }],
    onSubmit: async v => { await api(`/api/staff/loans/${id}/decision`, { method: 'POST', body: { decision: 'reject', note: v.note } }); done('تم رفض الطلب'); },
  });
}

/* ───────── الرسائل ───────── */
async function vMessages() {
  const { messages } = await api('/api/staff/messages');
  if (!messages.length) return '<h1>رسائل التواصل</h1><div class="card empty">لا توجد رسائل</div>';
  return `<h1>رسائل التواصل</h1><div class="grid">${messages.map(m => `
    <div class="card msg ${m.is_read ? '' : 'unread'}">
      <div class="toolbar" style="margin-bottom:.3rem"><strong>${esc(m.subject)}</strong><span class="spacer"></span>
        <small class="muted">${esc(dt(m.created_at))}</small>
        ${m.is_read ? '' : `<button class="btn btn-ghost btn-sm" data-act="msg-read" data-id="${esc(m.id)}">تحديد كمقروءة</button>`}</div>
      <p style="white-space:pre-wrap;margin:.2rem 0">${esc(m.message)}</p>
      <small class="muted">${esc(m.name)} — <span class="num">${esc(m.email)}</span>${m.phone ? ` — <span class="num">${esc(m.phone)}</span>` : ''}</small>
    </div>`).join('')}</div>`;
}
async function markRead(id) {
  try { await api(`/api/staff/messages/${id}/read`, { method: 'POST' }); render(); } catch (err) { toast(err.message, 'err'); }
}

/* ───────── الموظفون (للمدير) ───────── */
async function vEmployees() {
  const { employees } = await api('/api/staff/employees');
  return `<h1>الموظفون</h1><div class="toolbar"><span class="spacer"></span>
      <button class="btn btn-gold" data-act="new-employee">+ موظف جديد</button></div>
    ${table(['الاسم', 'المستخدم', 'الدور', 'الحالة', 'إجراءات'], employees.map(u => [esc(u.full_name),
      `<span class="num">${esc(u.username)}</span>`, esc(LABELS.role[u.role]),
      u.active ? '<span class="badge b-ok">مفعّل</span>' : '<span class="badge b-bad">معطّل</span>',
      `<div class="row"><button class="btn btn-ghost btn-sm" data-act="emp-reset" data-id="${esc(u.id)}">إعادة تعيين كلمة المرور</button>` +
      (u.id === ME.id ? '' : `<button class="btn btn-ghost btn-sm" data-act="emp-toggle" data-id="${esc(u.id)}" data-active="${u.active ? 1 : 0}">${u.active ? 'تعطيل' : 'تفعيل'}</button>`) + '</div>']))}`;
}
function newEmployee() {
  formModal({
    title: 'إضافة موظف', submitLabel: 'إنشاء',
    fields: [
      { name: 'full_name', label: 'الاسم الكامل', required: true, maxlength: 80 },
      { name: 'role', label: 'الدور', type: 'select', options: [{ value: 'teller', label: 'أمين صندوق' }, { value: 'admin', label: 'مدير' }] },
      { name: 'username', label: 'اسم المستخدم', required: true, pattern: '[A-Za-z0-9_.\\-]{3,30}' },
      { name: 'password', label: 'كلمة المرور المبدئية', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' },
      { name: 'email', label: 'البريد الإلكتروني', type: 'email' },
    ],
    onSubmit: async v => { await api('/api/staff/employees', { method: 'POST', body: v }); done('تم إنشاء الموظف'); },
  });
}
async function toggleEmployee(id, isActive) {
  try { await api(`/api/staff/employees/${id}`, { method: 'PATCH', body: { active: !isActive } }); done('تم التحديث'); }
  catch (err) { toast(err.message, 'err'); }
}
function resetEmployee(id) {
  formModal({
    title: 'إعادة تعيين كلمة المرور', submitLabel: 'تعيين',
    fields: [{ name: 'new_password', label: 'كلمة المرور الجديدة', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }],
    onSubmit: async v => { await api(`/api/staff/employees/${id}`, { method: 'PATCH', body: v }); done('تم تعيين كلمة المرور'); },
  });
}

/* ───────── سجل التدقيق (للمدير) ───────── */
async function vAudit() {
  const { entries } = await api('/api/staff/audit');
  return `<h1>سجل التدقيق</h1><p class="muted">آخر 200 حدث أمني ومالي في النظام.</p>` +
    table(['#', 'الوقت', 'المستخدم', 'الحدث', 'التفاصيل', 'IP'], entries.map(a => [esc(a.id), esc(dt(a.created_at)),
      `<span class="num">${esc(a.username || '—')}</span>`, esc(AUDIT_LABELS[a.action] || a.action),
      `<span class="num">${esc(a.details || '')}</span>`, `<span class="num">${esc(a.ip || '')}</span>`]));
}

boot();
