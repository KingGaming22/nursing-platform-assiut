// واجهة منصة المعهد الفني للتمريض بأسيوط
let ME = null, HOME = null, mode = 'login';
let ownerWelcomeShown = false;
let loadedMaterials = [], loadedAnnouncements = [];
let matOffset = 0, annOffset = 0, matTotal = 0, annTotal = 0;
let lastTempPass = null;
let searchTimer = null;
const MAT_LIMIT = 20, ANN_LIMIT = 10;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ---- مؤشر تحميل على الأزرار ----
function setBusy(btn, text) {
  if (!btn) return;
  if (btn.dataset.origText === undefined) btn.dataset.origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = text;
}
function restoreBusy(btn) {
  if (!btn) return;
  btn.disabled = false;
  if (btn.dataset.origText !== undefined) { btn.textContent = btn.dataset.origText; delete btn.dataset.origText; }
}

function showLoginScreen(message) {
  ME = null; HOME = null;
  $('#main-screen').classList.add('hidden');
  $('#auth-screen').classList.remove('hidden');
  $('#userchip').classList.add('hidden');
  closeDrawer();
  syncDrawerAuth();
  setMode('login');
  if (message) msg($('#auth-msg'), message, true);
}

async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && (ME || !$('#main-screen').classList.contains('hidden'))) {
    showLoginScreen('انتهت جلستك، سجّل دخولك مرة أخرى');
    throw new Error(j.error || 'انتهت جلستك، سجّل دخولك مرة أخرى');
  }
  if (!r.ok) throw new Error(j.error || 'حدث خطأ');
  return j;
}
function msg(el, text, red) {
  if (!el) return;
  el.innerHTML = text ? `<div class="notice${red ? ' red' : ''}">${esc(text)}</div>` : '';
}

// ---- القائمة الجانبية (☰) — تنزلق من اليمين (RTL) ----
function openDrawer() {
  $('#drawer').classList.add('open');
  $('#drawer-overlay').classList.remove('hidden');
  $('#menu-btn').setAttribute('aria-expanded', 'true');
}
function closeDrawer() {
  const d = $('#drawer');
  if (!d) return;
  d.classList.remove('open');
  $('#drawer-overlay').classList.add('hidden');
  $('#menu-btn').setAttribute('aria-expanded', 'false');
}
// إظهار / إخفاء عناصر القائمة حسب حالة الدخول والدور
function syncDrawerAuth() {
  const loggedIn = !!ME;
  $('#menu-publish').classList.toggle('hidden', !(loggedIn && (ME.role === 'owner' || ME.role === 'admin')));
  $('#menu-dashboard').classList.toggle('hidden', !(loggedIn && ME.role === 'owner'));
  $('#menu-account').classList.toggle('hidden', !loggedIn);
  $('#menu-logout').classList.toggle('hidden', !loggedIn);
  $('#menu-login').classList.toggle('hidden', loggedIn);
}
// الانتقال بين الأقسام: إظهار القسم المطلوب فقط، وتحديث التمييز في القائمة، وإغلاق الدرج
function showTab(k) {
  ['home', 'publish', 'dashboard', 'account'].forEach(key => $(`#section-${key}`).classList.toggle('hidden', key !== k));
  document.querySelectorAll('.menu-item[data-tab]').forEach(it => it.classList.toggle('active', it.dataset.tab === k));
  closeDrawer();
}
async function doLogout() {
  try { await api('/api/logout', { method: 'POST' }); } catch {}
  location.reload();
}
$('#menu-btn').onclick = () => $('#drawer').classList.contains('open') ? closeDrawer() : openDrawer();
$('#drawer-close').onclick = closeDrawer;
$('#drawer-overlay').onclick = closeDrawer;
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });
document.querySelectorAll('.menu-item[data-tab]').forEach(it => it.onclick = () => {
  if (!ME) { closeDrawer(); return; } // قبل الدخول: القائمة تعرض الرئيسية فقط، وإغلاق الدرج يكفي
  showTab(it.dataset.tab);
});
$('#menu-login').onclick = () => { closeDrawer(); const em = $('#f-email'); if (em) em.focus(); };
$('#menu-logout').onclick = doLogout;

