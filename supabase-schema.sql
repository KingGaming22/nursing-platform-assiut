-- منصة المعهد الفني للتمريض بأسيوط — مخطط قاعدة البيانات (Supabase / Postgres)
-- التشغيل: في لوحة تحكم Supabase افتح SQL Editor والصق هذا الملف كاملًا ثم اضغط Run.
-- يمكن تشغيله أكثر من مرة بأمان (IF NOT EXISTS).
--
-- ملاحظات:
-- * كل الوصول لقاعدة البيانات يتم من الخادم فقط بمفتاح Service Role،
--   لذلك فُعّلت Row Level Security بدون سياسات: مفتاح Service Role يتجاوز RLS،
--   وأي مفتاح آخر (مثل anon) لا يستطيع قراءة أو تعديل أي صف.
-- * حاوية التخزين (bucket) لا تُنشأ من SQL — أنشئها من لوحة التحكم كما هو موضح في README.md
--   (Storage → New bucket → الاسم materials → اجعلها Private).

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('student', 'admin', 'owner')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'rejected')),
  year TEXT,
  seat_number TEXT,
  subject TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS announcements (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author_id INTEGER NOT NULL REFERENCES users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS materials (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  year TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('lecture', 'pdf', 'word', 'video', 'link')),
  file_name TEXT,
  file_path TEXT,   -- المسار داخل حاوية Supabase Storage (مثال: materials/1733...-a1b2c3.pdf)
  file_mime TEXT,
  url TEXT,         -- للروابط الخارجية فقط (kind = 'link')
  body_text TEXT,   -- نص المحاضرة (kind = 'lecture' بدون ملف أو رابط)
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'pending_review')),
  author_id INTEGER NOT NULL REFERENCES users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- محاولات تسجيل الدخول الفاشلة (حدّ التخمين): سجل واحد لكل IP
CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT PRIMARY KEY,
  fails INTEGER NOT NULL DEFAULT 0,
  first_fail TIMESTAMPTZ,
  blocked_until TIMESTAMPTZ
);

-- طلبات استرجاع كلمة المرور (عبر المالك، بدون بريد)
CREATE TABLE IF NOT EXISTS password_resets (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- إعدادات المنصة (مفتاح/قيمة): مثل review_mode = 'on'/'off'
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- فهارس لتسريع الاستعلامات الشائعة
CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_role_status ON users (role, status);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_announcements_created ON announcements (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_materials_created ON materials (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_materials_year_kind ON materials (year, kind);
CREATE INDEX IF NOT EXISTS idx_materials_status ON materials (status);
CREATE INDEX IF NOT EXISTS idx_password_resets_user_status ON password_resets (user_id, status);

-- حماية إضافية: لا أحد من خارج الخادم يقرأ الجداول (مفتاح Service Role يتجاوز RLS)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
