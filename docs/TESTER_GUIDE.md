# Doctory — دليل التشغيل واختبار الصفحات (User Tester)

> آخر تحديث: 2026-12-04
> الغرض: هذا الملف موجّه لشخص يريد تشغيل المشروع واختبار **الصفحات (EJS)** كـ User Tester، مع توضيح ما هو جاهز فعلاً وما هو موثّق فقط.

---

## 0. ملخص سريع (اقرأه أولاً)

| السؤال | الإجابة المختصرة |
|---|---|
| هل المشروع يعمل؟ | نعم، بعد إصلاح عطل بدء التشغيل في `routes/User/index.js`. |
| كم صفحة تعمل؟ | **56 صفحة EJS** تعمل وترندر بنجاح. |
| هل كل الصفحات متصلة بالباك إند؟ | **لا**. معظم بيانات الصفحات تأتي من وضع المعاينة `?mock=1`. |
| هل يمكن تسجيل الدخول من الواجهة؟ | **لا**. APIs تسجيل الدخول/التسجيل غير منفذة بعد. |
| كيف أفتح صفحات المريض/الطبيب/الأدمن؟ | استخدم `session_token` مؤقت من `npm run session -- <email>`. |
| ما الـ APIs التي تعمل فعلاً؟ | `/api/user/*` فقط: 5 endpoints تعمل + `change-role` يرجع 501. |
| هل باقي الـ APIs تعمل؟ | **لا**. هي موثّقة داخل تعليقات `routes/*/index.js` فقط. |
| هل توجد اختبارات آلية جاهزة؟ | **لا**. Jest موجود في `package.json` لكنه غير مثبّت ولا توجد اختبارات مكتملة. |

**الخلاصة:** المشروع في مرحلة **واجهات جاهزة + باك إند جزئي**. الاختبار الحالي هو اختبار UI/UX وسيناريوهات شاشات، وليس اختبار تكامل كامل مع قاعدة البيانات.

---

## 1. ما الذي يعمل الآن؟

| العنصر | الحالة | ملاحظات |
|---|---|---|
| صفحات EJS العامة | ✅ تعمل | 17 صفحة عامة. |
| صفحات المصادقة (Login/Register/…) | ✅ الواجهة فقط | الـ API غير منفذ. |
| صفحات المريض | ✅ الواجهة تعمل | تحتاج جلسة مريض + `?mock=1` لبيانات تجريبية. |
| صفحات الطبيب | ✅ الواجهة تعمل | تحتاج جلسة طبيب + `?mock=1`. |
| صفحات الأدمن | ✅ الواجهة تعمل | تحتاج جلسة أدمن + `?mock=1`. |
| بيانات تجريبية داخل الواجهة | ✅ `?mock=1` | 76 استجابة mock (23 مريض/عام + 53 طبيب/أدمن). |
| `/api/user/*` | ✅ 5 endpoints | `change-role` يرجع 501. |
| باقي APIs | 📝 موثّقة فقط | غير مركّبة في `routes/index.js`. |
| Seed قاعدة البيانات | ✅ يعمل | ينشئ أدمن + طبيبين + مريضين + حجوزات + تقارير + إشعارات. |
| AI Prediction | ⚠️ كود موجود | غير موصول بإنشاء الحجز بعد. |
| اختبارات Jest | ❌ غير جاهزة | `npm test` سيفشل لأن Jest غير مثبّت. |

**مهم:** صفحات EJS نفسها لا تقرأ من MongoDB. الـ Render Controllers تمرّر فقط `pageTitle` و`user` و`section` وبعض الـ IDs، ثم يقوم JavaScript في المتصفح بجلب البيانات. لذلك:

- بدون `?mock=1` → الصفحة تفتح لكن الجداول/القوائم غالباً فارغة أو تعرض حالات Loading/Error.
- مع `?mock=1` → الصفحة تعرض بيانات جاهزة من `public/js/mock-api.js` و`public/js/mock-staff.js`.

---

## 2. المتطلبات

| المتطلب | الإصدار / ملاحظة |
|---|---|
| Node.js | 20 أو أحدث (تم الاختبار على Node 24). |
| npm | يأتي مع Node. |
| MongoDB | يفضّل تشغيله عبر Docker. |
| Docker | لتشغيل MongoDB بسهولة. |
| المتصفح | Chrome / Firefox / Edge حديث. |
| ملف `.env` | موجود في المشروع، ولا يجب رفعه أو مشاركته. |

> لا تحتاج إلى Python أو خدمة AI لاختبار الصفحات. خدمة AI اختيارية وغير موصولة بمسار الحجز حالياً.

---

## 3. تشغيل المشروع خطوة بخطوة

