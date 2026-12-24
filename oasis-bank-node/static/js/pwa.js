/* تسجيل الـ service worker + زر تثبيت التطبيق + تنبيه انقطاع الإنترنت */
(() => {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => { /* التطبيق يعمل بدونه */ });
    });
  }

  // زر "تثبيت التطبيق" (يظهر فقط عندما يسمح المتصفح بالتثبيت)
  let deferred = null;
  const btn = document.getElementById('btn-install');
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferred = e;
    if (btn) btn.hidden = false;
  });
  if (btn) {
    btn.addEventListener('click', async () => {
      if (!deferred) return;
      deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      btn.hidden = true;
    });
  }
  window.addEventListener('appinstalled', () => { if (btn) btn.hidden = true; });

  // شريط انقطاع الإنترنت
  const bar = document.createElement('div');
  bar.id = 'offline-bar';
  bar.setAttribute('role', 'status');
  bar.textContent = 'لا يوجد اتصال بالإنترنت. العمليات المصرفية تتطلب اتصالًا.';
  bar.hidden = navigator.onLine;
  document.addEventListener('DOMContentLoaded', () => document.body.prepend(bar));
  window.addEventListener('online', () => { bar.hidden = true; });
  window.addEventListener('offline', () => { bar.hidden = false; });
})();
