// db.js — قاعدة البيانات
// بنستخدم node:sqlite اللي جوه Node نفسه (من غير أي مكتبة خارجية ولا تركيب).

const path = require('node:path');
const fs = require('node:fs');

// لو نسخة Node قديمة، node:sqlite مش موجودة. رسالة واضحة بدل error غامض.
let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (err) {
  console.error('');
  console.error('  نسخة Node اللي عندك قديمة. قاعدة البيانات جوه Node محتاجة Node 22 أو أحدث.');
  console.error('  نزّل النسخة الجديدة من nodejs.org، وبعدين شغّل node server.js تاني.');
  console.error('');
  process.exit(1);
}

// ملف قاعدة البيانات بيتعمل أول مرة في فولدر data
const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'dynomath.db'));

// جدول الحسابات.
// access_until = لحد امتى الحساب مفتوح (نص ISO بالتاريخ والساعة)
// status: pending = مستني تأكيد الدفع، active = مفعّل
db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    student_name  TEXT NOT NULL,
    parent_name   TEXT NOT NULL,
    student_phone TEXT NOT NULL UNIQUE,
    parent_phone  TEXT NOT NULL,
    grade         INTEGER NOT NULL CHECK (grade IN (4, 5, 6)),
    password_hash TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active')),
    access_until  TEXT,
    created_at    TEXT NOT NULL
  );
`);

module.exports = { db };
