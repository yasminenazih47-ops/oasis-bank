# بنك الواحة — Oasis Bank

نظام بنكي متكامل (مشروع تخرج) مبني من الصفر، بواجهتين تعملان على نفس قواعد العمل: **محرّك بنك بلغة C++** بواجهة سطر أوامر، و**تطبيق ويب بلغة Node.js** بثلاث واجهات في المتصفح.

> **تنبيه:** المشروع لأغراض أكاديمية فقط. ليس بنكًا حقيقيًا، ولا يصلح للتعامل بأموال حقيقية. الحسابات وكلمات المرور الظاهرة هنا بيانات تجريبية.

---

## المحتويات

| المجلد | الوصف |
|---|---|
| [`oasis-bank-cpp/`](oasis-bank-cpp) | محرّك البنك بلغة C++17 — واجهة سطر أوامر، حفظ البيانات في ملف واحد |
| [`oasis-bank-node/`](oasis-bank-node) | تطبيق الويب بلغة Node.js — موقع تعريفي + بوابة عملاء + لوحة موظفين، على SQLite |

كل جزء يعمل مستقلًا وله بياناته التجريبية الخاصة، ويتشاركان نفس منطق العمل: ثلاثة أدوار (عميل / موظف / مسؤول)، تحويلات بقيد مزدوج، إيداع وسحب، قروض وأقساط، حدود يومية، وسجل تدقيق.

---

## الجزء الأول: محرّك البنك بلغة C++

تطبيق سطر أوامر مقسّم إلى وحدات، كل وحدة لها مسؤولية واحدة:

```
oasis-bank-cpp/
├── include/ · src/
│   ├── main.cpp        نقطة التشغيل
│   ├── Bank.*          منطق البنك: الدخول، الصلاحيات، الحركات المالية، التقارير
│   ├── ConsoleUI.*     القوائم والواجهة النصية
│   ├── User.*          الأدوار والصلاحيات (Customer / Teller / Admin)
│   ├── Account.*       الحسابات (جاري / توفير) وحالاتها
│   ├── Loan.*          القروض وحساب القسط الشهري
│   ├── Transaction.*   حركات الحساب
│   ├── Password.*      تشفير كلمات المرور والتحقق منها
│   └── Utils.*         أدوات مساعدة والتحقق من المدخلات
└── tests/tests.cpp     الاختبارات الآلية
```

**ما يفعله:**

- دخول بثلاثة أدوار، مع التحقق من الصلاحية قبل كل عملية.
- تحويل بين الحسابات بقيدين في نفس اللحظة، وإيداع وسحب نقدي، وحدود للعملية والحد اليومي.
- قروض: طلب وحساب القسط، وقرار بالموافقة (بصرف المبلغ على الحساب) أو الرفض بسبب.
- كشف حساب، تجميد وإغلاق الحسابات، إدارة العملاء والموظفين، رسائل التواصل، الفروع، وسجل تدقيق لكل عملية حساسة.
- كلمات مرور مُشفَّرة بـ salt عشوائي وتكرار على SHA-256، جلسة تنتهي بعد 30 دقيقة خمول، وقفل مؤقت بعد 5 محاولات دخول فاشلة.
- حفظ في ملف نصي واحد (`bank.dat`) بكتابة ذرّية: يُكتب ملف مؤقت ثم يُستبدل، والملف التالف يُرفض عند التحميل. أول تشغيل ينشئ الملف ببيانات تجريبية.

**التشغيل** (يحتاج g++ يدعم C++17):

```bash
cd oasis-bank-cpp
g++ -std=c++17 -O2 -Iinclude src/*.cpp -o oasis-bank
./oasis-bank                 # أو ./oasis-bank --data mydata.dat
```

**الاختبارات:**

```bash
cd oasis-bank-cpp
g++ -std=c++17 -O2 -Iinclude tests/tests.cpp src/Utils.cpp src/Password.cpp \
    src/User.cpp src/Account.cpp src/Loan.cpp src/Bank.cpp src/ConsoleUI.cpp -o oasis-tests
./oasis-tests
```

25 حالة اختبار (162 تحقق) تغطي التشفير، الصلاحيات، القفل، الإيداع والسحب، التحويل وحدوده وحفظ إجمالي الأموال، دورة القرض، حالات الحساب، التحقق من المدخلات، والحفظ والتحميل.

