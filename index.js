// مدخل Vercel serverless — يصدّر تطبيق Express نفسه كدالة.
// كل الطلبات /api/* و/health تُوجَّه هنا عبر vercel.json،
// والملفات الثابتة (public/) يخدمها Vercel مباشرة دون المرور بالدالة.
const { app } = require('../app');

module.exports = app;
