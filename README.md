# TeamHub v3 (High-Security Edition)

## بيانات دخول الأدمن الافتراضية:
- **Username:** `omar`
- **Password:** `Omar@2026!`
*(تقدر تغير الباسورد في أي وقت من زرار 🔑 أسفل القائمة الجانبية)*

## المميزات الأمنية المطبقة:
1. **تشفير الباسوردات بـ BCrypt (Cost Factor 12):** لا يتم تخزين أي باسورد كنص واضح في قاعدة البيانات.
2. **سياسة باسورد قوي (Strong Password Policy):** 8 أحرف على الأقل تشمل حرف كبير + حرف صغير + رقم + رمز خاص، مع مؤشر قوة حي في الواجهة، وإلزام العضو بتغيير الباسورد المؤقت عند أول تسجيل دخول.
3. **الحماية من هجمات التخمين (Brute-Force Rate Limiter):** حظر تلقائي لمدة 15 دقيقة بعد 5 محاولات دخول خاطئة، مع توقيت ثابت لمنع كشف اليوزرنيم (Timing Attack Mitigation).
4. **حماية الجلسات و CSRF:** تدوير الجلسة عند الدخول لمنع Session Fixation، كوكيز `HttpOnly` و `SameSite=Strict`، وتوكن `X-CSRF-TOKEN` لكل عمليات التعديل والحذف.
5. **تأمين الـ WebSocket:** التحقق من هوية المرسل من جلسة السيرفر مباشرة لمنع انتحال هوية أي عضو في الشات.
6. **Security Headers:** تفعيل `Content-Security-Policy`، `X-Frame-Options: DENY`، `X-Content-Type-Options: nosniff`، وإغلاق `H2 Console`.
"# DashBoardTeam" 