// ---- شاشة الدخول / التسجيل ----
function setMode(m) {
  mode = m;
  $('#auth-title').textContent = m === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب جديد';
  $('#auth-submit').textContent = m === 'login' ? 'دخول' : 'إنشاء الحساب';
  $('#switch-btn').textContent = m === 'login' ? 'إنشاء حساب جديد' : 'لديك حساب؟ سجل دخول';
  $('#auth-switch').firstChild.textContent = m === 'login' ? 'ليس لديك حساب؟ ' : 'لديك حساب بالفعل؟ ';
  ['reg-name-wrap', 'reg-role-wrap'].forEach(id => $(`#${id}`).classList.toggle('hidden', m === 'login'));
  syncRoleFields();
}
function syncRoleFields() {
  const show = mode === 'register';
  const isAdmin = $('#f-role').value === 'admin';
  $('#student-fields').classList.toggle('hidden', !(show && !isAdmin));
  $('#admin-fields').classList.toggle('hidden', !(show && isAdmin));
}
$('#switch-btn').onclick = () => setMode(mode === 'login' ? 'register' : 'login');
$('#f-role').onchange = syncRoleFields;

// إظهار / إخفاء كلمة المرور (دخول وتسجيل — نفس الحقل)
$('#pw-toggle').onclick = () => {
  const input = $('#f-password');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  $('#pw-toggle').textContent = show ? '🙈' : '👁️';
  $('#pw-toggle').setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
};

// ---- نسيت كلمة المرور ----
$('#forgot-link').onclick = () => {
  $('#auth-form').classList.add('hidden');
  $('#auth-switch').classList.add('hidden');
  $('#forgot-link').parentElement.classList.add('hidden');
  $('#forgot-wrap').classList.remove('hidden');
  msg($('#forgot-msg'), '');
};
$('#forgot-back').onclick = () => {
  $('#forgot-wrap').classList.add('hidden');
  $('#auth-form').classList.remove('hidden');
  $('#auth-switch').classList.remove('hidden');
  $('#forgot-link').parentElement.classList.remove('hidden');
};
$('#forgot-form').onsubmit = async e => {
  e.preventDefault();
  const btn = $('#forgot-submit');
  setBusy(btn, 'جارٍ الإرسال...');
  try {
    const j = await api('/api/forgot-password', { method: 'POST', body: JSON.stringify({ email: $('#fp-email').value.trim() }) });
    msg($('#forgot-msg'), j.message || 'تم إرسال طلبك إلى مالك المنصة.');
  } catch (err) { msg($('#forgot-msg'), err.message, true); }
  finally { restoreBusy(btn); }
};

