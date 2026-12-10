-- منصة المعهد الفني للتمريض بأسيوط — ترحيل 2026-12-11
-- التشغيل: في لوحة تحكم Supabase افتح SQL Editor والصق هذا الملف كاملًا ثم اضغط Run.
-- آمن للتكرار (IF NOT EXISTS / IF NOT EXISTS في كل عبارة)، ولا يمسّ أي بيانات موجودة:
-- الجداول users و sessions و announcements و materials لا تُعدَّل إلا بإضافة عمودين
-- جديدين إلى materials (بقيم افتراضية)، وكل الجداول الجديدة تُنشأ فارغة.
--
-- الإضافات:
-- * login_attempts   — حدّ محاولات تسجيل الدخول (5 فشل في 15 دقيقة = حظر 15 دقيقة)
-- * password_resets  — طلبات استرجاع كلمة المرور عبر المالك (بدون بريد)
-- * settings         — إعدادات المنصة (review_mode = 'on'/'off')
-- * materials.body_text — نص المحاضرة
-- * materials.status    — 'approved' أو 'pending_review' (وضع المراجعة)

CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT PRIMARY KEY,
  fails INTEGER NOT NULL DEFAULT 0,
  first_fail TIMESTAMPTZ,
  blocked_until TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS password_resets (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

ALTER TABLE materials ADD COLUMN IF NOT EXISTS body_text TEXT;
ALTER TABLE materials ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved'
  CHECK (status IN ('approved', 'pending_review'));

CREATE INDEX IF NOT EXISTS idx_materials_status ON materials (status);
CREATE INDEX IF NOT EXISTS idx_password_resets_user_status ON password_resets (user_id, status);

ALTER TABLE login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
