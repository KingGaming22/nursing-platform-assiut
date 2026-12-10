// منصة المعهد الفني للتمريض بأسيوط — نسخة Supabase
// Node 18+ — البيانات في Supabase (Postgres + Storage) بدل SQLite المحلي
// هذا الملف يعرّف تطبيق Express ويصدّره فقط (بدون تشغيل خادم):
//   - التشغيل محليًا: server.js يستورد التطبيق ويشغّله على المنفذ PORT (الافتراضي 3000)
//   - النشر على Vercel: api/index.js يصدّر التطبيق نفسه كدالة serverless
// متغيرات البيئة المطلوبة (انظر .env.example):
//   DATABASE_URL               — سلسلة اتصال Postgres الخاصة بـ Supabase (يفضّل Transaction Pooler :6543)
//   SUPABASE_URL               — رابط مشروع Supabase
//   SUPABASE_SERVICE_ROLE_KEY  — مفتاح Service Role (سري، في الخادم فقط، لا يصل للمتصفح أبدًا)
//   SUPABASE_STORAGE_BUCKET    — اسم حاوية التخزين (الافتراضي: materials)
// إعادة النشر لا تمسح أي بيانات: قاعدة البيانات والملفات تعيش في Supabase، وليس على قرص الخادم.
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { Pool } = require('pg');
const { createClient } = require('@supabase/supabase-js');

const MAX_FILE = 25 * 1024 * 1024; // 25MB
// Vercel Hobby يحدّ جسم الطلب الواصل للدالة serverless بـ 4.5 ميجا تقريبًا،
// لذلك الملفات الأكبر من 4 ميجا تُرفع مباشرة من المتصفح إلى Supabase Storage
// برابط موقّع (انظر /api/materials/upload-url) بدل المرور عبر الدالة.
const DIRECT_UPLOAD_MIN = 4 * 1024 * 1024;
const BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'materials';

// ---------- Supabase: Postgres + Storage ----------
let pool = null;
if (process.env.DATABASE_URL) {
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }, // Supabase يفرض SSL
    // Serverless (Vercel): كل نسخة من الدالة قد تتعدد، فالاتصالات قصيرة العمر —
    // حدّ صغير للمجمّع + إغلاق سريع للاتصالات الخاملة يمنع استنزاف اتصالات
    // Supabase Transaction Pooler (المنفذ 6543) المصمم أصلًا لهذا النمط.
    max: 2,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
  });
  pool.on('error', err => console.error('خطأ في اتصال قاعدة البيانات:', err.message));
} else {
  console.error('⚠️  DATABASE_URL غير مضبوط — راجع .env.example و README.md. واجهات /api سترد 503 حتى يتم ضبطه.');
}
let supabase = null;
if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
  supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
} else {
  console.error('⚠️  SUPABASE_URL أو SUPABASE_SERVICE_ROLE_KEY غير مضبوط — رفع الملفات لن يعمل حتى يتم ضبطهما.');
}

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- helpers ----------
// pg يرجع timestamptz ككائن Date؛ الواجهة الأمامية تتوقع نص "YYYY-MM-DD HH:MM:SS" (تضيف Z بنفسها)
function fmtTs(v) {
  if (!v) return v;
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, email: u.email, role: u.role, status: u.status,
    year: u.year, seat_number: u.seat_number, subject: u.subject, created_at: fmtTs(u.created_at) };
}
function fmtRow(r) { return { ...r, created_at: fmtTs(r.created_at) }; }

function requireDb(req, res, next) {
  if (!pool) return res.status(503).json({ error: 'قاعدة البيانات غير مهيأة بعد — أكمل خطوات الإعداد في README.md (DATABASE_URL)' });
  next();
}
function requireStorage(req, res, next) {
  if (!supabase) return res.status(503).json({ error: 'التخزين غير مهيأ بعد — أكمل خطوات الإعداد في README.md (SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY)' });
  next();
}