### 3.1 تشغيل MongoDB

الطريقة الأسهل (Docker):

```bash
if ! docker ps --format '{{.Names}}' | grep -qx doctory-mongo-dev; then
  docker start doctory-mongo-dev 2>/dev/null || \
  docker run -d --name doctory-mongo-dev -p 27017:27017 mongo:7
fi
```

تأكد أنه يعمل:

```bash
docker ps --filter name=doctory-mongo-dev
```

إذا كان لديك MongoDB محلي مثبت، يمكنك تشغيله بدلاً من Docker بشرط أن يكون على المنفذ `27017`.

> **ملاحظة:** ملف `.env` الحالي يستخدم `MONGO_URI=mongodb://localhost:27017` (قاعدة البيانات الافتراضية `test`). ملف `.env.example` يستخدم `mongodb://localhost:27017/clinic_db`. المهم أن يكون `seed` و`npm start` على **نفس** قاعدة البيانات.

### 3.2 تثبيت الحزم (مرة واحدة)

```bash
npm install
```

### 3.3 تعبئة البيانات التجريبية

```bash
npm run seed
```

الـ Seed آمن للتكرار (idempotent): إذا وجد مستخدمين موجودين بالفعل سيتخطى العملية.

بيانات الدخول التي ينشئها الـ Seed:

| الدور | البريد | كلمة المرور |
|---|---|---|
| Admin | `admin@doctory.com` | `Admin123456!` |
| Doctor 1 | `dr.ahmed@doctory.com` | `Doctor123456!` |
| Doctor 2 | `dr.sara@doctory.com` | `Doctor123456!` |
| Patient 1 | `mohamed@doctory.com` | `Patient123456!` |
| Patient 2 | `sara@doctory.com` | `Patient123456!` |

> كلمات المرور هذه للـ Seed فقط. الواجهة لا تستخدمها حالياً لأن API تسجيل الدخول غير منفذ.

### 3.4 تشغيل السيرفر

```bash
npm start
```

أو أثناء التطوير:

```bash
npm run dev
```

النتيجة المتوقعة:

```text
✅ MongoDB connected: localhost/...
Server is running on http://localhost:3000
```

افتح:

```text
http://localhost:3000
```

### 3.5 إيقاف المشروع

```bash
# إيقاف السيرفر: Ctrl + C في التيرمنال

# إيقاف MongoDB (اختياري)
docker stop doctory-mongo-dev
```

### 3.6 إعادة ضبط البيانات (Reset)

إذا أردت مسح البيانات وإعادة الـ Seed:

```bash
# استبدل <db_name> باسم قاعدة البيانات الموجود في MONGO_URI
docker exec -it doctory-mongo-dev mongosh --eval "db.getSiblingDB('<db_name>').dropDatabase()"
npm run seed
```

مثال إذا كانت قاعدة البيانات `test`:

```bash
docker exec -it doctory-mongo-dev mongosh --eval "db.getSiblingDB('test').dropDatabase()"
npm run seed
```

---

## 4. الدخول إلى الصفحات المحمية (مهم جداً)

الصفحات التالية محمية على مستوى السيرفر:

- `/user/profile`, `/user/settings`
- `/patient/*`
- `/doctor/*` (ما عدا `/doctor/login`)
- `/admin/*`
- `/notifications`

الحماية تعتمد على كوكي `session_token` (JWT) + وجود المستخدم في MongoDB. **لكن APIs تسجيل الدخول/التسجيل غير منفذة**، لذلك لا يمكن الحصول على الكوكي من نموذج Login الحالي.

الحل المؤقت: سكربت تطويري يوقّع JWT صالح لأي مستخدم موجود في قاعدة البيانات.

### 4.1 إنشاء Token

```bash
npm run session -- mohamed@doctory.com
```

سيطبع السكربت:

- الـ Token.
- هيدر `Cookie` جاهز لـ curl/Postman.
- تعليمة `document.cookie` جاهزة للمتصفح.

للحصول على الـ Token فقط (مفيد في السكربتات):

```bash
TOKEN=$(npm run --silent session -- mohamed@doctory.com --token-only)
echo "$TOKEN"
```

استخدم البريد المناسب للدور الذي تريد اختباره:

```bash
npm run session -- mohamed@doctory.com      # Patient
npm run session -- dr.ahmed@doctory.com     # Doctor
npm run session -- admin@doctory.com        # Admin
```

### 4.2 وضع الكوكي في المتصفح

1. شغّل السكربت وانسخ قيم الـ Token.
2. افتح `http://localhost:3000`.
3. افتح DevTools → Console (أو Application → Cookies).
4. الصق:

```js
document.cookie = "session_token=PASTE_TOKEN_HERE; path=/";
```