**حسابات التجربة:**

| الدور | المستخدم | كلمة المرور |
|---|---|---|
| مسؤول | `admin` | `admin123` |
| موظف | `teller` | `teller123` |
| عميل | `ahmed` | `ahmed123` |
| عميل | `mona` | `mona1234` |

لإعادة التهيئة: احذف `bank.dat` وشغّل من جديد.

---

## الجزء الثاني: تطبيق الويب بلغة Node.js

ثلاث واجهات فوق خادم واحد وقاعدة بيانات واحدة، **بدون أي مكتبات خارجية**: `http` و`crypto` و`node:sqlite` المدمجة في Node، فلا حاجة إلى `npm install`.

| الواجهة | الرابط | المستخدم |
|---|---|---|
| الموقع التعريفي | `/` | الزوار: الخدمات، حاسبة القروض، الفروع، نموذج تواصل |
| بوابة العملاء | `/online` | الأرصدة، كشف الحساب، التحويل، طلب قرض، تغيير كلمة المرور |
| لوحة الموظفين | `/staff` | الإحصاءات، العملاء والحسابات، الإيداع والسحب، القروض، الرسائل، سجل التدقيق |

بوابة العملاء تعمل كتطبيق موبايل (PWA) قابل للتثبيت، والـ service worker لا يخزّن أي رد من الـ API.

**التشغيل** (يحتاج Node.js 22.13 أو أحدث، لوجود `node:sqlite`):

```bash
cd oasis-bank-node
npm start            # أو: node --no-warnings server.js
```

ثم افتح `http://127.0.0.1:5000`. عند أول تشغيل تُنشأ `bank.db` ببيانات تجريبية.
متغيرات اختيارية: `PORT`، `HOST`، `BANK_DB`، `BANK_HTTPS=1`.

**الاختبارات:**

```bash
cd oasis-bank-node
npm test
```

19 اختبارًا آليًا (`node:test`) تغطي الصلاحيات، القفل، حماية CSRF، الإيداع والسحب، التحويل (الملكية والحدود والتحويلات المتزامنة)، دورة القرض، التحقق من المدخلات، حقن SQL، والـ PWA.

**حسابات التجربة:**

| الدور | المستخدم | كلمة المرور | الدخول من |
|---|---|---|---|
| مدير | `admin` | `admin123` | `/staff` |
| أمين صندوق | `teller` | `teller123` | `/staff` |
| عميل | `ahmed` | `ahmed123` | `/online` |
| عميل | `mona` | `mona1234` | `/online` |
| عميل | `youssef` | `youssef123` | `/online` |

تفاصيل الواجهات والـ API وقاعدة البيانات في [`oasis-bank-node/README.md`](oasis-bank-node/README.md)، وخطوات تثبيت التطبيق على الموبايل في [`oasis-bank-node/APP.md`](oasis-bank-node/APP.md).

---

## حزمة التقنيات

| الطبقة | المستخدم |
|---|---|
| محرّك البنك | C++17 (STL، `std::filesystem`، وراثة وتعدّدية للأنواع) |
| تطبيق الويب | Node.js 22 (http، crypto، `node:sqlite`) بدون مكتبات خارجية |
| قاعدة البيانات | SQLite في تطبيق الويب (ملف واحد)، وملف نصي ذرّي في محرّك C++ |
| الواجهة | HTML وCSS وJavaScript خام + PWA (manifest وservice worker) |
| الاختبار | `node:test` في الويب، وإطار CHECK/THROWS بسيط في C++ |

---

## ملاحظات

- التشفير في محرّك C++ تعليمي (salt عشوائي مع تكرار SHA-256)؛ في استخدام حقيقي يُستبدل بـ Argon2 أو bcrypt. تطبيق الويب يستخدم scrypt المدمج في Node.
- الأموال تُحسب بالقروش كأعداد صحيحة (لا أعداد عشرية) لتجنّب أخطاء التقريب.
- `bank.db` و`bank.dat` و`node_modules` غير متتبَّعة في المستودع (انظر `.gitignore`).

---

# Oasis Bank (English)

A graduation project: a complete bank system built from scratch, in two implementations that share the same business rules — a **C++ console engine** and a **Node.js web app** with three browser interfaces.