async function auth(req, res, next) {
  const token = req.headers.cookie && (req.headers.cookie.split(';').map(s => s.trim()).find(s => s.startsWith('session=')) || '').slice(8);
  if (!token) return res.status(401).json({ error: 'غير مسجل دخول' });
  try {
    const s = await pool.query('SELECT user_id FROM sessions WHERE token=$1', [token]);
    if (!s.rows.length) return res.status(401).json({ error: 'جلسة منتهية' });
    const u = await pool.query('SELECT * FROM users WHERE id=$1', [s.rows[0].user_id]);
    if (!u.rows.length || u.rows[0].status !== 'active') return res.status(401).json({ error: 'الحساب غير مفعّل' });
    req.user = u.rows[0];
    next();
  } catch (e) {
    console.error('auth error:', e.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  }
}
const isOwner = u => u.role === 'owner';
const canPublish = u => isOwner(u) || u.role === 'admin'; // أدمن معتمَد = كل صلاحيات المالك ما عدا الإعلانات
const canDelete = (u, authorId) => isOwner(u) || u.id === authorId;

app.use('/api', requireDb); // كل واجهات API تحتاج قاعدة البيانات (ما عدا /health)

// ---------- auth ----------
app.post('/api/register', async (req, res) => {
  const { name, email, password, role, year, seatNumber, subject } = req.body || {};
  if (!name || !email || !password || !role) return res.status(400).json({ error: 'أكمل كل البيانات المطلوبة' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'البريد الإلكتروني غير صحيح' });
  if (password.length < 6) return res.status(400).json({ error: 'كلمة المرور 6 أحرف على الأقل' });
  if (role !== 'student' && role !== 'admin') return res.status(400).json({ error: 'نوع الحساب غير صحيح' });
  if (role === 'student' && year !== 'الأولى' && year !== 'الثانية') return res.status(400).json({ error: 'اختر الفرقة: الأولى أو الثانية' });
  if (role === 'admin' && !subject) return res.status(400).json({ error: 'اكتب المادة أو التخصص' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // قفل استشاري داخل المعاملة يمنع تسجيلين متزامنين من أن يصبحا مالكًا معًا
    // (موجود في Postgres الحقيقي؛ إن لم يكن متاحًا نكمل بدونه مع تحذير في السجل)
    try { await client.query('SELECT pg_advisory_xact_lock($1)', [20261210]); }
    catch (e) { console.warn('تحذير: قفل التسجيل غير متاح:', e.message); }
    const count = await client.query('SELECT COUNT(*)::int AS c FROM users');
    const isFirst = count.rows[0].c === 0;
    const finalRole = isFirst ? 'owner' : role;       // أول حساب في المنصة = المالك، ومالك واحد فقط للأبد
    const status = finalRole === 'admin' ? 'pending' : 'active'; // الأدمن ينتظر موافقة المالك
    const hash = bcrypt.hashSync(password, 10);
    const ins = await client.query(
      `INSERT INTO users (name,email,password_hash,role,status,year,seat_number,subject)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [name.trim(), email.toLowerCase(), hash, finalRole, status,
        role === 'student' ? year : null, seatNumber || null, role === 'admin' ? subject : null]);
    const user = ins.rows[0];
    let token = null;
    if (status !== 'pending') {
      token = crypto.randomBytes(32).toString('hex');
      await client.query('INSERT INTO sessions (token,user_id) VALUES ($1,$2)', [token, user.id]);
    }
    await client.query('COMMIT');
    if (status === 'pending') {
      return res.json({ ok: true, pendingApproval: true, message: 'تم إرسال طلبك، انتظر موافقة المالك' });
    }
    res.cookie('session', token, { httpOnly: true, sameSite: 'lax', maxAge: 30 * 24 * 3600 * 1000, path: '/' });
    res.json({ ok: true, user: publicUser(user) });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') return res.status(400).json({ error: 'هذا البريد مسجل بالفعل' });
    console.error('register error:', e.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  } finally {
    client.release();
  }
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body || {};
  try {
    const r = await pool.query('SELECT * FROM users WHERE email=$1', [(email || '').toLowerCase()]);
    const user = r.rows[0];
    if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
      return res.status(401).json({ error: 'البريد أو كلمة المرور غير صحيحة' });
    }
    if (user.status === 'pending') return res.status(403).json({ error: 'انتظر موافقة المالك', pendingApproval: true });
    if (user.status === 'rejected') return res.status(403).json({ error: 'تم رفض طلب حسابك من المالك' });
    const token = crypto.randomBytes(32).toString('hex');
    await pool.query('INSERT INTO sessions (token,user_id) VALUES ($1,$2)', [token, user.id]);
    res.cookie('session', token, { httpOnly: true, sameSite: 'lax', maxAge: 30 * 24 * 3600 * 1000, path: '/' });
    res.json({ ok: true, user: publicUser(user) });
  } catch (e) {
    console.error('login error:', e.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  }
});

app.post('/api/logout', auth, async (req, res) => {
  const token = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('session='))?.slice(8);
  if (token) await pool.query('DELETE FROM sessions WHERE token=$1', [token]).catch(() => {});
  res.clearCookie('session', { path: '/' });
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

// ---------- home / dashboard data ----------
app.get('/api/home', auth, async (req, res) => {
  const u = req.user;
  try {
    const c = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM users WHERE role='student' AND status='active') AS students,
        (SELECT COUNT(*)::int FROM users WHERE role IN ('admin','owner') AND status='active') AS admins,
        (SELECT COUNT(*)::int FROM announcements) AS announcements,
        (SELECT COUNT(*)::int FROM materials) AS materials,
        (SELECT COUNT(*)::int FROM users WHERE role='admin' AND status='pending') AS "pendingAdmins"`);
    const counts = c.rows[0];
    const announcements = (await pool.query(`
      SELECT a.*, u.name AS author_name FROM announcements a JOIN users u ON u.id=a.author_id
      ORDER BY a.id DESC LIMIT 50`)).rows.map(r => ({ ...fmtRow(r), canDelete: canDelete(u, r.author_id) }));
    const materials = (await pool.query(`
      SELECT m.*, u.name AS author_name FROM materials m JOIN users u ON u.id=m.author_id
      ORDER BY m.id DESC LIMIT 100`)).rows.map(r => ({ ...fmtRow(r), canDelete: canDelete(u, r.author_id) }));
    const out = { user: publicUser(u), counts, announcements, materials };
    if (isOwner(u)) {
      out.pendingAdmins = (await pool.query(
        "SELECT id,name,email,subject,created_at FROM users WHERE role='admin' AND status='pending' ORDER BY id")).rows.map(fmtRow);
      out.members = (await pool.query(
        'SELECT id,name,email,role,status,year,subject,created_at FROM users ORDER BY id')).rows.map(fmtRow);
    }
    res.json(out);
  } catch (e) {
    console.error('home error:', e.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  }
});

// ---------- admin approval (owner only) ----------
app.post('/api/admin/approve/:id', auth, async (req, res) => {
  if (!isOwner(req.user)) return res.status(403).json({ error: 'للمالك فقط' });
  try {
    const t = await pool.query("SELECT * FROM users WHERE id=$1 AND role='admin' AND status='pending'", [req.params.id]);
    if (!t.rows.length) return res.status(404).json({ error: 'لا يوجد طلب معلق بهذا الرقم' });
    await pool.query("UPDATE users SET status='active' WHERE id=$1", [t.rows[0].id]);
    res.json({ ok: true, message: 'تمت الموافقة، يستطيع الأدمن تسجيل الدخول الآن' });
  } catch (e) {
    console.error('approve error:', e.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  }
});
app.post('/api/admin/reject/:id', auth, async (req, res) => {
  if (!isOwner(req.user)) return res.status(403).json({ error: 'للمالك فقط' });
  try {
    const t = await pool.query("SELECT * FROM users WHERE id=$1 AND role='admin' AND status='pending'", [req.params.id]);
    if (!t.rows.length) return res.status(404).json({ error: 'لا يوجد طلب معلق بهذا الرقم' });
    await pool.query("UPDATE users SET status='rejected' WHERE id=$1", [t.rows[0].id]);
    res.json({ ok: true, message: 'تم رفض الطلب' });
  } catch (e) {
    console.error('reject error:', e.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  }
});

// ---------- announcements (owner only) ----------
app.post('/api/announcements', auth, async (req, res) => {
  if (!isOwner(req.user)) return res.status(403).json({ error: 'نشر الإعلانات للمالك فقط' });
  const { title, body } = req.body || {};
  if (!title || !body) return res.status(400).json({ error: 'اكتب عنوان الإعلان ونصه' });
  try {
    const info = await pool.query('INSERT INTO announcements (title,body,author_id) VALUES ($1,$2,$3) RETURNING id', [title, body, req.user.id]);
    res.json({ ok: true, id: info.rows[0].id });
  } catch (e) {
    console.error('announcement error:', e.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  }
});
app.delete('/api/announcements/:id', auth, async (req, res) => {
  try {
    const a = await pool.query('SELECT * FROM announcements WHERE id=$1', [req.params.id]);
    if (!a.rows.length) return res.status(404).json({ error: 'الإعلان غير موجود' });
    if (!canDelete(req.user, a.rows[0].author_id)) return res.status(403).json({ error: 'الحذف متاح للي نشر العنصر أو لمالك المنصة بس' });
    await pool.query('DELETE FROM announcements WHERE id=$1', [a.rows[0].id]);
    res.json({ ok: true });
  } catch (e) {
    console.error('delete announcement error:', e.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  }
});

// ---------- materials ----------
// رابط رفع موقّع للملفات الكبيرة (فوق 4 ميجا): المتصفح يرفع الملف مباشرة إلى
// Supabase Storage بهذا الرابط، ثم يرسل مسار الملف إلى POST /api/materials.
// بهذا لا يمر الملف الكبير عبر دالة Vercel serverless أصلًا (حدّ جسم الطلب 4.5 ميجا).
app.post('/api/materials/upload-url', auth, async (req, res) => {
  if (!canPublish(req.user)) return res.status(403).json({ error: 'النشر للمالك والأدمن المعتمَد فقط' });
  if (!supabase) return res.status(503).json({ error: 'التخزين غير مهيأ بعد — أكمل خطوات الإعداد في README.md (SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY)' });
  const { fileName, fileMime } = req.body || {};
  if (!fileName || !/\.(pdf|docx?|mp4|webm|mov|mkv)$/i.test(fileName)) {
    return res.status(400).json({ error: 'الملف المسموح: PDF أو Word أو فيديو' });
  }
  try {
    const filePath = storagePathFor(fileName);
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(filePath);
    if (error || !data?.signedUrl) throw new Error(error?.message || 'تعذر تجهيز رابط الرفع');
    res.json({ ok: true, uploadUrl: data.signedUrl, path: filePath, fileName, fileMime: fileMime || null });
  } catch (e) {
    console.error('upload-url error:', e.message);
    res.status(500).json({ error: 'تعذر تجهيز رابط الرفع' });
  }
});
const upload = multer({
  storage: multer.memoryStorage(), // الملف يبقى في الذاكرة ثم يُرفع إلى Supabase Storage — لا شيء يُحفظ على قرص الخادم
  limits: { fileSize: MAX_FILE },
  fileFilter: (req, file, cb) => {
    const ok = /\.(pdf|docx?|mp4|webm|mov|mkv)$/i.test(file.originalname);
    cb(ok ? null : new Error('الملف المسموح: PDF أو Word أو فيديو'), ok);
  },
});
function kindOf(filename) {
  if (/\.pdf$/i.test(filename)) return 'pdf';
  if (/\.docx?$/i.test(filename)) return 'word';
  return 'video';
}
function storagePathFor(filename) {
  const ext = (filename.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  return `materials/${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
}
app.post('/api/materials', auth, (req, res) => {
  if (!canPublish(req.user)) return res.status(403).json({ error: 'النشر للمالك والأدمن المعتمَد فقط' });
  upload.single('file')(req, res, async err => {
    if (err) return res.status(400).json({ error: err.message || 'فشل رفع الملف' });
    const { title, subject, year, url } = req.body || {};
    if (!title || !subject || (year !== 'الأولى' && year !== 'الثانية')) {
      return res.status(400).json({ error: 'اكتب العنوان والمادة والفرقة' });
    }
    let kind = 'lecture', fileName = null, filePath = null, fileMime = null, link = null;
    try {
      if (req.file) {
        if (!supabase) return res.status(503).json({ error: 'التخزين غير مهيأ بعد — أكمل خطوات الإعداد في README.md (SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY)' });
        kind = kindOf(req.file.originalname);
        fileName = req.file.originalname;
        filePath = storagePathFor(req.file.originalname);
        fileMime = req.file.mimetype;
        const { error } = await supabase.storage.from(BUCKET).upload(filePath, req.file.buffer, {
          contentType: fileMime, upsert: false,
        });
        if (error) throw new Error('فشل رفع الملف إلى التخزين: ' + error.message);
      } else if (req.body && req.body.filePath) {
        // ملف رُفع مسبقًا مباشرة إلى Supabase Storage برابط موقّع
        // (المسار الكبير على Vercel — انظر /api/materials/upload-url).
        // المسار يُولَّد من الخادم أصلًا، ونقبل هنا فقط مسارات مطابقة لنمطه،
        // ثم نتأكد أن الملف وصل فعلًا إلى التخزين قبل حفظ السجل.
        if (!supabase) return res.status(503).json({ error: 'التخزين غير مهيأ بعد — أكمل خطوات الإعداد في README.md (SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY)' });
        filePath = req.body.filePath;
        if (!/^materials\/\d+-[0-9a-f]{16}\.(pdf|docx?|mp4|webm|mov|mkv)$/i.test(filePath)) {
          return res.status(400).json({ error: 'مسار الملف غير صحيح' });
        }
        fileName = req.body.fileName || filePath.split('/').pop();
        fileMime = req.body.fileMime || null;
        kind = kindOf(fileName);
        const base = filePath.split('/').pop();
        const { data: listed, error: listErr } = await supabase.storage.from(BUCKET).list('materials', { search: base });
        if (listErr || !listed || !listed.some(f => f.name === base)) {
          filePath = null; // لا تحذف شيئًا — الملف لم يُرفع أصلًا
          return res.status(400).json({ error: 'الملف لم يصل إلى التخزين بعد — أعد الرفع' });
        }
      } else if (url) {
        kind = 'link'; link = url;
      }
      const info = await pool.query(
        `INSERT INTO materials (title,subject,year,kind,file_name,file_path,file_mime,url,author_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [title, subject, year, kind, fileName, filePath, fileMime, link, req.user.id]);
      res.json({ ok: true, id: info.rows[0].id });
    } catch (e) {
      console.error('material error:', e.message);
      // إن فشل الحفظ بعد رفع الملف، امسح الملف اليتيم من التخزين
      if (filePath) await supabase.storage.from(BUCKET).remove([filePath]).catch(() => {});
      res.status(500).json({ error: e.message || 'خطأ في الخادم' });
    }
  });
});
// رابط الملف: يعيد توجيهًا إلى رابط موقّع من Supabase Storage صالح لمدة ساعة (الواجهة الأمامية تستخدمه كما هو)
app.get('/api/materials/:id/file', auth, requireStorage, async (req, res) => {
  try {
    const m = await pool.query('SELECT * FROM materials WHERE id=$1', [req.params.id]);
    if (!m.rows.length || !m.rows[0].file_path) return res.status(404).json({ error: 'لا يوجد ملف' });
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(m.rows[0].file_path, 3600);
    if (error || !data?.signedUrl) return res.status(404).json({ error: 'الملف غير موجود على الخادم' });
    res.redirect(data.signedUrl);
  } catch (e) {
    console.error('file url error:', e.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  }
});
app.delete('/api/materials/:id', auth, async (req, res) => {
  try {
    const m = await pool.query('SELECT * FROM materials WHERE id=$1', [req.params.id]);
    if (!m.rows.length) return res.status(404).json({ error: 'المحتوى غير موجود' });
    if (!canDelete(req.user, m.rows[0].author_id)) return res.status(403).json({ error: 'الحذف متاح للي نشر العنصر أو لمالك المنصة بس' });
    await pool.query('DELETE FROM materials WHERE id=$1', [m.rows[0].id]);
    if (m.rows[0].file_path && supabase) {
      await supabase.storage.from(BUCKET).remove([m.rows[0].file_path]).catch(() => {});
    }
    res.json({ ok: true });
  } catch (e) {
    console.error('delete material error:', e.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  }
});

app.get('/health', (req, res) => res.json({ ok: true, db: !!pool, storage: !!supabase }));

// يصدّر التطبيق فقط — التشغيل في server.js (محليًا) أو api/index.js (Vercel serverless).
module.exports = { app, DIRECT_UPLOAD_MIN };