5. انتقل للصفحة المطلوبة، مثلاً:

```text
http://localhost:3000/patient/dashboard?mock=1
```

6. لتسجيل الخروج محلياً:

```js
document.cookie = "session_token=; path=/; max-age=0";
```

### 4.3 استخدام الـ Token مع curl

```bash
TOKEN=$(npm run --silent session -- mohamed@doctory.com --token-only)

curl -i http://localhost:3000/patient/dashboard \
  -H "Cookie: session_token=$TOKEN"
```

### 4.4 ماذا يحدث بدون Token أو بدور خاطئ؟

| الحالة | النتيجة الحالية |
|---|---|
| صفحة محمية بدون Token | `302` تحويل إلى `/auth/login` |
| صفحة محمية بدور خاطئ | `403` مع JSON خام (وليس صفحة 403 المنسقة) |
| API محمي بدون Token | `302` تحويل إلى `/auth/login` (ملاحظة: المتوقع عادةً `401`، وهذا سلوك حالي) |
| Token منتهي/غير صالح | `302` تحويل إلى `/auth/login` |

---

## 5. وضع المعاينة `?mock=1`

### 5.1 كيف يعمل؟

- افتح أي صفحة وأضف `?mock=1`:
  ```text
  http://localhost:3000/patient/dashboard?mock=1
  ```
- الـ JavaScript يعترض طلبات `fetch` إلى `/api/...` ويعيد بيانات تجريبية من `public/js/mock-api.js` و`public/js/mock-staff.js`.
- الوضع يبقى مفعّلاً في نفس التاب عبر `sessionStorage`.
- لإيقافه:
  ```text
  http://localhost:3000/patient/dashboard?mock=0
  ```

### 5.2 ما الذي يغطيه الـ Mock؟

| المجال | التغطية |
|---|---|
| تسجيل الدخول/2FA/Logout | استجابات تجريبية (لا تضع كوكي حقيقي). |
| الأطباء والبحث والملف | أطباء + خدمات + مواعيد + تقييمات. |
| المريض | Dashboard، حجوزات، Queue، إشعارات، تقارير، Review. |
| الطبيب | Dashboard، طلبات الحجز، Accept/Reject، Waiting List، Clinical Summary، Diagnosis، Prescription، Verification، Portfolio، Reviews. |
| الأدمن | Stats، أطباء، توثيق، مرضى، مستخدمون، حجوزات، Waiting List، خدمات، طلبات حذف. |

**تحذير:** الـ Mock ليس باك إند. أي تغيير (قبول حجز، حفظ روشتة، حذف إشعار) يحدث في ذاكرة المتصفح فقط، ويضيع عند إعادة تحميل الصفحة. لا تستخدمه لاختبار قاعدة البيانات.

---

## 6. الصفحات التي تعمل (Routes)

جميع الروابط أدناه على `http://localhost:3000`. أضف `?mock=1` لرؤية بيانات تجريبية.

### 6.1 الصفحات العامة (بدون تسجيل دخول) — 17 صفحة

| # | Route | الوصف |
|---|---|---|
| 1 | `/` | الصفحة الرئيسية (Hero، تخصصات، أطباء، CTA). |
| 2 | `/about-us` | من نحن. |
| 3 | `/contact-us` | اتصل بنا. |
| 4 | `/faq` | الأسئلة الشائعة. |
| 5 | `/privacy` | سياسة الخصوصية. |
| 6 | `/terms` | الشروط والأحكام. |
| 7 | `/refund` | سياسة الاسترجاع. |
| 8 | `/doctors` | البحث عن طبيب + فلاتر. |
| 9 | `/doctors/:id` | الملف العام للطبيب. |
| 10 | `/auth/signup-options` | اختيار نوع الحساب. |
| 11 | `/auth/login` | صفحة تسجيل الدخول. |
| 12 | `/auth/register/patient` | تسجيل مريض. |
| 13 | `/auth/register/doctor` | تسجيل طبيب. |
| 14 | `/auth/forgot-password` | نسيت كلمة المرور. |
| 15 | `/auth/reset-password/:token` | إعادة تعيين كلمة المرور. |
| 16 | `/auth/verify-email/:token` | تأكيد البريد الإلكتروني. |
| 17 | `/auth/2fa/verify` | التحقق بخطوتين. |

> صفحات `/auth/*` تعمل كواجهات، لكن الـ APIs الخاصة بها (`POST /api/auth/*`) غير منفذة. نموذج Login في وضع `?mock=1` سيعرض نجاحاً وهمياً ثم يعيدك للسيرفر الذي سيرفض الدخول لعدم وجود كوكي حقيقي.

