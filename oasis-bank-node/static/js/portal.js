/* بوابة العملاء */
const loginView = $('#login-view'), appView = $('#app-view'), view = $('#view');
let ME = null, LOAN_RATE = 0.14, preselect = null, renderToken = 0;

window.onUnauthorized = msg => showLogin(msg);

function showLogin(msg = '') {
  ME = null;
  appView.hidden = true; loginView.hidden = false;
  $('#login-error').textContent = msg;
  $('#password').value = '';
}

function showApp() {
  loginView.hidden = true; appView.hidden = false;
  $('#who').textContent = ME.full_name;
  render();
}

async function boot() {
  try {
    const r = await api('/api/auth/me', { noAuthRedirect: true });
    if (r.user.role !== 'customer') throw new Error('not customer');
    ME = r.user; showApp();
  } catch { showLogin(); }
  try { LOAN_RATE = (await api('/api/public/info')).loan_annual_rate; } catch { /* افتراضي */ }
}

$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('button[type=submit]', e.target);
  $('#login-error').textContent = ''; btn.disabled = true;
  try {
    const r = await api('/api/auth/login', {
      method: 'POST', noAuthRedirect: true,
      body: { username: $('#username').value, password: $('#password').value, portal: 'customer' },
    });
    ME = r.user; showApp();
  } catch (err) { $('#login-error').textContent = err.message; }
  finally { btn.disabled = false; }
});

$('#btn-logout').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST', noAuthRedirect: true }); } catch { /* ignore */ }
  showLogin();
});
$('#btn-pass').addEventListener('click', changePasswordModal);

/* ───────── التوجيه ───────── */
const ROUTES = { accounts: vAccounts, statement: vStatement, transfer: vTransfer, loans: vLoans };