$('#auth-form').onsubmit = async e => {
  e.preventDefault();
  const btn = $('#auth-submit');
  const email = $('#f-email').value.trim(), password = $('#f-password').value;
  setBusy(btn, mode === 'login' ? 'جارٍ تسجيل الدخول...' : 'جارٍ إنشاء الحساب...');
  try {
    if (mode === 'login') {
      const j = await api('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      ME = j.user;
      try { await enterApp(); } catch (err) { msg($('#auth-msg'), err.message, true); return; }
    } else {
      const body = { name: $('#f-name').value.trim(), email, password, role: $('#f-role').value,
        year: $('#f-year').value, seatNumber: $('#f-seat').value.trim(), subject: $('#f-subject').value.trim() };
      const j = await api('/api/register', { method: 'POST', body: JSON.stringify(body) });
      if (j.pendingApproval) { msg($('#auth-msg'), 'تم إرسال طلبك بنجاح — انتظر موافقة المالك، وستستطيع تسجيل الدخول بعد الموافقة.'); return; }
      ME = j.user;
      try { await enterApp(); } catch (err) { msg($('#auth-msg'), err.message, true); return; }
      if (j.isFirstOwner && !ownerWelcomeShown) {
        ownerWelcomeShown = true;
        $('#owner-welcome').classList.remove('hidden');
      }
    }
  } catch (err) { msg($('#auth-msg'), err.message, true); }
  finally { restoreBusy(btn); }
};
$('#owner-welcome-close').onclick = () => $('#owner-welcome').classList.add('hidden');

// ---- التطبيق ----
function roleLabel(u) {
  return u.role === 'owner' ? 'مالك المنصة 👑' : u.role === 'admin' ? 'أدمن' : 'طالب';
}
function updateDashboardBadge() {
  const n = HOME?.counts?.pendingAdmins ?? HOME?.pendingAdmins?.length ?? 0;
  const badge = $('#dash-badge');
  badge.textContent = n > 0 ? String(n) : '';
  badge.classList.toggle('hidden', n <= 0);
}
async function enterApp() {
  $('#auth-screen').classList.add('hidden');
  $('#main-screen').classList.remove('hidden');
  const chip = $('#userchip');
  chip.classList.remove('hidden');
  chip.innerHTML = `<div class="name">${esc(ME.name)} ${ME.role === 'owner' ? '<span class="crown">👑</span>' : ''}</div>
    <div><span class="badge">${roleLabel(ME)}</span> ${esc(ME.year ? 'الفرقة ' + ME.year : ME.subject || '')}</div>
    <div><button class="btn ghost small" id="logout-btn" style="margin-top:6px">تسجيل الخروج</button></div>`;
  $('#logout-btn').onclick = doLogout;
  $('#announce-form-wrap').classList.toggle('hidden', ME.role !== 'owner');
  syncDrawerAuth();
  // القسم الافتراضي بعد الدخول: الرئيسية (يعيد ضبط أي قسم كان مفتوحًا قبل تسجيل الخروج)
  showTab('home');
  try { await loadHome(true); } catch (err) {
    // loadHome يعرض رسالة خطأ في منطقة الإحصائيات بدل الشاشة الفارغة
    if (ME) msg($('#auth-msg'), err.message, true);
    throw err;
  }
}
function currentFilters() {
  return {
    q: ($('#filter-q').value || '').trim(),
    subject: ($('#filter-subject').value || '').trim(),
    year: $('#filter-year').value,
    kind: $('#filter-kind').value,
  };
}
async function fetchHomePage(mOff, aOff) {
  const f = currentFilters();
  const qs = new URLSearchParams({
    q: f.q, subject: f.subject, year: f.year, kind: f.kind,
    matOffset: String(mOff), matLimit: String(MAT_LIMIT),
    annOffset: String(aOff), annLimit: String(ANN_LIMIT),
  });
  return api('/api/home?' + qs.toString());
}
async function loadHome(reset = true) {
  if (reset) { matOffset = 0; annOffset = 0; }
  try {
    HOME = await fetchHomePage(matOffset, annOffset);
    ME = HOME.user;
    if (reset) {
      loadedMaterials = [...(HOME.materials || [])];
      loadedAnnouncements = [...(HOME.announcements || [])];
    }
    matTotal = HOME.materialsTotal ?? HOME.counts?.materials ?? loadedMaterials.length;
    annTotal = HOME.announcementsTotal ?? HOME.counts?.announcements ?? loadedAnnouncements.length;
  } catch (err) {
    // لا شاشة فارغة أبدًا: رسالة خطأ واضحة في منطقة الإحصائيات
    $('#stats').innerHTML = `<div class="notice red">${esc(err.message || 'تعذّر تحميل الصفحة الرئيسية — حاول تحديث الصفحة.')}</div>`;
    throw err;
  }
  const c = HOME.counts;
  $('#stats').innerHTML = `
    <div class="stat"><b>${c.students}</b><span>طالب</span></div>
    <div class="stat"><b>${c.admins}</b><span>أدمن ومالك</span></div>
    <div class="stat"><b>${c.announcements}</b><span>إعلان</span></div>
    <div class="stat"><b>${c.materials}</b><span>محاضرة / ملف</span></div>
    <div class="stat${c.pendingAdmins ? ' alert' : ''}"><b>${c.pendingAdmins}</b><span>طلب أدمن معلّق</span></div>`;
  $('#pending-banner').innerHTML = (ME.role === 'owner' && c.pendingAdmins)
    ? `<div class="notice"><b>⚠️ لديك ${c.pendingAdmins} طلب أدمن معلّق — راجع لوحة التحكم الآن.</b></div>` : '';
  updateDashboardBadge();
  fillAccount();
  renderAnnouncements(); renderMaterials(); renderDashboard();
}
async function loadMoreMaterials(btn) {
  setBusy(btn, 'جارٍ التحميل...');
  try {
    matOffset += MAT_LIMIT;
    const j = await fetchHomePage(matOffset, annOffset);
    HOME = j; ME = j.user;
    loadedMaterials = loadedMaterials.concat(j.materials || []);
    matTotal = j.materialsTotal ?? j.counts?.materials ?? loadedMaterials.length;
    renderMaterials();
  } catch (err) { matOffset -= MAT_LIMIT; alert(err.message); }
  finally { restoreBusy(btn); }
}
async function loadMoreAnnouncements(btn) {
  setBusy(btn, 'جارٍ التحميل...');
  try {
    annOffset += ANN_LIMIT;
    const j = await fetchHomePage(matOffset, annOffset);
    HOME = j; ME = j.user;
    loadedAnnouncements = loadedAnnouncements.concat(j.announcements || []);
    annTotal = j.announcementsTotal ?? j.counts?.announcements ?? loadedAnnouncements.length;
    renderAnnouncements();
  } catch (err) { annOffset -= ANN_LIMIT; alert(err.message); }
  finally { restoreBusy(btn); }
}
$('#more-materials').onclick = e => loadMoreMaterials(e.currentTarget);
$('#more-announcements').onclick = e => loadMoreAnnouncements(e.currentTarget);
function updateMoreButtons() {
  $('#more-materials').classList.toggle('hidden', loadedMaterials.length >= matTotal);
  $('#more-announcements').classList.toggle('hidden', loadedAnnouncements.length >= annTotal);
  $('#materials-count').textContent = matTotal ? `عرض ${loadedMaterials.length} من ${matTotal}` : '';
  $('#announcements-count').textContent = annTotal ? `عرض ${loadedAnnouncements.length} من ${annTotal}` : '';
}

function dateBlock(d) {
  const dt = new Date(d + 'Z');
  return `<div class="dateblock"><b>${dt.getDate()}</b><span>${dt.toLocaleDateString('ar-EG', { month: 'short' })} ${dt.getFullYear()}</span></div>`;
}
function renderAnnouncements() {
  const box = $('#announcements');
  const list = loadedAnnouncements.length ? loadedAnnouncements : (HOME?.announcements || []);
  if (!list.length) { box.innerHTML = '<div class="empty">لا توجد إعلانات بعد.</div>'; }
  else {
    box.innerHTML = list.map(a => `
    <article class="announce">${dateBlock(a.created_at)}
      <div><h3>${esc(a.title)}</h3><p>${esc(a.body)}</p>
      <div class="meta">بواسطة ${esc(a.author_name)} — ${new Date(a.created_at + 'Z').toLocaleString('ar-EG')}</div>
      ${a.canDelete ? `<div class="actions"><button class="btn danger" onclick="delAnnounce(${a.id}, this)">حذف</button></div>` : ''}
      </div></article>`).join('');
  }
  updateMoreButtons();
}
const KIND = { lecture: 'محاضرة', pdf: 'PDF', word: 'Word', video: 'فيديو', link: 'رابط' };
function renderMaterials() {
  // الفلترة خادمًا الآن: نعرض الصفحة المحمّلة كما وصلت
  const list = loadedMaterials.length ? loadedMaterials : (HOME?.materials || []);
  const box = $('#materials');
  if (!list.length) { box.innerHTML = '<div class="empty">لا يوجد محتوى مطابق بعد.</div>'; updateMoreButtons(); return; }
  box.innerHTML = list.map(m => {
    const isLecture = m.kind === 'lecture';
    const hasText = !!m.body_text;
    const hasFile = !!m.file_name;
    let bodyHtml = '';
    if (isLecture && hasText) {
      bodyHtml = `<details><summary>قراءة المحاضرة</summary><p>${esc(m.body_text)}</p></details>`;
    } else if (isLecture && !hasText && !hasFile) {
      bodyHtml = `<p class="meta">محاضرة بلا محتوى — تواصل مع الناشر</p>`;
    }
    const mediaHtml = m.kind === 'video' && hasFile
      ? `<video controls preload="metadata" style="width:100%;border-radius:8px" src="/api/materials/${m.id}/file">متصفحك لا يدعم تشغيل الفيديو.</video>
         <div class="actions"><a class="btn small" href="/api/materials/${m.id}/file" target="_blank" rel="noopener">فتح في تبويب جديد</a></div>`
      : '';
    return `
    <article class="card">
      <h3>${esc(m.title)}</h3>
      <div><span class="tag">${KIND[m.kind] || m.kind}</span><span class="tag">${esc(m.subject)}</span><span class="tag">الفرقة ${esc(m.year)}</span>${m.status === 'pending_review' ? '<span class="tag">⏳ قيد المراجعة</span>' : ''}</div>
      <div class="meta">بواسطة ${esc(m.author_name)} — ${new Date(m.created_at + 'Z').toLocaleDateString('ar-EG')}</div>
      ${mediaHtml}
      ${bodyHtml}
      <div class="actions">
        ${m.kind === 'link' ? `<a class="btn small" href="${esc(m.url)}" target="_blank" rel="noopener">فتح الرابط</a>` : ''}
        ${hasFile && m.kind !== 'video' ? `<a class="btn small" href="/api/materials/${m.id}/file" target="_blank">فتح / تنزيل ${esc(m.file_name)}</a>` : ''}
        ${m.canDelete ? `<button class="btn danger" onclick="delMaterial(${m.id}, this)">حذف</button>` : ''}
      </div>
    </article>`;
  }).join('');
  updateMoreButtons();
}

// الفلاتر: بحث (debounce ~400ms) + مادة (debounce) + فرقة/نوع (فوري) — كلها خادمًا
function onFilterChange() { loadHome(true).catch(() => {}); }
function onFilterInputDebounced() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadHome(true).catch(() => {}), 400);
}
$('#filter-q').addEventListener('input', onFilterInputDebounced);
$('#filter-subject').addEventListener('input', onFilterInputDebounced);
$('#filter-year').onchange = onFilterChange;
$('#filter-kind').onchange = onFilterChange;