### 6.2 صفحات المريض (تحتاج جلسة Patient) — 15 صفحة

| # | Route | الوصف | بيانات Mock مقترحة |
|---|---|---|---|
| 1 | `/patient/dashboard` | لوحة المريض: مواعيد، Queue، إحصائيات. | `?mock=1` |
| 2 | `/patient/bookings` | كل الحجوزات وحالاتها. | `?mock=1` |
| 3 | `/patient/waiting-queue?booking=bi1` | قائمة الانتظار الحية. | `?mock=1&booking=bi1` |
| 4 | `/patient/turn-notification?booking=bi1` | تنبيه اقتراب الدور. | `?mock=1&booking=bi1` |
| 5 | `/patient/decline-warning?booking=bi4` | تنبيه رفض/إلغاء. | `?mock=1&booking=bi4` |
| 6 | `/patient/appointment-cancelled?booking=bi4&reason=ازدحام` | صفحة إلغاء الموعد. | `?mock=1&booking=bi4` |
| 7 | `/patient/medical-history` | السجل الطبي. | `?mock=1` |
| 8 | `/patient/medical-report?report=r1` | التقرير الطبي/الروشتة. | `?mock=1&report=r1` |
| 9 | `/patient/review/:bookingItemId` | تقييم زيارة. | `?mock=1` مع `bi3` |
| 10 | `/patient/settings` | إعدادات المريض. | `?mock=1` |
| 11 | `/patient/notifications` | إشعارات المريض. | `?mock=1` |
| 12 | `/doctors/:id/book` | حجز موعد عند طبيب. | `?mock=1` مع `p1` |
| 13 | `/user/profile` | الملف الشخصي (يستخدم نفس View الإعدادات). | `?mock=1` |
| 14 | `/user/settings` | إعدادات الحساب. | `?mock=1` |
| 15 | `/notifications` | صفحة إشعارات مشتركة حسب دور المستخدم. | `?mock=1` |

> `/user/profile` و`/user/settings` يعرضان حالياً نفس القالب `views/patient/settings.ejs` بعنوان مختلف.

### 6.3 صفحات الطبيب (تحتاج جلسة Doctor) — 10 صفحات

| # | Route | الوصف | بيانات Mock مقترحة |
|---|---|---|---|
| 1 | `/doctor/dashboard` | لوحة الطبيب وإحصائيات اليوم. | `?mock=1` |
| 2 | `/doctor/bookings/pending` | طلبات الحجز المعلّقة. | `?mock=1` |
| 3 | `/doctor/bookings/:id` | تفاصيل جلسة/حجز. | `?mock=1` مع `db1` |
| 4 | `/doctor/waiting-list` | قائمة الانتظار + استدعاء التالي. | `?mock=1` |
| 5 | `/doctor/visits/:id/clinical-summary` | الملخص السريري للمريض. | `?mock=1` مع `di3` |
| 6 | `/doctor/visits/:id/diagnosis` | محرر التشخيص. | `?mock=1` مع `di3` |
| 7 | `/doctor/visits/:id/prescription` | محرر الروشتة. | `?mock=1` مع `di3` |
| 8 | `/doctor/verification-status` | حالة توثيق الطبيب + إعادة رفع البطاقة. | `?mock=1` |
| 9 | `/doctor/portfolio` | الملف العام والخدمات. | `?mock=1` |
| 10 | `/doctor/reviews` | تقييمات المرضى. | `?mock=1` |

ملاحظة: `/doctor/login` ليس صفحة، بل يحوّل إلى `/auth/login?role=clinician`.

### 6.4 صفحات الأدمن (تحتاج جلسة Admin) — 14 صفحة

| # | Route | الوصف | بيانات Mock مقترحة |
|---|---|---|---|
| 1 | `/admin/dashboard` | إحصائيات المنصة والرسوم البيانية. | `?mock=1` |
| 2 | `/admin/doctors` | قائمة الأطباء. | `?mock=1` |
| 3 | `/admin/doctors/verification` | طلبات توثيق الأطباء. | `?mock=1` |
| 4 | `/admin/doctors/verification/:id` | مراجعة توثيق طبيب. | `?mock=1` مع `ud5` |
| 5 | `/admin/doctors/:id` | تفاصيل طبيب. | `?mock=1` مع `ud1` |
| 6 | `/admin/patients` | قائمة المرضى. | `?mock=1` |
| 7 | `/admin/patients/:id` | تفاصيل مريض. | `?mock=1` مع `up0` |
| 8 | `/admin/users` | إدارة المستخدمين. | `?mock=1` |
| 9 | `/admin/users/:id` | تفاصيل مستخدم. | `?mock=1` مع `u1` |
| 10 | `/admin/bookings` | جلسات/حجوزات العيادات. | `?mock=1` |
| 11 | `/admin/bookings/:id` | تفاصيل جلسة. | `?mock=1` مع `ab0` |
| 12 | `/admin/waiting-list` | قوائم الانتظار. | `?mock=1` |
| 13 | `/admin/services` | مراجعة خدمات الأطباء. | `?mock=1` |
| 14 | `/admin/deletion-requests` | طلبات حذف الحسابات. | `?mock=1` |

