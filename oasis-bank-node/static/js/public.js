/* الموقع التعريفي: الفروع + حاسبة القروض + نموذج التواصل */
let RATE = 0.14;

function pmt(principal, months, rate) {
  const r = rate / 12;
  return principal * r / (1 - Math.pow(1 + r, -months));
}

function recalc() {
  const amount = Number($('#calc-amount').value);
  const months = Number($('#calc-months').value);
  const out = $('#calc-pmt'), total = $('#calc-total');
  if (!(amount >= 5000 && amount <= 1000000) || !(months >= 6 && months <= 84)) {
    out.textContent = '—';
    total.textContent = 'أدخل مبلغًا بين 5,000 و1,000,000 ومدة بين 6 و84 شهرًا';
    return;
  }
  const m = pmt(amount, months, RATE);
  out.textContent = money(m) + ' ج.م';
  total.textContent = `إجمالي السداد: ${money(m * months)} ج.م`;
}

async function loadInfo() {
  try {
    const info = await api('/api/public/info');
    RATE = info.loan_annual_rate;
    $('#calc-rate').textContent = `سعر الفائدة السنوي: ${(RATE * 100).toFixed(0)}% (قسط ثابت متناقص)`;
    $('#branch-list').innerHTML = info.branches.map(b =>
      `<div class="card"><h3>${esc(b.name)}</h3><p style="margin:0">${esc(b.city)} — ${esc(b.address)}</p>` +
      `<p class="muted" style="margin:.3rem 0 0">☎ <span class="num">${esc(b.phone)}</span><br>${esc(b.hours)}</p></div>`).join('');
  } catch (e) {
    $('#branch-list').innerHTML = `<p class="muted center">${esc(e.message)}</p>`;
  }
  recalc();
}

$('#calc-amount').addEventListener('input', recalc);
$('#calc-months').addEventListener('input', recalc);
$('#year').textContent = new Date().getFullYear();

$('#contact-form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, err = $('#c-error'), ok = $('#c-ok'), btn = $('button', form);
  err.textContent = ''; ok.hidden = true;
  if (!form.checkValidity()) { form.reportValidity(); return; }
  btn.disabled = true;
  try {
    await api('/api/public/contact', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
    form.reset(); ok.hidden = false;
  } catch (ex) { err.textContent = ex.message; }
  finally { btn.disabled = false; }
});

loadInfo();
