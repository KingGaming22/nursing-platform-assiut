// منصة المعهد الفني للتمريض بأسيوط — تشغيل محلي
// التطبيق نفسه معرّف في app.js (يُعاد استخدامه كما هو في api/index.js على Vercel).
// تشغيل: npm install && npm start — ثم افتح http://localhost:3000
const { app } = require('./app');

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`منصة المعهد شغالة على المنفذ ${PORT} — افتح http://localhost:${PORT}`));