function renderDashboard() {
  if (ME.role !== 'owner') return;
  // كلمة المرور المؤقتة (تُعرض مرة واحدة بعد تعيينها، وتبقى ظاهرة بعد إعادة التحميل)
  $('#temp-pass-box').innerHTML = lastTempPass
    ? `<div class="notice"><b>كلمة المرور المؤقتة (تظهر مرة واحدة — انسخها وأرسلها للمستخدم):</b><br><b dir="ltr" style="font-size:18px">${esc(lastTempPass)}</b></div>` : '';
  // وضع المراجعة
  const toggle = $('#review-toggle');
  if (toggle) toggle.checked = !!(HOME.settings && HOME.settings.reviewMode);
  // طلبات الأدمن
  const pending = HOME.pendingAdmins || [];
  const pl = $('#pending-list');
  pl.innerHTML = pending.length
    ? `<div class="notice"><b>طلبات أدمن معلّقة (${pending.length}):</b></div>` + pending.map(p => `
      <div class="card" style="margin-bottom:10px"><b>${esc(p.name)}</b> — ${esc(p.email)} — ${esc(p.subject || '')}
        <div class="meta">أُرسل في ${new Date(p.created_at + 'Z').toLocaleString('ar-EG')}</div>
        <div class="actions"><button class="btn small" onclick="approveAdmin(${p.id}, this)">موافقة ✅</button>
        <button class="btn danger" onclick="rejectAdmin(${p.id}, this)">رفض</button></div></div>`).join('')
    : '<div class="empty">لا توجد طلبات أدمن معلّقة.</div>';
  // مواد قيد المراجعة
  const pr = HOME.pendingReview || [];
  $('#pending-review-list').innerHTML = pr.length
    ? pr.map(m => `
      <div class="card" style="margin-bottom:8px"><b>${esc(m.title)}</b> — ${esc(m.subject)} — الفرقة ${esc(m.year)}
      <span class="meta">بواسطة ${esc(m.author_name)}</span>
      <div class="actions"><button class="btn small" onclick="approveMaterial(${m.id}, this)">اعتماد ✅</button>
      <button class="btn danger" onclick="delMaterial(${m.id}, this)">حذف</button></div></div>`).join('')
    : '<div class="empty">لا توجد مواد قيد المراجعة.</div>';
  // طلبات إعادة تعيين كلمة المرور
  const rr = HOME.resetRequests || [];
  $('#reset-requests-list').innerHTML = rr.length
    ? rr.map(r => `
      <div class="card" style="margin-bottom:8px"><b>${esc(r.name)}</b> — ${esc(r.email)}
      <div class="meta">أُرسل في ${new Date(r.created_at + 'Z').toLocaleString('ar-EG')}</div>
      <div class="actions"><button class="btn small" onclick="resetPasswordFor(${r.user_id}, this)">تعيين كلمة مرور مؤقتة</button></div></div>`).join('')
    : '<div class="empty">لا توجد طلبات معلّقة.</div>';
  // الأعضاء
  const members = HOME.members || [];
  $('#members-table').innerHTML = '<tr><th>الاسم</th><th>البريد</th><th>الدور</th><th>الحالة</th><th>الفرقة / المادة</th></tr>' +
    members.map(m => `<tr><td>${esc(m.name)}</td><td dir="ltr">${esc(m.email)}</td><td>${roleLabel(m)}</td>
      <td>${m.status === 'active' ? 'مفعّل' : m.status === 'pending' ? 'بانتظار الموافقة' : 'مرفوض'}</td>
      <td>${esc(m.year ? 'الفرقة ' + m.year : m.subject || '—')}</td></tr>`).join('');
  // كل المحتوى (الصفحة الأولى — كافٍ للوحة التحكم)
  const mats = HOME.materials || [];
  $('#dash-materials').innerHTML = mats.map(m => `
    <div class="card" style="margin-bottom:8px"><b>${esc(m.title)}</b> — ${esc(m.subject)} — الفرقة ${esc(m.year)}
    <span class="meta">بواسطة ${esc(m.author_name)}</span>
    ${m.canDelete ? ` <button class="btn danger" onclick="delMaterial(${m.id}, this)">حذف</button>` : ''}</div>`).join('') || '<div class="empty">لا يوجد محتوى بعد.</div>';
}