> Academic project only. Not a real bank; do not use it with real money. All accounts and passwords shown here are demo data.

## What is in the repository

| Folder | Contents |
|---|---|
| `oasis-bank-cpp/` | Bank engine in C++17: console UI, data persisted to a single file |
| `oasis-bank-node/` | Web app in Node.js: public site, customer portal, staff dashboard, on SQLite |

Each part runs on its own with its own demo data. Both share the same model: three roles (customer, teller, admin), double-entry transfers, deposits and withdrawals, loans with installments, daily limits, and an audit log.

## Part 1 — C++ bank engine

A command-line application split into modules, one responsibility each: `Bank` (login, permissions, money movement, reports), `ConsoleUI` (menus), `User` (roles and permissions), `Account` (savings and current), `Loan` (monthly payment), `Transaction`, `Password` (hashing), `Utils` (validation and helpers).

Features:

- Three roles with a permission check before every operation.
- Transfers that debit and credit in the same step, deposits and withdrawals, per-transfer and daily limits.
- Loans: request with a computed monthly payment, approval that disburses to the account, or rejection with a reason.
- Account statements, freezing and closing accounts, customer and employee management, contact messages, branches, and an audit entry for every sensitive operation.
- Passwords hashed with a random salt and iterated SHA-256, a session that expires after 30 idle minutes, and a temporary lock after five failed logins.
- Storage in one tagged text file (`bank.dat`) written atomically (temp file then replace); a corrupt file is rejected on load, and the first run seeds demo data.

Build and run (needs a C++17 compiler):

```bash
cd oasis-bank-cpp
g++ -std=c++17 -O2 -Iinclude src/*.cpp -o oasis-bank
./oasis-bank
```

Tests: build `tests/tests.cpp` together with the sources except `main.cpp` (command above, in the Arabic section) and run `./oasis-tests`. 25 test cases, 162 checks, covering hashing, permissions, lockout, deposits and withdrawals, transfers with limits and money conservation, the loan cycle, account states, input validation, and save/load.

Demo logins: `admin / admin123`, `teller / teller123`, `ahmed / ahmed123`, `mona / mona1234`. Delete `bank.dat` to reset.

## Part 2 — Node.js web app

Three interfaces over one server and one database, with no third-party packages: `http`, `crypto` and the built-in `node:sqlite`, so no `npm install` is needed.

| Interface | Path | User |
|---|---|---|
| Public site | `/` | Services, loan calculator, branches, contact form |
| Customer portal | `/online` | Balances, statements, transfers, loan requests, password change |
| Staff dashboard | `/staff` | Statistics, customers and accounts, cash operations, loans, messages, audit log |

The customer portal installs as a mobile app (PWA), and the service worker never caches API responses.

Run (needs Node.js 22.13 or newer for `node:sqlite`):

```bash
cd oasis-bank-node
npm start            # or: node --no-warnings server.js
```

Open `http://127.0.0.1:5000`. The first run creates `bank.db` with demo data. Optional environment variables: `PORT`, `HOST`, `BANK_DB`, `BANK_HTTPS=1`.

Tests: `npm test` runs 19 automated tests (`node:test`).

Demo logins: `admin / admin123` and `teller / teller123` at `/staff`; `ahmed / ahmed123`, `mona / mona1234`, `youssef / youssef123` at `/online`.

More detail on the interfaces, API and database schema is in `oasis-bank-node/README.md`; mobile install steps are in `oasis-bank-node/APP.md`.

## Tech stack

| Layer | Used |
|---|---|
| Bank engine | C++17 (STL, `std::filesystem`, inheritance and polymorphism) |
| Web app | Node.js 22 (http, crypto, `node:sqlite`), no external packages |
| Data | SQLite (single file) for the web app; an atomic text file for the C++ engine |
| Front end | Plain HTML, CSS and JavaScript plus a PWA (manifest and service worker) |
| Testing | `node:test` for the web app; a small CHECK/THROWS harness for C++ |

## Notes

- The C++ hashing is teaching-grade (random salt plus iterated SHA-256); a production system would use Argon2 or bcrypt. The web app uses Node's built-in scrypt.
- Money is handled as integer piasters to avoid floating-point rounding errors.
- `bank.db`, `bank.dat` and `node_modules` are not tracked (see `.gitignore`).