async function render() {
  if (!ME) return;
  const [, name = 'accounts', param] = location.hash.split('?')[0].split('/');
  const fn = ROUTES[name] || vAccounts;
  const tab = name === 'statement' ? 'accounts' : (ROUTES[name] ? name : 'accounts');
  $$('.portal-tabs a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
  const token = ++renderToken;
  view.innerHTML = '<p class="muted">جارٍ التحميل…</p>';
  try {
    const html = await fn(param);
    if (token === renderToken && typeof html === 'string') view.innerHTML = html;
    if (token === renderToken && fn.after) fn.after();
  } catch (err) {
    if (token === renderToken) view.innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
  }
}
window.addEventListener('hashchange', render);

/* ───────── حساباتي ───────── */
async function vAccounts() {
  const { accounts } = await api('/api/me/accounts');
  vAccounts.after = () => {
    $$('[data-statement]').forEach(b => b.addEventListener('click', () => { location.hash = `#/statement/${b.dataset.statement}`; }));
    $$('[data-transfer]').forEach(b => b.addEventListener('click', () => { preselect = b.dataset.transfer; location.hash = '#/transfer'; }));
  };
  const total = accounts.reduce((s, a) => s + Number(a.balance), 0);
  if (!accounts.length) return '<div class="card empty">لا توجد حسابات بعد. تواصل مع أقرب فرع لفتح حساب.</div>';
  return `<h1>مرحبًا، ${esc(ME.full_name)}</h1>
    <p class="muted">إجمالي أرصدتك: <strong>${egp(total)}</strong></p>
    <div class="grid grid-3">${accounts.map(a => `
      <div class="acc-card">
        <small>حساب ${esc(LABELS.accType[a.type])} ${a.status !== 'active' ? '— ' + esc(LABELS.account[a.status][0]) : ''}</small>
        <div class="num" style="font-size:1.05rem;letter-spacing:1px">${esc(a.account_number)}</div>
        <div class="bal">${egp(a.balance)}</div>
        <div class="row">
          <button class="btn btn-gold btn-sm" data-statement="${a.id}">كشف الحساب</button>
          <button class="btn btn-ghost btn-sm" style="color:#fff;border-color:rgba(255,255,255,.4)" data-transfer="${a.id}" ${a.status !== 'active' ? 'disabled' : ''}>تحويل</button>
        </div>
      </div>`).join('')}</div>`;
}

/* ───────── كشف الحساب ───────── */
async function vStatement(id) {
  const { account, transactions } = await api(`/api/me/accounts/${encodeURIComponent(id)}/transactions`);
  vStatement.after = () => $('#print')?.addEventListener('click', () => window.print());
  return `<div class="toolbar no-print"><a class="btn btn-ghost btn-sm" href="#/accounts">← رجوع</a><span class="spacer"></span>
      <button class="btn btn-sm" id="print">طباعة الكشف</button></div>
    <div class="card" style="margin-bottom:1rem">
      <h2>كشف حساب ${esc(LABELS.accType[account.type])}</h2>
      <dl class="kv"><dt>صاحب الحساب</dt><dd>${esc(ME.full_name)}</dd>
        <dt>رقم الحساب</dt><dd class="num">${esc(account.account_number)}</dd>
        <dt>الرصيد الحالي</dt><dd>${egp(account.balance)}</dd>
        <dt>الحالة</dt><dd>${badge('account', account.status)}</dd>
        <dt>تاريخ الكشف</dt><dd>${esc(dt(new Date().toISOString()))}</dd></dl>
    </div>
    ${table(['التاريخ', 'النوع', 'البيان', 'الطرف الآخر', 'المبلغ', 'الرصيد بعد'],
      transactions.map(t => [esc(dt(t.created_at)), esc(LABELS.tx[t.type]), `<span class="wrap">${esc(t.description || '')}</span>`,
        esc(t.counterparty || '—'), txAmount(t), egp(t.balance_after)]), 'لا توجد معاملات على هذا الحساب')}`;
}

/* ───────── التحويل ───────── */
async function vTransfer() {
  const { accounts } = await api('/api/me/accounts');
  const active = accounts.filter(a => a.status === 'active');
  vTransfer.after = () => {
    const form = $('#transfer-form');
    if (!form) return;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const out = $('#transfer-out'); out.innerHTML = '';
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const v = Object.fromEntries(new FormData(form));
      const src = active.find(a => String(a.id) === v.from_account_id);
      const ok = await confirmModal({
        title: 'تأكيد التحويل', confirmLabel: 'تنفيذ التحويل',
        message: `<dl class="kv"><dt>من حساب</dt><dd class="num">${esc(src.account_number)}</dd>
          <dt>إلى حساب</dt><dd class="num">${esc(v.to_account_number)}</dd>
          <dt>المبلغ</dt><dd>${egp(Number(v.amount))}</dd>
          <dt>البيان</dt><dd>${esc(v.description || 'تحويل')}</dd></dl>
          <p class="muted">راجع رقم حساب المستفيد جيدًا؛ لا يمكن التراجع عن التحويل.</p>`,
      });
      if (!ok) return;
      const btn = $('button[type=submit]', form); btn.disabled = true;
      try {
        const { receipt: r } = await api('/api/me/transfer', { method: 'POST', body: v });
        out.innerHTML = `<div class="receipt" style="margin-top:1rem"><h3>✓ تم التحويل بنجاح</h3>
          <dl class="kv"><dt>رقم المرجع</dt><dd class="num">${esc(r.reference)}</dd>
          <dt>إلى</dt><dd>${esc(r.to_name)} (<span class="num">${esc(r.to_account)}</span>)</dd>
          <dt>المبلغ</dt><dd>${egp(r.amount)}</dd><dt>رصيدك بعد التحويل</dt><dd>${egp(r.balance)}</dd>
          <dt>الوقت</dt><dd>${esc(dt(r.created_at))}</dd></dl>
          <button class="btn btn-sm no-print" type="button" id="print-receipt">طباعة الإيصال</button></div>`;
        $('#print-receipt').addEventListener('click', () => window.print());
        form.reset();
        toast('تم التحويل', 'ok');
      } catch (err) { out.innerHTML = `<div class="form-error" style="margin-top:1rem">${esc(err.message)}</div>`; }
      finally { btn.disabled = false; }
    });
  };
  if (!active.length) return '<div class="card empty">لا يوجد لديك حساب نشط للتحويل منه.</div>';
  const pre = preselect; preselect = null;
  return `<h1>تحويل أموال</h1>
    <div class="card" style="max-width:560px">
      <form id="transfer-form" novalidate>
        <div class="field"><label for="from">من حساب</label>
          <select id="from" name="from_account_id" required>${active.map(a =>
            `<option value="${a.id}" ${String(a.id) === String(pre) ? 'selected' : ''}>${esc(LABELS.accType[a.type])} — ${esc(a.account_number)} (${esc(money(a.balance))} ج.م)</option>`).join('')}</select></div>
        <div class="field"><label for="to">رقم حساب المستفيد (12 رقمًا)</label>
          <input id="to" name="to_account_number" required pattern="\\d{12}" inputmode="numeric" maxlength="12" title="12 رقمًا"></div>
        <div class="field"><label for="amt">المبلغ (ج.م)</label>
          <input id="amt" name="amount" type="number" required min="0.01" max="100000" step="0.01" inputmode="decimal">
          <small>الحد الأقصى للتحويلة 100,000 ج.م، والحد اليومي 200,000 ج.م.</small></div>
        <div class="field"><label for="desc">البيان (اختياري)</label><input id="desc" name="description" maxlength="120"></div>
        <button class="btn" type="submit">متابعة</button>
      </form>
      <div id="transfer-out" aria-live="polite"></div>
    </div>`;
}