// وضع المراجعة: تبديل من لوحة التحكم
$('#review-toggle').onchange = async e => {
  const cb = e.currentTarget;
  const enabled = cb.checked;
  cb.disabled = true;
  try {
    const j = await api('/api/settings/review-mode', { method: 'POST', body: JSON.stringify({ enabled }) });
    if (HOME) HOME.settings = { ...(HOME.settings || {}), reviewMode: j.reviewMode ?? enabled };
  } catch (err) { cb.checked = !enabled; alert(err.message); }
  finally { cb.disabled = false; }
};

window.delAnnounce = async (id, btn) => {
  if (!confirm('حذف هذا الإعلان؟')) return;
  setBusy(btn, 'جارٍ الحذف...');
  try { await api(`/api/announcements/${id}`, { method: 'DELETE' }); await loadHome(true); }
  catch (err) { alert(err.message); }
  finally { restoreBusy(btn); }
};
window.delMaterial = async (id, btn) => {
  if (!confirm('حذف هذا المحتوى؟')) return;
  setBusy(btn, 'جارٍ الحذف...');
  try { await api(`/api/materials/${id}`, { method: 'DELETE' }); await loadHome(true); }
  catch (err) { alert(err.message); }
  finally { restoreBusy(btn); }
};
window.approveAdmin = async (id, btn) => {
  setBusy(btn, 'جارٍ...');
  try { const j = await api(`/api/admin/approve/${id}`, { method: 'POST' }); alert(j.message); await loadHome(true); }
  catch (err) { alert(err.message); }
  finally { restoreBusy(btn); }
};
window.rejectAdmin = async (id, btn) => {
  if (!confirm('رفض طلب هذا الأدمن؟')) return;
  setBusy(btn, 'جارٍ...');
  try { await api(`/api/admin/reject/${id}`, { method: 'POST' }); await loadHome(true); }
  catch (err) { alert(err.message); }
  finally { restoreBusy(btn); }
};
window.approveMaterial = async (id, btn) => {
  setBusy(btn, 'جارٍ...');
  try { await api(`/api/materials/${id}/approve`, { method: 'POST' }); await loadHome(true); }
  catch (err) { alert(err.message); }
  finally { restoreBusy(btn); }
};
window.resetPasswordFor = async (userId, btn) => {
  setBusy(btn, 'جارٍ...');
  try {
    const j = await api(`/api/admin/reset-password/${userId}`, { method: 'POST' });
    lastTempPass = j.tempPassword;
    await loadHome(true); // renderDashboard يعيد عرض صندوق كلمة المرور المؤقتة
  } catch (err) { alert(err.message); }
  finally { restoreBusy(btn); }
};

