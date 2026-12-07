# تشغيل Mr. Creamo على جهازك + الدخول إلى لوحة الإدارة

## المتطلبات (مرة واحدة)
1. **Node.js 22 أو أحدث** — https://nodejs.org
2. **pnpm**: `npm install -g pnpm`
3. **PostgreSQL** (اختر واحداً):
   - Docker: `docker run --name mrcreamo-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=mrcreamo -p 5432:5432 -d postgres:16`
   - أو تثبيت PostgreSQL عادي وإنشاء قاعدة اسمها `mrcreamo`
   - أو قاعدة مجانية جاهزة على الإنترنت (Neon / Supabase) وخذ رابط الاتصال منها
4. **حساب Clerk مجاني** (هو نظام تسجيل الدخول): https://clerk.com ← أنشئ Application ← من **API Keys** انسخ
   `Publishable key` و`Secret key`

## الإعداد (مرة واحدة)
في مجلد المشروع:

```bash
# 1) ملف الإعدادات
cp .env.example .env          # ويندوز (PowerShell): copy .env.example .env
# افتح .env وعبّي: DATABASE_URL + مفاتيح Clerk + ADMIN_PIN + ADMIN_PASSWORD + ADMIN_SESSION_SECRET.
# إعدادات المنفذ المحلي والـ API proxy موجودة في .env.example.
# القيم المحلية في .env.local لها الأولوية على .env، وتُستخدم أيضاً لرمز Telegram.
# أنشئ ADMIN_SESSION_SECRET عشوائياً بأمر Node التالي، ولا تضع أي قيمة Admin تحت VITE_:
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"

# 2) مهم على ويندوز/ماك: استعمل نسخة الـ workspace المحلية
cp pnpm-workspace.local.yaml pnpm-workspace.yaml     # ويندوز: copy /Y pnpm-workspace.local.yaml pnpm-workspace.yaml
# (على لينكس x64 ما تحتاج هذه الخطوة)

# 3) تثبيت الحزم
pnpm install

# 4) إنشاء/تحديث الجداول في قاعدة البيانات حسب DATABASE_URL
pnpm --filter @workspace/db run push
```

## التشغيل (كل مرة) — بنافذتين Terminal
```bash
# نافذة 1: الـ API  (المنفذ 8080)
pnpm --filter @workspace/api-server run dev:local

# نافذة 2: الموقع  (المنفذ 18609)
pnpm --filter @workspace/mr-creamo-preview run dev
```
افتح: **http://localhost:18609**

بعد تعديل `.env.local` أعد تشغيل نافذة الـ API؛ تحديث صفحة الموقع وحده لا يحدّث إعدادات الخادم. متغيرات النظام الموروثة قد تتقدّم على قيم ملفات env، لذلك احذف أي `TELEGRAM_CHAT_ID` قديم من إعدادات النظام أو جلسة الطرفية. سجل بدء الـ API يعرض نوع وجهة تيليغرام دون إظهار رقمها.

أول تشغيل للـ API يضيف تلقائياً النكهات الأربع الأساسية في جدول المنتجات.

## الدخول إلى لوحة الإدارة
1. عيّن `ADMIN_PIN` و`ADMIN_PASSWORD` و`ADMIN_SESSION_SECRET` في `.env.local` أو Secrets على بيئة النشر، ثم أعد تشغيل الـ API.
2. افتح مباشرة: **http://localhost:18609/admin** وأدخل رمز PIN وكلمة المرور.
3. الخادم يتحقق من بيانات الدخول ويصدر جلسة موقعة داخل Cookie من نوع `HttpOnly`, `SameSite=Strict`; في الإنتاج تكون `Secure`. تنتهي الجلسة بعد 8 ساعات أو عند تسجيل الخروج.
4. تسجيل دخول الزبائن إلى المتجر ما زال عبر Clerk؛ بيانات Admin لا تمر عبر Clerk ولا تُحفظ في حزمة المتصفح.
5. اللوحة فيها تبويبان: **الطلبات** (تغيير الحالة: جديد / مؤكد / تم التسليم / ملغي) و**المنتجات** (إضافة / تعديل / حذف / إخفاء + صورة + السعر + الترتيب).

## ملاحظات
- حسابات Clerk وقاعدة البيانات على Replit **منفصلة** عن المحلية؛ المستخدمون والطلبات القديمة ما بتنتقل.
- لا ترجع ترفع `pnpm-workspace.yaml` و`pnpm-lock.yaml` المعدّلين إلى Replit (النسخة الأصلية فقط لينكس). للرجوع: `git checkout pnpm-workspace.yaml pnpm-lock.yaml`.
- على Replit ضع `ADMIN_PIN` و`ADMIN_PASSWORD` و`ADMIN_SESSION_SECRET` في **Secrets**. لا تستخدم بادئة `VITE_` لهذه القيم.
- اختبار منطق واتساب: `pnpm --filter @workspace/mr-creamo-preview run test`
