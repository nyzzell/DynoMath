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

// ==========================================================
//  جدول الحسابات
//  الحساب بيفتح أول ما يتسجل. مفيش حالة "مستني تأكيد الدفع".
//  اللي بيتقفل ويفتح هو الباقة، مش الحساب.
// ==========================================================
const ACCOUNTS_DDL = `
  CREATE TABLE IF NOT EXISTS accounts (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    student_name  TEXT NOT NULL,
    parent_name   TEXT NOT NULL,
    student_phone TEXT NOT NULL UNIQUE,
    parent_phone  TEXT NOT NULL,
    grade         INTEGER NOT NULL CHECK (grade IN (4, 5, 6)),
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL
  );
`;

db.exec(ACCOUNTS_DDL);

// ترحيل من النسخة القديمة: كان فيها status (pending/active) و access_until.
// بنعيد بناء الجدول من غيرهم، وبنحافظ على كل الحسابات اللي فيه.
function accountColumns() {
  return db.prepare('PRAGMA table_info(accounts)').all().map((c) => c.name);
}

if (accountColumns().some((name) => name === 'status' || name === 'access_until')) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec('DROP TABLE IF EXISTS accounts_new');
    db.exec(ACCOUNTS_DDL.replace('CREATE TABLE IF NOT EXISTS accounts', 'CREATE TABLE accounts_new'));
    db.exec(`
      INSERT INTO accounts_new (id, student_name, parent_name, student_phone, parent_phone, grade, password_hash, created_at)
      SELECT id, student_name, parent_name, student_phone, parent_phone, grade, password_hash, created_at FROM accounts
    `);
    db.exec('DROP TABLE accounts');
    db.exec('ALTER TABLE accounts_new RENAME TO accounts');
    db.exec('COMMIT');
    console.log('  الحسابات القديمة اتحولت للشكل الجديد (اتشالت حالة الانتظار).');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

// ==========================================================
//  الباقات والدروس والمشتريات
//  الباقة = منهج شهر لصف واحد. جواها دروسها بترتيبها.
//  الشراء مربوط بحساب وباقة، وبيعمل مرة واحدة، وبيقعد لحد آخر الترم.
// ==========================================================
db.exec(`
  CREATE TABLE IF NOT EXISTS packages (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    grade    INTEGER NOT NULL CHECK (grade IN (4, 5, 6)),
    term     INTEGER NOT NULL,
    label    TEXT NOT NULL,
    position INTEGER NOT NULL,
    UNIQUE (grade, term, position)
  );

  CREATE TABLE IF NOT EXISTS lessons (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
    position   INTEGER NOT NULL,
    title      TEXT NOT NULL,
    UNIQUE (package_id, position)
  );

  CREATE TABLE IF NOT EXISTS purchases (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id  INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    package_id  INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
    unlocked_at TEXT NOT NULL,
    active      INTEGER NOT NULL DEFAULT 1,
    UNIQUE (account_id, package_id)
  );

  CREATE INDEX IF NOT EXISTS idx_lessons_package ON lessons (package_id);
  CREATE INDEX IF NOT EXISTS idx_purchases_account ON purchases (account_id);
`);

db.exec('PRAGMA foreign_keys = ON');

// ==========================================================
//  بيانات البداية: باقات شهر ٨ وشهر ٩ لكل صف.
//  العنوان الحقيقي الوحيد اللي في الريبو هو درس الصف الخامس الأول.
//  أي عنوان مكتوب عليه "(عنوان مؤقت)" بيتغيّر بعنوان المنهج الحقيقي.
// ==========================================================
const PLACEHOLDER = (n) => `درس ${n} — عنوان مؤقت`;

const SEED = [
  {
    grade: 5,
    term: 1,
    label: 'منهج شهر ٨',
    lessons: [
      'الدرس الأول: الكسور العشرية حتى جزء من الألف',
      PLACEHOLDER(2),
      PLACEHOLDER(3),
      PLACEHOLDER(4)
    ]
  },
  { grade: 5, term: 1, label: 'منهج شهر ٩', lessons: [PLACEHOLDER(5), PLACEHOLDER(6), PLACEHOLDER(7), PLACEHOLDER(8)] },
  { grade: 4, term: 1, label: 'منهج شهر ٨', lessons: [PLACEHOLDER(1), PLACEHOLDER(2), PLACEHOLDER(3), PLACEHOLDER(4)] },
  { grade: 4, term: 1, label: 'منهج شهر ٩', lessons: [PLACEHOLDER(5), PLACEHOLDER(6), PLACEHOLDER(7), PLACEHOLDER(8)] },
  { grade: 6, term: 1, label: 'منهج شهر ٨', lessons: [PLACEHOLDER(1), PLACEHOLDER(2), PLACEHOLDER(3), PLACEHOLDER(4)] },
  { grade: 6, term: 1, label: 'منهج شهر ٩', lessons: [PLACEHOLDER(5), PLACEHOLDER(6), PLACEHOLDER(7), PLACEHOLDER(8)] }
];

const packagesCount = db.prepare('SELECT COUNT(*) AS c FROM packages').get().c;
if (packagesCount === 0) {
  const insertPackage = db.prepare('INSERT INTO packages (grade, term, label, position) VALUES (?, ?, ?, ?)');
  const insertLesson = db.prepare('INSERT INTO lessons (package_id, position, title) VALUES (?, ?, ?)');

  db.exec('BEGIN');
  try {
    for (const pkg of SEED) {
      const sameGrade = SEED.filter((p) => p.grade === pkg.grade && p.term === pkg.term);
      const position = sameGrade.indexOf(pkg) + 1;
      const info = insertPackage.run(pkg.grade, pkg.term, pkg.label, position);
      const packageId = Number(info.lastInsertRowid);
      pkg.lessons.forEach((title, index) => insertLesson.run(packageId, index + 1, title));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { db };