### 6.5 Routes موثّقة لكنها غير مفعّلة

هذه موجودة في تعليقات `routes/*/index.js` أو في ملفات Render فارغة، لكنها **غير مركّبة** في `routes/index.js`:

| Route | الموديول | الحالة |
|---|---|---|
| `/book/:portfolioId` | Booking | غير مركّب |
| `/patient/queue/:bookingItemId` | BookingItem | غير مركّب |
| `/patient/deletion-requests` | DeletionRequest | غير مركّب |
| `/doctor/services` | DoctorWork | غير مركّب |
| `/notifications/settings` | Notification | غير مركّب (ولا يوجد View) |
| `/patient/medical-report/:id` | Report | غير مركّب؛ البديل الحي: `/patient/medical-report?report=...` |
| `/doctor/reports/:id` | Report | غير مركّب |

وكذلك **كل `/api/*`** ما عدا `/api/user/*` هو توثيق فقط.

---

## 7. سيناريوهات الاختبار

> قبل كل سيناريو: شغّل MongoDB + `npm run seed` + `npm start`، ثم افتح الصفحة مع `?mock=1`.
> للسيناريوهات المحمية: ضع `session_token` بالدور المطلوب أولاً.

### السيناريو A — الزائر العام (Public Visitor)

**الهدف:** التأكد من أن الصفحات العامة تعمل، والتنقل سليم، والبحث/الفلاتر تعمل.

| # | الخطوة | المتوقع |
|---|---|---|
| A1 | افتح `/` | الصفحة الرئيسية تظهر مع Hero وتخصصات وأطباء. |
| A2 | اضغط رابط "الأطباء" أو افتح `/doctors?mock=1` | شبكة أطباء مع بحث وفلاتر. |
| A3 | ابحث عن "طارق" | النتائج تُفلتر على د. طارق حسن. |
| A4 | جرّب فلتر تخصص/مدينة/سعر | النتائج تتغير بدون أخطاء Console. |
| A5 | اضغط على كارت طبيب → `/doctors/p1?mock=1` | ملف الطبيب: نبذة، خدمات، مواعيد، تقييمات. |
| A6 | افتح `/about-us`, `/contact-us`, `/faq`, `/privacy`, `/terms`, `/refund` | كل صفحة تفتح بمحتوى سليم. |
| A7 | افتح `/auth/signup-options` ثم صفحات التسجيل | النماذج تظهر مع Validation من جانب العميل. |
| A8 | افتح `/auth/login` | صفحة Login تظهر. |
| A9 | افتح `/auth/forgot-password`, `/auth/reset-password/test`, `/auth/verify-email/test`, `/auth/2fa/verify` | الصفحات تفتح بدون أخطاء. |
| A10 | افتح `/this-page-does-not-exist` | صفحة 404 منسقة. |

**ملاحظة:** لا تتوقع أن ينشئ Login جلسة حقيقية. هذا السيناريو يختبر الواجهة فقط.

---

### السيناريو B — المريض (Patient)

**التحضير:**

```bash
npm run session -- mohamed@doctory.com
```

ثم ضع الكوكي في المتصفح.

| # | الخطوة | المتوقع |
|---|---|---|
| B1 | `/patient/dashboard?mock=1` | إحصائيات + موعد قادم + حالة Queue. |
| B2 | `/patient/bookings?mock=1` | قائمة حجوزات بحالات: pending / accepted / completed / rejected. |
| B3 | افتح `/patient/waiting-queue?mock=1&booking=bi1` | رقم الدور الحالي، عدد المنتظرين، تحديث الحالة. |
| B4 | `/patient/turn-notification?mock=1&booking=bi1` | تنبيه "اقترب دورك". |
| B5 | `/patient/decline-warning?mock=1&booking=bi4` | تحذير الرفض/الإلغاء. |
| B6 | `/patient/appointment-cancelled?mock=1&booking=bi4&reason=ازدحام` | سبب الإلغاء يظهر. |
| B7 | `/patient/medical-history?mock=1` | سجل زيارات/أمراض/أدوية. |
| B8 | `/patient/medical-report?mock=1&report=r1` | تقرير طبي + روشتة. |
| B9 | `/patient/review/bi3?mock=1` | نموذج تقييم: نجوم + تعليق + إرسال. |
| B10 | `/patient/settings?mock=1` ثم `/user/profile?mock=1` ثم `/user/settings?mock=1` | بيانات الحساب + خيارات التعديل + 2FA. |
| B11 | `/patient/notifications?mock=1` و`/notifications?mock=1` | قائمة إشعارات + تعليم كمقروء/حذف. |
| B12 | `/doctors/p1/book?mock=1` | اختيار خدمة/موعد + تأكيد الحجز (Mock). |
| B13 | عطّل الـ Mock (`?mock=0`) وأعد فتح B1 | الصفحة تفتح لكن البيانات غالباً فارغة/Error — هذا متوقع. |

