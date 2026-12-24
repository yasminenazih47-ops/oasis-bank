/* أدوات مشتركة بين الواجهات الثلاث (بدون أي مكتبات خارجية) */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

/* تهريب النصوص قبل إدخالها في HTML (حماية من XSS) */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
  if (init.method !== 'GET') {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.body ?? {});
  }
  let res;
  try { res = await fetch(path, init); }
  catch { throw new Error('تعذّر الاتصال بالخادم'); }
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || 'حدث خطأ غير متوقع');
    err.status = res.status;
    if (res.status === 401 && !opts.noAuthRedirect && window.onUnauthorized) window.onUnauthorized(err.message);
    throw err;
  }
  return data;
}

function money(v) {
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function egp(v) { return `<span class="num">${esc(money(v))}</span> ج.م`; }
function dt(s) {
  if (!s) return '—';
  return new Date(s).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
}

const LABELS = {
  account: { active: ['نشط', 'b-ok'], frozen: ['مجمّد', 'b-warn'], closed: ['مغلق', 'b-bad'] },
  loan: { pending: ['قيد المراجعة', 'b-warn'], approved: ['مقبول', 'b-ok'], rejected: ['مرفوض', 'b-bad'] },
  accType: { savings: 'توفير', current: 'جاري' },
  tx: { deposit: 'إيداع', withdraw: 'سحب', transfer_in: 'تحويل وارد', transfer_out: 'تحويل صادر' },
  role: { admin: 'مدير', teller: 'أمين صندوق', customer: 'عميل' },
};
function badge(group, key) {
  const [label, cls] = LABELS[group][key] || [key, 'b-info'];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}
function txAmount(t) {
  const incoming = t.type === 'deposit' || t.type === 'transfer_in';
  return `<span class="${incoming ? 'in' : 'out'}"><span class="num">${incoming ? '+' : '−'}${esc(money(t.amount))}</span></span>`;
}

/* إشعارات صغيرة */
function toast(msg, kind = '') {
  let box = $('.toast-box');
  if (!box) { box = document.createElement('div'); box.className = 'toast-box'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

/* جدول: headers مصفوفة نصوص، rows مصفوفة من مصفوفات HTML (المستدعي مسؤول عن التهريب) */
function table(headers, rows, emptyMsg = 'لا توجد بيانات') {
  if (!rows.length) return `<div class="table-wrap"><div class="empty">${esc(emptyMsg)}</div></div>`;
  return `<div class="table-wrap"><table><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>` +
    `<tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function fieldHtml(f) {
  const id = 'f_' + f.name;
  const req = f.required ? 'required' : '';
  const val = f.value ?? '';
  let input;
  if (f.type === 'select') {
    input = `<select id="${id}" name="${f.name}" ${req}>` + f.options.map(o =>
      `<option value="${esc(o.value)}" ${String(o.value) === String(val) ? 'selected' : ''}>${esc(o.label)}</option>`).join('') + '</select>';
  } else if (f.type === 'textarea') {
    input = `<textarea id="${id}" name="${f.name}" rows="3" ${req} maxlength="${f.maxlength || 500}">${esc(val)}</textarea>`;
  } else {
    const attrs = [
      f.pattern ? `pattern="${esc(f.pattern)}"` : '', f.min != null ? `min="${esc(f.min)}"` : '',
      f.max != null ? `max="${esc(f.max)}"` : '', f.step ? `step="${esc(f.step)}"` : '',
      f.maxlength ? `maxlength="${f.maxlength}"` : '', f.minlength ? `minlength="${f.minlength}"` : '',
      f.inputmode ? `inputmode="${f.inputmode}"` : '', f.title ? `title="${esc(f.title)}"` : '',
    ].join(' ');
    input = `<input id="${id}" name="${f.name}" type="${f.type || 'text'}" value="${esc(val)}" ${req} ${attrs} autocomplete="${f.autocomplete || 'off'}">`;
  }
  return `<div class="field"><label for="${id}">${esc(f.label)}${f.required ? ' *' : ''}</label>${input}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</div>`;
}

/* نافذة نموذج: onSubmit(values) تُرجع Promise؛ عند الخطأ تظهر الرسالة داخل النافذة */
function formModal({ title, fields, submitLabel = 'حفظ', note = '', danger = false, onSubmit }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form><h3>${esc(title)}</h3>${note ? `<p class="muted">${esc(note)}</p>` : ''}` +
    fields.map(fieldHtml).join('') +
    `<div class="form-error" role="alert"></div><div class="modal-actions">` +
    `<button class="btn ${danger ? 'btn-danger' : ''}" type="submit">${esc(submitLabel)}</button>` +
    `<button class="btn btn-ghost" type="button" data-cancel>إلغاء</button></div></form>`;
  const form = $('form', dlg);
  const errBox = $('.form-error', dlg);
  $('[data-cancel]', dlg).addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => dlg.remove());
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    btn.disabled = true; errBox.textContent = '';
    try { await onSubmit(Object.fromEntries(new FormData(form))); dlg.close(); }
    catch (err) { errBox.textContent = err.message; }
    finally { btn.disabled = false; }
  });
  document.body.appendChild(dlg);
  dlg.showModal();
  const first = $('input, select, textarea', dlg);
  if (first) first.focus();
}

function confirmModal({ title, message, confirmLabel = 'تأكيد', danger = false }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal';
    dlg.innerHTML = `<div class="modal-body"><h3>${esc(title)}</h3><div>${message}</div><div class="modal-actions">` +
      `<button class="btn ${danger ? 'btn-danger' : ''}" data-yes>${esc(confirmLabel)}</button>` +
      `<button class="btn btn-ghost" data-no>إلغاء</button></div></div>`;
    let answer = false;
    $('[data-yes]', dlg).addEventListener('click', () => { answer = true; dlg.close(); });
    $('[data-no]', dlg).addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => { dlg.remove(); resolve(answer); });
    document.body.appendChild(dlg);
    dlg.showModal();
  });
}

function debounce(fn, ms = 300) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/* حقول تغيير كلمة المرور (مشتركة بين الموظفين والعملاء) */
function changePasswordModal() {
  formModal({
    title: 'تغيير كلمة المرور', submitLabel: 'تغيير',
    fields: [
      { name: 'current_password', label: 'كلمة المرور الحالية', type: 'password', required: true, autocomplete: 'current-password' },
      { name: 'new_password', label: 'كلمة المرور الجديدة', type: 'password', required: true, minlength: 8, autocomplete: 'new-password', hint: '8 أحرف على الأقل، بها حروف وأرقام' },
    ],
    onSubmit: async v => { await api('/api/auth/change-password', { method: 'POST', body: v }); toast('تم تغيير كلمة المرور', 'ok'); },
  });
}
