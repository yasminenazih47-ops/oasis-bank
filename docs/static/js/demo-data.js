/* بيانات تجريبية مطابقة لبيانات الخادم الأصلية (لقطة من التشغيل الحقيقي) */
window.__OASIS_DEMO__ = {
 "captured_at": "2026-12-24T15:55:21Z",
 "info": {
  "bank_name": "بنك الواحة التعليمي",
  "loan_annual_rate": 0.14,
  "loan_min": 5000,
  "loan_max": 1000000,
  "months_min": 6,
  "months_max": 84,
  "branches": [
   {
    "name": "الفرع الرئيسي",
    "city": "القاهرة",
    "address": "15 شارع طلعت حرب، وسط البلد",
    "phone": "0227000001",
    "hours": "الأحد - الخميس: 9 ص - 3 م"
   },
   {
    "name": "فرع الإسكندرية",
    "city": "الإسكندرية",
    "address": "22 طريق الحرية، سموحة",
    "phone": "0327000002",
    "hours": "الأحد - الخميس: 9 ص - 3 م"
   },
   {
    "name": "فرع أسيوط",
    "city": "أسيوط",
    "address": "7 شارع الجمهورية",
    "phone": "0887000003",
    "hours": "الأحد - الخميس: 9 ص - 2 م"
   }
  ]
 },
 "passwords": {
  "admin": "admin123",
  "teller": "teller123",
  "ahmed": "ahmed123",
  "mona": "mona1234",
  "youssef": "youssef123"
 },
 "users": [
  {
   "id": 1,
   "username": "admin",
   "role": "admin",
   "full_name": "محمد عبد الرحمن (مدير النظام)",
   "national_id": null,
   "phone": null,
   "email": "admin@oasis-bank.example",
   "address": null,
   "active": 1,
   "created_at": "2026-12-24T15:55:21Z"
  },
  {
   "id": 2,
   "username": "teller",
   "role": "teller",
   "full_name": "سارة محمود (أمين الصندوق)",
   "national_id": null,
   "phone": null,
   "email": "teller@oasis-bank.example",
   "address": null,
   "active": 1,
   "created_at": "2026-12-24T15:55:21Z"
  },
  {
   "id": 3,
   "username": "ahmed",
   "role": "customer",
   "full_name": "أحمد حسن علي",
   "national_id": "29901011234567",
   "phone": "01012345678",
   "email": "ahmed@example.com",
   "address": "12 شارع النيل، الجيزة",
   "active": 1,
   "created_at": "2026-12-24T15:55:21Z"
  },
  {
   "id": 4,
   "username": "mona",
   "role": "customer",
   "full_name": "منى سعيد إبراهيم",
   "national_id": "29505059876543",
   "phone": "01123456789",
   "email": "mona@example.com",
   "address": "45 شارع الجمهورية، أسيوط",
   "active": 1,
   "created_at": "2026-12-24T15:55:21Z"
  },
  {
   "id": 5,
   "username": "youssef",
   "role": "customer",
   "full_name": "يوسف خالد محمود",
   "national_id": "30002021357924",
   "phone": "01234567890",
   "email": null,
   "address": "8 شارع سعد زغلول، الإسكندرية",
   "active": 1,
   "created_at": "2026-12-24T15:55:21Z"
  }
 ],
 "accounts": [
  {
   "id": 1,
   "account_number": "108778149721",
   "customer_id": 3,
   "type": "savings",
   "balance": "125000.00",
   "status": "active",
   "created_at": "2026-12-24T15:55:21Z"
  },
  {
   "id": 2,
   "account_number": "106938697082",
   "customer_id": 3,
   "type": "current",
   "balance": "19500.00",
   "status": "active",
   "created_at": "2026-12-24T15:55:21Z"
  },
  {
   "id": 3,
   "account_number": "103759413167",
   "customer_id": 4,
   "type": "current",
   "balance": "45300.00",
   "status": "active",
   "created_at": "2026-12-24T15:55:21Z"
  },
  {
   "id": 4,
   "account_number": "107942154258",
   "customer_id": 5,
   "type": "savings",
   "balance": "9800.00",
   "status": "active",
   "created_at": "2026-12-24T15:55:21Z"
  }
 ],
 "transactions": [
  {
   "id": 1,
   "account_id": 1,
   "type": "deposit",
   "amount": "100000.00",
   "balance_after": "100000.00",
   "counterparty": null,
   "description": "إيداع افتتاحي",
   "created_at": "2026-12-17T12:55:21Z"
  },
  {
   "id": 2,
   "account_id": 1,
   "type": "deposit",
   "amount": "30000.00",
   "balance_after": "130000.00",
   "counterparty": null,
   "description": "إيداع نقدي",
   "created_at": "2026-12-19T13:55:21Z"
  },
  {
   "id": 3,
   "account_id": 1,
   "type": "withdraw",
   "amount": "5000.00",
   "balance_after": "125000.00",
   "counterparty": null,
   "description": "سحب نقدي",
   "created_at": "2026-12-21T11:55:21Z"
  },
  {
   "id": 4,
   "account_id": 2,
   "type": "deposit",
   "amount": "25000.00",
   "balance_after": "25000.00",
   "counterparty": null,
   "description": "إيداع افتتاحي",
   "created_at": "2026-12-17T10:55:21Z"
  },
  {
   "id": 5,
   "account_id": 2,
   "type": "withdraw",
   "amount": "6500.00",
   "balance_after": "18500.00",
   "counterparty": null,
   "description": "سحب نقدي",
   "created_at": "2026-12-20T14:55:21Z"
  },
  {
   "id": 6,
   "account_id": 3,
   "type": "deposit",
   "amount": "50000.00",
   "balance_after": "50000.00",
   "counterparty": null,
   "description": "إيداع افتتاحي",
   "created_at": "2026-12-18T09:55:21Z"
  },
  {
   "id": 7,
   "account_id": 3,
   "type": "withdraw",
   "amount": "7700.00",
   "balance_after": "42300.00",
   "counterparty": null,
   "description": "سحب نقدي",
   "created_at": "2026-12-22T12:55:21Z"
  },
  {
   "id": 8,
   "account_id": 4,
   "type": "deposit",
   "amount": "12000.00",
   "balance_after": "12000.00",
   "counterparty": null,
   "description": "إيداع افتتاحي",
   "created_at": "2026-12-18T13:55:21Z"
  },
  {
   "id": 9,
   "account_id": 4,
   "type": "withdraw",
   "amount": "2200.00",
   "balance_after": "9800.00",
   "counterparty": null,
   "description": "سحب نقدي",
   "created_at": "2026-12-23T10:55:21Z"
  },
  {
   "id": 10,
   "account_id": 2,
   "type": "deposit",
   "amount": "4000.00",
   "balance_after": "22500.00",
   "counterparty": null,
   "description": "إيداع نقدي",
   "created_at": "2026-12-24T13:55:21Z"
  },
  {
   "id": 11,
   "account_id": 2,
   "type": "transfer_out",
   "amount": "3000.00",
   "balance_after": "19500.00",
   "counterparty": "103759413167 - منى سعيد إبراهيم",
   "description": "سداد مستحقات",
   "created_at": "2026-12-23T13:55:21Z"
  },
  {
   "id": 12,
   "account_id": 3,
   "type": "transfer_in",
   "amount": "3000.00",
   "balance_after": "45300.00",
   "counterparty": "106938697082 - أحمد حسن علي",
   "description": "سداد مستحقات",
   "created_at": "2026-12-23T13:55:21Z"
  }
 ],
 "loans": [
  {
   "id": 1,
   "customer_id": 4,
   "account_id": 3,
   "amount": "60000.00",
   "months": 24,
   "annual_rate": 0.14,
   "monthly_payment": "2880.77",
   "purpose": "تجهيز عيادة",
   "status": "pending",
   "decision_note": null,
   "created_at": "2026-12-24T10:55:21Z",
   "decided_at": null
  }
 ],
 "messages": [
  {
   "id": 1,
   "name": "نورا أحمد",
   "email": "nora@example.com",
   "phone": "01098765432",
   "subject": "استفسار عن فتح حساب",
   "message": "أرغب في معرفة المستندات المطلوبة لفتح حساب توفير.",
   "is_read": 0,
   "created_at": "2026-12-24T06:55:21Z"
  }
 ],
 "audit": [
  {
   "id": 1,
   "user_id": 2,
   "username": "teller",
   "action": "deposit",
   "details": "account=106938697082 amount=25000.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-17T10:55:22Z"
  },
  {
   "id": 2,
   "user_id": 2,
   "username": "teller",
   "action": "deposit",
   "details": "account=108778149721 amount=100000.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-17T12:55:22Z"
  },
  {
   "id": 3,
   "user_id": 1,
   "username": "admin",
   "action": "system_seed",
   "details": "تم إنشاء البيانات التجريبية",
   "ip": "127.0.0.1",
   "created_at": "2026-12-17T13:55:21Z"
  },
  {
   "id": 4,
   "user_id": 1,
   "username": "admin",
   "action": "customer_create",
   "details": "customer=ahmed",
   "ip": "127.0.0.1",
   "created_at": "2026-12-17T13:58:21Z"
  },
  {
   "id": 5,
   "user_id": 1,
   "username": "admin",
   "action": "customer_create",
   "details": "customer=mona",
   "ip": "127.0.0.1",
   "created_at": "2026-12-17T13:58:21Z"
  },
  {
   "id": 6,
   "user_id": 1,
   "username": "admin",
   "action": "customer_create",
   "details": "customer=youssef",
   "ip": "127.0.0.1",
   "created_at": "2026-12-17T13:58:21Z"
  },
  {
   "id": 7,
   "user_id": 2,
   "username": "teller",
   "action": "account_open",
   "details": "account=108778149721 customer=ahmed type=savings",
   "ip": "127.0.0.1",
   "created_at": "2026-12-17T14:01:21Z"
  },
  {
   "id": 8,
   "user_id": 2,
   "username": "teller",
   "action": "account_open",
   "details": "account=106938697082 customer=ahmed type=current",
   "ip": "127.0.0.1",
   "created_at": "2026-12-17T14:01:21Z"
  },
  {
   "id": 9,
   "user_id": 2,
   "username": "teller",
   "action": "account_open",
   "details": "account=103759413167 customer=mona type=current",
   "ip": "127.0.0.1",
   "created_at": "2026-12-17T14:01:21Z"
  },
  {
   "id": 10,
   "user_id": 2,
   "username": "teller",
   "action": "account_open",
   "details": "account=107942154258 customer=youssef type=savings",
   "ip": "127.0.0.1",
   "created_at": "2026-12-17T14:01:21Z"
  },
  {
   "id": 11,
   "user_id": 2,
   "username": "teller",
   "action": "deposit",
   "details": "account=103759413167 amount=50000.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-18T09:55:22Z"
  },
  {
   "id": 12,
   "user_id": 2,
   "username": "teller",
   "action": "deposit",
   "details": "account=107942154258 amount=12000.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-18T13:55:22Z"
  },
  {
   "id": 13,
   "user_id": 2,
   "username": "teller",
   "action": "deposit",
   "details": "account=108778149721 amount=30000.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-19T13:55:22Z"
  },
  {
   "id": 14,
   "user_id": 2,
   "username": "teller",
   "action": "withdraw",
   "details": "account=106938697082 amount=6500.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-20T14:55:22Z"
  },
  {
   "id": 15,
   "user_id": 2,
   "username": "teller",
   "action": "withdraw",
   "details": "account=108778149721 amount=5000.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-21T11:55:22Z"
  },
  {
   "id": 16,
   "user_id": 2,
   "username": "teller",
   "action": "withdraw",
   "details": "account=103759413167 amount=7700.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-22T12:55:22Z"
  },
  {
   "id": 17,
   "user_id": 2,
   "username": "teller",
   "action": "withdraw",
   "details": "account=107942154258 amount=2200.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-23T10:55:22Z"
  },
  {
   "id": 18,
   "user_id": 3,
   "username": "ahmed",
   "action": "transfer",
   "details": "from=106938697082 to=103759413167 amount=3000.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-23T13:55:22Z"
  },
  {
   "id": 19,
   "user_id": 4,
   "username": "mona",
   "action": "loan_apply",
   "details": "loan=1 amount=60000.00 months=24",
   "ip": "127.0.0.1",
   "created_at": "2026-12-24T10:55:22Z"
  },
  {
   "id": 20,
   "user_id": 2,
   "username": "teller",
   "action": "deposit",
   "details": "account=106938697082 amount=4000.00",
   "ip": "127.0.0.1",
   "created_at": "2026-12-24T13:55:22Z"
  },
  {
   "id": 21,
   "user_id": 1,
   "username": "admin",
   "action": "login",
   "details": "portal=staff",
   "ip": "127.0.0.1",
   "created_at": "2026-12-24T14:55:21Z"
  },
  {
   "id": 22,
   "user_id": 3,
   "username": "ahmed",
   "action": "login",
   "details": "portal=customer",
   "ip": "127.0.0.1",
   "created_at": "2026-12-24T15:15:21Z"
  }
 ]
};