$('#announce-form').onsubmit = async e => {
  e.preventDefault();
  const btn = $('#announce-submit');
  setBusy(btn, 'جارٍ النشر...');
  try {
    await api('/api/announcements', { method: 'POST', body: JSON.stringify({ title: $('#a-title').value, body: $('#a-body').value }) });
    e.target.reset(); await loadHome(true);
  } catch (err) { alert(err.message); }
  finally { restoreBusy(btn); }
};

// ---- معلومات الملف قبل الرفع ----
$('#m-file').onchange = () => {
  const f = $('#m-file').files[0];
  const box = $('#file-info');
  if (!f) { box.innerHTML = ''; return; }
  const mb = (f.size / (1024 * 1024)).toFixed(1);
  let html = `المحدد: ${esc(f.name)} — ${mb} ميجا`;
  if (f.size > 25 * 1024 * 1024) html += `<br><span style="color:var(--red);font-weight:700">الملف أكبر من 25 ميجا — لن يُقبل</span>`;
  else if (f.size > 4 * 1024 * 1024) html += `<br>ملف كبير — سيُرفع مباشرة إلى التخزين.`;
  box.innerHTML = html;
};

$('#material-form').onsubmit = async e => {
  e.preventDefault();
  const btn = $('#material-submit');
  const title = $('#m-title').value, subject = $('#m-subject').value,
    year = $('#m-year').value, url = $('#m-url').value.trim(),
    bodyText = $('#m-text').value.trim();
  const f = $('#m-file').files[0];
  if (f && f.size > 25 * 1024 * 1024) { msg($('#publish-msg'), 'الملف أكبر من 25 ميجا — لن يُقبل', true); return; }
  if (!f && !url && !bodyText) { msg($('#publish-msg'), 'ارفع ملفًا أو ضع رابطًا أو اكتب نص المحاضرة', true); return; }
  setBusy(btn, 'جارٍ النشر...');
  try {
    if (f && f.size > 4 * 1024 * 1024) {
      // ملف كبير (فوق 4 ميجا): Vercel يحدّ جسم الطلب للدالة serverless بـ 4.5 ميجا،
      // لذلك يُرفع الملف مباشرة إلى Supabase Storage برابط موقّع،
      // ثم يُرسل مساره فقط إلى الخادم لحفظ السجل.
      msg($('#publish-msg'), 'جارٍ رفع الملف الكبير مباشرة إلى التخزين...');
      const u = await api('/api/materials/upload-url', { method: 'POST',
        body: JSON.stringify({ fileName: f.name, fileMime: f.type }) });
      const up = await fetch(u.uploadUrl, { method: 'PUT', body: f,
        headers: { 'Content-Type': f.type || 'application/octet-stream' } });
      if (!up.ok) throw new Error('فشل رفع الملف');
      await api('/api/materials', { method: 'POST', body: JSON.stringify({
        title, subject, year, url, body_text: bodyText, filePath: u.path, fileName: u.fileName, fileMime: u.fileMime || f.type }) });
    } else {
      const fd = new FormData();
      fd.append('title', title); fd.append('subject', subject);
      fd.append('year', year); fd.append('url', url); fd.append('body_text', bodyText);
      if (f) fd.append('file', f);
      const r = await fetch('/api/materials', { method: 'POST', body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'فشل النشر');
    }
    msg($('#publish-msg'), 'تم نشر المحتوى بنجاح ✅'); e.target.reset(); $('#file-info').innerHTML = ''; await loadHome(true);
  } catch (err) { msg($('#publish-msg'), err.message, true); }
  finally { restoreBusy(btn); }
};

// ---- حسابي ----
function fillAccount() {
  if (!ME) return;
  $('#acc-name-display').textContent = ME.name || '';
  $('#acc-email-display').textContent = ME.email || '';
  $('#acc-role-display').textContent = roleLabel(ME);
  if (document.activeElement !== $('#acc-new-name')) $('#acc-new-name').value = ME.name || '';
}
$('#account-name-form').onsubmit = async e => {
  e.preventDefault();
  const btn = $('#account-name-submit');
  setBusy(btn, 'جارٍ الحفظ...');
  try {
    const j = await api('/api/account', { method: 'POST', body: JSON.stringify({ name: $('#acc-new-name').value.trim() }) });
    ME = j.user; fillAccount();
    msg($('#account-name-msg'), 'تم حفظ الاسم بنجاح ✅');
    await loadHome(true);
  } catch (err) { msg($('#account-name-msg'), err.message, true); }
  finally { restoreBusy(btn); }
};
$('#account-pass-form').onsubmit = async e => {
  e.preventDefault();
  const btn = $('#account-pass-submit');
  const currentPassword = $('#acc-current-pass').value;
  const newPassword = $('#acc-new-pass').value;
  const confirm = $('#acc-confirm-pass').value;
  if (newPassword.length < 6) { msg($('#account-pass-msg'), 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل', true); return; }
  if (newPassword !== confirm) { msg($('#account-pass-msg'), 'كلمة المرور الجديدة وتأكيدها غير متطابقين', true); return; }
  setBusy(btn, 'جارٍ الحفظ...');
  try {
    await api('/api/account', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
    msg($('#account-pass-msg'), 'تم تغيير كلمة المرور بنجاح ✅');
    e.target.reset();
  } catch (err) { msg($('#account-pass-msg'), err.message, true); }
  finally { restoreBusy(btn); }
};

// دخول تلقائي إن كانت الجلسة محفوظة
syncDrawerAuth();

// تسخين خفيف لدالة Vercel قبل أول ضغطة دخول (fire-and-forget)
fetch('/health').catch(() => {});

// دخول تلقائي إن كانت الجلسة محفوظة
(async () => {
  try { const j = await api('/api/me'); ME = j.user; await enterApp(); } catch { /* يبقى على شاشة الدخول */ }
})();
