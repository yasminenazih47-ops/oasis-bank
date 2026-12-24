'use strict';
/* أدوات التحقق من المدخلات (نفس رسائل الخطأ في نسخة Python حتى تعمل الواجهات دون تعديل) */

class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^\+?\d{8,15}$/;

function text(d, key, label, { required = true, min = 0, max = 200 } = {}) {
  const v = d[key];
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
    if (required) throw new ApiError(`الحقل مطلوب: ${label}`);
    return '';
  }
  if (typeof v !== 'string') throw new ApiError(`قيمة غير صالحة: ${label}`);
  const t = v.trim();
  if (t.length < min) throw new ApiError(`${label} قصير جدًا`);
  if (t.length > max) throw new ApiError(`${label} طويل جدًا`);
  return t;
}

/** يحوّل مبلغًا بالجنيه إلى قروش (عدد صحيح) دون أي حساب بالفاصلة العائمة. */
function parseAmount(value, label = 'المبلغ', maxEgp = 10_000_000) {
  // نص أو رقم فقط: String([1]) يعطي "1" وكان سيُقبل كمبلغ
  if (typeof value !== 'string' && typeof value !== 'number') throw new ApiError(`${label} غير صالح`);
  const m = /^(-?)(\d{1,15})(?:\.(\d+))?$/.exec(String(value).trim());
  if (!m) throw new ApiError(`${label} غير صالح`);
  const [, neg, whole, fracRaw = ''] = m;
  const frac = fracRaw.replace(/0+$/, '');
  if (frac.length > 2) throw new ApiError(`${label} لا يقبل أكثر من خانتين عشريتين`);
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (neg || cents === 0) throw new ApiError(`${label} يجب أن يكون أكبر من صفر`);
  if (cents > maxEgp * 100) throw new ApiError(`${label} يتجاوز الحد المسموح`);
  return cents;
}

function toInt(value, label) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^\s*-?\d{1,15}\s*$/.test(value)) return parseInt(value, 10);
  throw new ApiError(`${label} غير صالح`);
}

/** القروش -> نص "1234.50" بحساب صحيح (بدون toFixed على أعداد كبيرة). */
function egp(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

function like(q) {
  return `%${q.replace(/[\\%_]/g, m => '\\' + m)}%`;
}

function validUsername(v) {
  if (typeof v !== 'string' || !USERNAME_RE.test(v.trim())) {
    throw new ApiError('اسم المستخدم: 3-30 حرفًا إنجليزيًا أو أرقامًا (يسمح بـ _ . -)');
  }
  return v.trim();
}

function validPassword(v) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 128) {
    throw new ApiError('كلمة المرور يجب ألا تقل عن 8 أحرف');
  }
  if (!(/[A-Za-z]/.test(v) && /\d/.test(v))) throw new ApiError('كلمة المرور يجب أن تحتوي على حروف وأرقام');
  return v;
}

module.exports = { ApiError, text, parseAmount, toInt, egp, like, validUsername, validPassword, EMAIL_RE, PHONE_RE };