**نقطة قبول:** كل تفاعل في وضع Mock يغيّر الذاكرة فقط، وإعادة التحميل تعيد البيانات الأصلية.

---

### السيناريو C — الطبيب (Doctor)

**التحضير:**

```bash
npm run session -- dr.ahmed@doctory.com
```

| # | الخطوة | المتوقع |
|---|---|---|
| C1 | `/doctor/dashboard?mock=1` | إحصائيات اليوم + مواعيد. |
| C2 | `/doctor/bookings/pending?mock=1` | طلبات pending. |
| C3 | اضغط "قبول" على طلب | الحالة تتحول إلى accepted + رسالة نجاح. |
| C4 | اضغط "رفض" بدون سبب | Validation: سبب مطلوب (10 أحرف على الأقل). |
| C5 | أدخل سبباً صالحاً ثم رفض | الحالة rejected + إشعار. |
| C6 | `/doctor/bookings/db1?mock=1` | تفاصيل الجلسة والمريض. |
| C7 | `/doctor/waiting-list?mock=1` | Waiting / Completed / Removed + زر "استدعاء التالي". |
| C8 | `/doctor/visits/di3/clinical-summary?mock=1` | بيانات المريض، الحساسية، الأدوية، الزيارات السابقة. |
| C9 | `/doctor/visits/di3/diagnosis?mock=1` | كتابة تشخيص وحفظ. |
| C10 | `/doctor/visits/di3/prescription?mock=1` | إضافة دواء على الأقل ثم حفظ. |
| C11 | `/doctor/verification-status?mock=1` | حالة rejected + سبب + إعادة رفع البطاقة. |
| C12 | `/doctor/portfolio?mock=1` | تعديل بيانات الملف والخدمات. |
| C13 | `/doctor/reviews?mock=1` | تقييمات المرضى. |
| C14 | `/doctor/login` | تحويل إلى `/auth/login?role=clinician`. |

---

### السيناريو D — الأدمن (Admin)

**التحضير:**

```bash
npm run session -- admin@doctory.com
```

| # | الخطوة | المتوقع |
|---|---|---|
| D1 | `/admin/dashboard?mock=1` | إحصائيات + رسوم + توزيع حالات. |
| D2 | `/admin/doctors?mock=1` | قائمة أطباء مع حالات. |
| D3 | `/admin/doctors/verification?mock=1` ثم `/admin/doctors/verification/ud5?mock=1` | طلب توثيق ومراجعة. |
| D4 | اضغط "موافقة" | حالة الطبيب تصبح active. |
| D5 | جرّب "رفض" بدون سبب ثم بسبب صالح | Validation ثم رفض. |
| D6 | `/admin/doctors/ud1?mock=1` | تفاصيل طبيب + خدمات + إحصائيات. |
| D7 | `/admin/patients?mock=1` ثم `/admin/patients/up0?mock=1` | قائمة وتفاصيل مريض. |
| D8 | `/admin/users?mock=1` ثم `/admin/users/u1?mock=1` | إدارة المستخدمين. |
| D9 | جرّب إنشاء مستخدم | Validation للاسم/البريد/الدور، ورسالة نجاح. |
| D10 | جرّب تغيير دور/إيقاف/حذف/استعادة | رسائل نجاح أو 403 للحساب الحالي (`u1`). |
| D11 | `/admin/bookings?mock=1` ثم `/admin/bookings/ab0?mock=1` | جلسات وتفاصيل + تعديل السعة. |
| D12 | جرّب تقليل السعة أقل من المحجوز | خطأ 409 برسالة واضحة. |
| D13 | `/admin/waiting-list?mock=1` | Waiting/Completed/Removed. |
| D14 | `/admin/services?mock=1` | مراجعة خدمات (pending/active/rejected). |
| D15 | `/admin/deletion-requests?mock=1` | طلبات حذف + موافقة/رفض. |

---

### السيناريو E — اختبار الـ APIs المنفذة (`/api/user/*`)

