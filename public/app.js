// واجهة منصة المعهد الفني للتمريض بأسيوط
let ME = null, HOME = null, mode = 'login';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'حدث خطأ');
  return j;
}
function msg(el, text, red) {
  el.innerHTML = text ? `<div class="notice${red ? ' red' : ''}">${esc(text)}</div>` : '';
}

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

$('#auth-form').onsubmit = async e => {
  e.preventDefault();
  const email = $('#f-email').value.trim(), password = $('#f-password').value;
  try {
    if (mode === 'login') {
      const j = await api('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      ME = j.user; enterApp();
    } else {
      const body = { name: $('#f-name').value.trim(), email, password, role: $('#f-role').value,
        year: $('#f-year').value, seatNumber: $('#f-seat').value.trim(), subject: $('#f-subject').value.trim() };
      const j = await api('/api/register', { method: 'POST', body: JSON.stringify(body) });
      if (j.pendingApproval) { msg($('#auth-msg'), 'تم إرسال طلبك بنجاح — انتظر موافقة المالك، وستستطيع تسجيل الدخول بعد الموافقة.'); return; }
      ME = j.user; enterApp();
    }
  } catch (err) { msg($('#auth-msg'), err.message, true); }
};

// ---- التطبيق ----
function roleLabel(u) {
  return u.role === 'owner' ? 'مالك المنصة 👑' : u.role === 'admin' ? 'أدمن' : 'طالب';
}
async function enterApp() {
  $('#auth-screen').classList.add('hidden');
  $('#main-screen').classList.remove('hidden');
  const chip = $('#userchip');
  chip.classList.remove('hidden');
  chip.innerHTML = `<div class="name">${esc(ME.name)} ${ME.role === 'owner' ? '<span class="crown">👑</span>' : ''}</div>
    <div><span class="badge">${roleLabel(ME)}</span> ${esc(ME.year ? 'الفرقة ' + ME.year : ME.subject || '')}</div>
    <div><button class="btn ghost small" id="logout-btn" style="margin-top:6px">تسجيل الخروج</button></div>`;
  $('#logout-btn').onclick = async () => { await api('/api/logout', { method: 'POST' }); location.reload(); };
  $('#tab-dashboard').classList.toggle('hidden', ME.role !== 'owner');
  $('#announce-form-wrap').classList.toggle('hidden', ME.role !== 'owner');
  $('#tab-publish').classList.toggle('hidden', !(ME.role === 'owner' || ME.role === 'admin'));
  await loadHome();
}
async function loadHome() {
  HOME = await api('/api/home');
  ME = HOME.user;
  const c = HOME.counts;
  $('#stats').innerHTML = `
    <div class="stat"><b>${c.students}</b><span>طالب</span></div>
    <div class="stat"><b>${c.admins}</b><span>أدمن ومالك</span></div>
    <div class="stat"><b>${c.announcements}</b><span>إعلان</span></div>
    <div class="stat"><b>${c.materials}</b><span>محاضرة / ملف</span></div>
    <div class="stat${c.pendingAdmins ? ' alert' : ''}"><b>${c.pendingAdmins}</b><span>طلب أدمن معلّق</span></div>`;
  $('#pending-banner').innerHTML = (ME.role === 'owner' && c.pendingAdmins)
    ? `<div class="notice"><b>لديك ${c.pendingAdmins} طلب أدمن معلّق.</b> راجع لوحة التحكم للموافقة أو الرفض.</div>` : '';
  renderAnnouncements(); renderMaterials(); renderDashboard();
}
function dateBlock(d) {
  const dt = new Date(d + 'Z');
  return `<div class="dateblock"><b>${dt.getDate()}</b><span>${dt.toLocaleDateString('ar-EG', { month: 'short' })} ${dt.getFullYear()}</span></div>`;
}
function renderAnnouncements() {
  const box = $('#announcements');
  if (!HOME.announcements.length) { box.innerHTML = '<div class="empty">لا توجد إعلانات بعد.</div>'; return; }
  box.innerHTML = HOME.announcements.map(a => `
    <article class="announce">${dateBlock(a.created_at)}
      <div><h3>${esc(a.title)}</h3><p>${esc(a.body)}</p>
      <div class="meta">بواسطة ${esc(a.author_name)} — ${new Date(a.created_at + 'Z').toLocaleString('ar-EG')}</div>
      ${a.canDelete ? `<div class="actions"><button class="btn danger" onclick="delAnnounce(${a.id})">حذف</button></div>` : ''}
      </div></article>`).join('');
}
const KIND = { lecture: 'محاضرة', pdf: 'PDF', word: 'Word', video: 'فيديو', link: 'رابط' };
function renderMaterials() {
  const fy = $('#filter-year').value, fk = $('#filter-kind').value;
  const list = HOME.materials.filter(m => (!fy || m.year === fy) && (!fk || m.kind === fk));
  const box = $('#materials');
  if (!list.length) { box.innerHTML = '<div class="empty">لا يوجد محتوى مطابق بعد.</div>'; return; }
  box.innerHTML = list.map(m => `
    <article class="card">
      <h3>${esc(m.title)}</h3>
      <div><span class="tag">${KIND[m.kind] || m.kind}</span><span class="tag">${esc(m.subject)}</span><span class="tag">الفرقة ${esc(m.year)}</span></div>
      <div class="meta">بواسطة ${esc(m.author_name)} — ${new Date(m.created_at + 'Z').toLocaleDateString('ar-EG')}</div>
      <div class="actions">
        ${m.kind === 'link' ? `<a class="btn small" href="${esc(m.url)}" target="_blank" rel="noopener">فتح الرابط</a>` : ''}
        ${m.file_name ? `<a class="btn small" href="/api/materials/${m.id}/file" target="_blank">${m.kind === 'video' ? 'تشغيل الفيديو' : 'فتح / تنزيل ' + esc(m.file_name)}</a>` : ''}
        ${m.kind === 'lecture' ? '<span class="meta">محاضرة نصية</span>' : ''}
        ${m.canDelete ? `<button class="btn danger" onclick="delMaterial(${m.id})">حذف</button>` : ''}
      </div>
    </article>`).join('');
}
$('#filter-year').onchange = renderMaterials;
$('#filter-kind').onchange = renderMaterials;

function renderDashboard() {
  if (ME.role !== 'owner' || !HOME.pendingAdmins) return;
  const pl = $('#pending-list');
  pl.innerHTML = HOME.pendingAdmins.length
    ? `<div class="notice"><b>طلبات أدمن معلّقة (${HOME.pendingAdmins.length}):</b></div>` + HOME.pendingAdmins.map(p => `
      <div class="card" style="margin-bottom:10px"><b>${esc(p.name)}</b> — ${esc(p.email)} — ${esc(p.subject || '')}
        <div class="meta">أُرسل في ${new Date(p.created_at + 'Z').toLocaleString('ar-EG')}</div>
        <div class="actions"><button class="btn small" onclick="approveAdmin(${p.id})">موافقة ✅</button>
        <button class="btn danger" onclick="rejectAdmin(${p.id})">رفض</button></div></div>`).join('')
    : '<div class="empty">لا توجد طلبات أدمن معلّقة.</div>';
  $('#members-table').innerHTML = '<tr><th>الاسم</th><th>البريد</th><th>الدور</th><th>الحالة</th><th>الفرقة / المادة</th></tr>' +
    HOME.members.map(m => `<tr><td>${esc(m.name)}</td><td dir="ltr">${esc(m.email)}</td><td>${roleLabel(m)}</td>
      <td>${m.status === 'active' ? 'مفعّل' : m.status === 'pending' ? 'بانتظار الموافقة' : 'مرفوض'}</td>
      <td>${esc(m.year ? 'الفرقة ' + m.year : m.subject || '—')}</td></tr>`).join('');
  $('#dash-materials').innerHTML = HOME.materials.map(m => `
    <div class="card" style="margin-bottom:8px"><b>${esc(m.title)}</b> — ${esc(m.subject)} — الفرقة ${esc(m.year)}
    <span class="meta">بواسطة ${esc(m.author_name)}</span>
    ${m.canDelete ? ` <button class="btn danger" onclick="delMaterial(${m.id})">حذف</button>` : ''}</div>`).join('') || '<div class="empty">لا يوجد محتوى بعد.</div>';
}

window.delAnnounce = async id => { if (!confirm('حذف هذا الإعلان؟')) return; await api(`/api/announcements/${id}`, { method: 'DELETE' }); loadHome(); };
window.delMaterial = async id => { if (!confirm('حذف هذا المحتوى؟')) return; await api(`/api/materials/${id}`, { method: 'DELETE' }); loadHome(); };
window.approveAdmin = async id => { const j = await api(`/api/admin/approve/${id}`, { method: 'POST' }); alert(j.message); loadHome(); };
window.rejectAdmin = async id => { if (!confirm('رفض طلب هذا الأدمن؟')) return; await api(`/api/admin/reject/${id}`, { method: 'POST' }); loadHome(); };

$('#announce-form').onsubmit = async e => {
  e.preventDefault();
  await api('/api/announcements', { method: 'POST', body: JSON.stringify({ title: $('#a-title').value, body: $('#a-body').value }) });
  e.target.reset(); loadHome();
};
$('#material-form').onsubmit = async e => {
  e.preventDefault();
  const title = $('#m-title').value, subject = $('#m-subject').value,
    year = $('#m-year').value, url = $('#m-url').value;
  const f = $('#m-file').files[0];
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
        title, subject, year, url, filePath: u.path, fileName: u.fileName, fileMime: u.fileMime || f.type }) });
    } else {
      const fd = new FormData();
      fd.append('title', title); fd.append('subject', subject);
      fd.append('year', year); fd.append('url', url);
      if (f) fd.append('file', f);
      const r = await fetch('/api/materials', { method: 'POST', body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'فشل النشر');
    }
    msg($('#publish-msg'), 'تم نشر المحتوى بنجاح ✅'); e.target.reset(); loadHome();
  } catch (err) { msg($('#publish-msg'), err.message, true); }
};

// التبويبات
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
  t.classList.add('active');
  ['home', 'publish', 'dashboard'].forEach(k => $(`#tab-${k}`).classList.toggle('hidden', t.dataset.tab !== k));
});

// دخول تلقائي إن كانت الجلسة محفوظة
(async () => {
  try { const j = await api('/api/me'); ME = j.user; enterApp(); } catch { /* يبقى على شاشة الدخول */ }
})();