/* ───────── القروض ───────── */
async function vLoans() {
  const [{ loans }, { accounts }] = await Promise.all([api('/api/me/loans'), api('/api/me/accounts')]);
  const active = accounts.filter(a => a.status === 'active');
  vLoans.after = () => {
    const form = $('#loan-form');
    if (!form) return;
    const est = $('#loan-est');
    const update = () => {
      const p = Number(form.amount.value), n = Number(form.months.value), r = LOAN_RATE / 12;
      est.textContent = (p >= 5000 && n >= 6) ? `القسط الشهري التقريبي: ${money(p * r / (1 - Math.pow(1 + r, -n)))} ج.م` : '';
    };
    form.amount.addEventListener('input', update); form.months.addEventListener('input', update); update();
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const btn = $('button[type=submit]', form), err = $('#loan-error'); btn.disabled = true; err.textContent = '';
      try {
        await api('/api/me/loans', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
        toast('تم إرسال طلب القرض', 'ok'); render();
      } catch (ex) { err.textContent = ex.message; }
      finally { btn.disabled = false; }
    });
  };
  const formCard = !active.length ? '<div class="card empty">تحتاج حسابًا نشطًا لتقديم طلب قرض.</div>' : `
    <div class="card" style="max-width:560px;margin-bottom:1.2rem"><h3>طلب قرض جديد</h3>
      <form id="loan-form" novalidate>
        <div class="field"><label for="l-acc">حساب صرف القرض</label>
          <select id="l-acc" name="account_id" required>${active.map(a =>
            `<option value="${a.id}">${esc(LABELS.accType[a.type])} — ${esc(a.account_number)}</option>`).join('')}</select></div>
        <div class="field"><label for="l-amt">مبلغ القرض (ج.م)</label>
          <input id="l-amt" name="amount" type="number" required min="5000" max="1000000" step="0.01"><small>من 5,000 إلى 1,000,000 ج.م</small></div>
        <div class="field"><label for="l-months">المدة (بالأشهر)</label>
          <input id="l-months" name="months" type="number" required min="6" max="84" step="1" value="24"></div>
        <div class="field"><label for="l-purpose">الغرض من القرض</label><input id="l-purpose" name="purpose" required minlength="3" maxlength="200"></div>
        <p class="muted" id="loan-est"></p>
        <div class="form-error" id="loan-error" role="alert"></div>
        <button class="btn" type="submit">إرسال الطلب</button>
      </form></div>`;
  return `<h1>القروض</h1>${formCard}<h3>طلباتي السابقة</h3>` + table(
    ['رقم', 'التاريخ', 'المبلغ', 'المدة', 'القسط الشهري', 'الغرض', 'الحالة', 'ملاحظة'],
    loans.map(l => [esc(l.id), esc(dt(l.created_at)), egp(l.amount), `${esc(l.months)} شهرًا`, egp(l.monthly_payment),
      esc(l.purpose), badge('loan', l.status), esc(l.decision_note || '—')]), 'لم تقدّم أي طلبات قروض بعد');
}

boot();