**E1. جلب Token:**

```bash
cd /home/mossad/Desktop/backend/doctory
TOKEN=$(npm run --silent session -- mohamed@doctory.com --token-only)
```

**E2. تحديث الملف الشخصي (200):**

```bash
curl -i -X PATCH http://localhost:3000/api/user/profile \
  -H "Cookie: session_token=$TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Mohamed Hassan","phone":"+201000000101"}'
```

المتوقع:

```json
{"status":"success","message":"تم تحديث البيانات بنجاح","data":{...}}
```

**E3. Validation (400):**

```bash
curl -i -X PATCH http://localhost:3000/api/user/profile \
  -H "Cookie: session_token=$TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"email":"not-an-email"}'
```

المتوقع: `400` مع `errors` توضح أن البريد غير صالح.

**E4. تفعيل 2FA (200):**

```bash
curl -i -X POST http://localhost:3000/api/user/2fa/enable \
  -H "Cookie: session_token=$TOKEN"
```

المتوقع: `secret` و`otpauth_url`. لإلغاء التفعيل:

```bash
curl -i -X POST http://localhost:3000/api/user/2fa/disable \
  -H "Cookie: session_token=$TOKEN"
```

**E5. تغيير الدور (501):**

```bash
curl -i -X POST http://localhost:3000/api/user/change-role \
  -H "Cookie: session_token=$TOKEN"
```

المتوقع: `501` ورسالة "لم يتم تنفيذ هذه الخاصية بعد".

**E6. بدون Token:**

```bash
curl -i -X PATCH http://localhost:3000/api/user/profile \
  -H "Content-Type: application/json" -d '{"name":"X"}'
```

المتوقع حالياً: `302` تحويل إلى `/auth/login` (وليس `401`).

**E7. دور خاطئ:**

```bash
DTOKEN=$(npm run --silent session -- dr.ahmed@doctory.com --token-only)
curl -i -X PATCH http://localhost:3000/api/user/profile \
  -H "Cookie: session_token=$DTOKEN" \
  -H "Content-Type: application/json" -d '{"name":"X"}'
```

المتوقع: `403`.

**E8. رفع صورة (200):**

```bash
curl -i -X POST http://localhost:3000/api/user/upload-image \
  -H "Cookie: session_token=$TOKEN" \
  -F "image=@/path/to/photo.jpg"
```

المتوقع: `data.image_profile` مع مسار `/uploads/...`.
ملاحظة: الـ Storage يقبل الصور فقط فعلياً؛ PDF مرفوض رغم ذكره في التعليقات.

---

## 8. مصفوفة قبول سريعة

| # | الاختبار | النتيجة المتوقعة | الحالة |
|---|---|---|---|
| 1 | `npm start` | السيرفر يعمل على 3000 | ☐ |
| 2 | `/` | 200 | ☐ |
| 3 | `/doctors?mock=1` | 200 + بيانات | ☐ |
| 4 | `/patient/dashboard` بدون Token | 302 → Login | ☐ |
| 5 | `/patient/dashboard` مع Patient Token | 200 | ☐ |
| 6 | `/doctor/dashboard` مع Doctor Token | 200 | ☐ |
| 7 | `/admin/dashboard` مع Admin Token | 200 | ☐ |
| 8 | `/admin/dashboard` مع Patient Token | 403 | ☐ |
| 9 | `PATCH /api/user/profile` مع Token | 200 + JSON success | ☐ |
| 10 | `PATCH /api/user/profile` بدون Token | 302 حالياً | ☐ |
| 11 | صفحة غير موجودة | 404 منسقة | ☐ |
| 12 | `/notifications/settings` | 404 (غير مفعّلة) | ☐ |

---

## 9. القيود والمشاكل المعروفة

هذه ليست أخطاء في اختبارك؛ هي حالة معروفة في المشروع الحالي:

1. **لا يوجد Login/Register API.**
   - `routes/auth/auth.apis.js` فارغ وغير مركّب.
   - لذلك استخدم `npm run session` للصفحات المحمية.

2. **معظم APIs موثّقة فقط.**
   - فقط `/api/user/*` يعمل.
   - أي طلب لـ `/api/patient/*`, `/api/doctor/*`, `/api/admin/*`, `/api/auth/*`, `/api/bookings/*` سيرجع 404.

3. **الصفحات لا تقرأ من MongoDB مباشرة.**
   - البيانات المعروضة في الاختبار هي Mock من المتصفح.
   - لا يوجد حفظ حقيقي لتغييرات الواجهة.

4. **`/notifications/settings` غير موجود.**
   - مذكور في توثيق الموديول لكن لا Route ولا View.

5. **`/user/profile` و`/user/settings` يستخدمان نفس القالب.**
   - كلاهما `views/patient/settings.ejs`.

6. **الـ 403 غير منسّق للصفحات.**
   - الوصول بدور خاطئ يرجع JSON خام، وليس `views/errors/403.ejs`.

7. **API بدون Token يرجع 302 وليس 401.**
   - بسبب فحص `req.path` داخل `middleware/auth.js` بعد التركيب.

8. **`change-role` يرجع 501.**
   - التصميم الخاص بتوثيق الطبيب لم يكتمل.

9. **رفع PDF مرفوض فعلياً.**
   - `middleware/upload.js` يقبل الصور فقط في `diskStorage` رغم أن `allowedMimeTypes` يذكر PDF.

10. **تحذيرات Mongoose المتكررة.**
    - Duplicate schema index على `user_id`, `email`, `portfolio_id`, `work_id`.
    - تحذيرات غير قاتلة ولا تمنع التشغيل.

11. **اختبارات Jest غير مثبتة.**
    - `package.json` يذكر Jest/Supertest لكن `node_modules` لا يحتوي عليهما.
    - `npm test` سيفشل حالياً.

12. **AI Prediction غير موصول.**
    - كود `services/aiService.js` و`ml/` موجود، لكن لا Controller يستدعي `predictBooking` عند إنشاء الحجز.

---

## 10. استكشاف الأخطاء

| المشكلة | السبب المحتمل | الحل |
|---|---|---|
| `ECONNREFUSED 127.0.0.1:27017` | MongoDB غير مشغّل | `docker start doctory-mongo-dev` أو شغّل MongoDB. |
| السيرفر يخرج بعد ~20 ثانية | فشل الاتصال بـ MongoDB بعد 3 محاولات | تأكد من MongoDB و`MONGO_URI`. |
| `EADDRINUSE: 3000` | سيرفر آخر يعمل | أوقفه أو غيّر `PORT` في `.env`. |
| صفحة محمية تعيدك إلى `/auth/login` | لا يوجد `session_token` أو انتهى | أعد توليد Token وضعه في الكوكي. |
| 403 JSON | دور المستخدم لا يطابق الصفحة | استخدم Token بالدور الصحيح. |
| الصفحة تفتح لكن الجداول فارغة | `?mock=1` غير مفعّل | أضف `?mock=1`. |
| `npm run seed` يقول Skipping | توجد بيانات بالفعل | استخدم Reset (قسم 3.6) أو غيّر قاعدة البيانات. |
| Login يعرض نجاحاً ثم يعيدك للصفحة | لا يوجد كوكي حقيقي (API غير منفذ) | استخدم `npm run session`. |
| `npm test` يفشل | Jest غير مثبّت | `npm install` أو تجاهل الاختبارات حالياً. |

---

## 11. ملفات مهمة

| الملف | لماذا يهمك |
|---|---|
| `server.js` | نقطة تشغيل السيرفر. |
| `config/server-config.js` | إعداد EJS، Static، Helmet، Cookies. |
| `config/database.js` | اتصال MongoDB وإعادة المحاولة. |
| `routes/index.js` | تركيب كل الموديولات. |
| `routes/*/index.js` | توثيق كل Route (Render + API). |
| `routes/*/*.render.js` | الراوترات الحية للصفحات. |
| `logicModels/*/*.render.js` | Controllers عرض الصفحات. |
| `views/` | 90 ملف EJS (صفحات + Layouts + Partials). |
| `public/js/mock-api.js` | بيانات Mock للمريض/العام. |
| `public/js/mock-staff.js` | بيانات Mock للطبيب/الأدمن. |
| `scripts/seed.js` | بيانات الاختبار. |
| `scripts/dev-session.js` | توليد Cookie مؤقت للاختبار. |
| `docker-compose.dev.yml` | تشغيل Mongo + AI + App (يحتاج ضبط Auth). |

---

## 12. Template لتسجيل نتائج الاختبار

| # | الصفحة / السيناريو | المتصفح | النتيجة (Pass/Fail) | ملاحظات / Screenshot |
|---|---|---|---|---|
| 1 |  |  |  |  |
| 2 |  |  |  |  |
| 3 |  |  |  |  |
| 4 |  |  |  |  |
| 5 |  |  |  |  |

---

### آخر ملاحظة

الواجهات جاهزة بصرياً وتصلح لاختبار UX/UI وسيناريوهات الشاشات. أما اختبار "حفظ البيانات فعلياً" فيحتاج استكمال APIs الخاصة بكل موديول. عند اكتمالها، يمكن استبدال وضع `?mock=1` بالبيانات الحقيقية دون تغيير في الواجهة.
