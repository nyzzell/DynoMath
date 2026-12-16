// server.js — سيرفر دينو ماث
// بيشتغل بأمر واحد: node server.js
//
// الشكل: الطالب بيسجل حساب ويفتح على طول، والمنهج بيت باع في باقات.
// الباقة = منهج شهر لصف واحد، وبتفتح درساها بس، وبتقعد لحد آخر الترم.

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('./db');

// ==========================================================
//  1) قراءة ملف .env  (من غير أي مكتبة خارجية)
// ==========================================================
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

const PORT = Number(process.env.PORT || 3000);
const ADMIN_KEY = process.env.ADMIN_KEY || '';

// ==========================================================
//  2) آخر يوم في الترم  <<< الباقة بتفتح لحد اليوم ده
//  خريطة وزارة التربية والتعليم 2026/2027: الترم التاني من 6 فبراير
//  لـ 24 يونيو 2027. لو الوزارة حددت آخر يوم مختلف، غيّر التاريخ ده بس.
// ==========================================================
const TERM_END = '2027-06-24T23:59:59+02:00';
const TERM = 1; // الترم اللي بنبيع منه دلوقتي

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

function termEndLabel() {
  const [year, month, day] = TERM_END.slice(0, 10).split('-').map(Number);
  return `${day} ${AR_MONTHS[month - 1]} ${year}`;
}

function termIsOpen() {
  return Date.now() <= new Date(TERM_END).getTime();
}

// ==========================================================
//  3) جلسات الدخول (في الذاكرة — بتتصفّر لما السيرفر يقف)
// ==========================================================
const studentSessions = new Map(); // token -> account id
const adminSessions = new Map();   // token -> true

function newToken() {
  return crypto.randomBytes(24).toString('hex');
}

function readCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(res, name, value, maxAgeSeconds) {
  const bits = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (maxAgeSeconds) bits.push(`Max-Age=${maxAgeSeconds}`);
  res.append('Set-Cookie', bits.join('; '));
}

function clearCookie(res, name) {
  res.append('Set-Cookie', `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

// ==========================================================
//  4) مساعدات التحقق
// ==========================================================
// بنحوّل الأرقام العربي لإنجليزي ونشيل المسافات والشرطات
function normalizePhone(raw) {
  if (typeof raw !== 'string') return '';
  const latin = raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  let digits = latin.replace(/[^\d+]/g, '');
  if (digits.startsWith('+20')) digits = '0' + digits.slice(3);
  else if (digits.startsWith('0020')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('20') && digits.length === 12) digits = '0' + digits.slice(2);
  return digits;
}

const EG_MOBILE = /^01[0125]\d{8}$/;

// الباسورد: حروف إنجليزي وأرقام بس. العربي والرموز والمسافات مرفوضة،
// عشان الطالب اللي بيكتب بالعربي بالغلط ما يقعدش مش عارف يدخل.
const PASSWORD_RE = /^[A-Za-z0-9]{6,64}$/;

function cleanText(raw, max) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, max);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const GRADE_NAMES = { 4: 'الرابع الابتدائي', 5: 'الخامس الابتدائي', 6: 'السادس الابتدائي' };

function publicAccount(row) {
  return {
    id: row.id,
    student_name: row.student_name,
    grade: row.grade,
    created_at: row.created_at
  };
}

const findById = db.prepare('SELECT * FROM accounts WHERE id = ?');
const findByPhone = db.prepare('SELECT * FROM accounts WHERE student_phone = ?');

// ==========================================================
//  5) الباقات: مين فتح إيه
// ==========================================================
const packagesForGrade = db.prepare('SELECT * FROM packages WHERE grade = ? AND term = ? ORDER BY position ASC');
const lessonsForPackage = db.prepare('SELECT * FROM lessons WHERE package_id = ? ORDER BY position ASC');
const purchaseFor = db.prepare('SELECT * FROM purchases WHERE account_id = ? AND package_id = ?');

// بترجّع باقات الصف بترتيبها، وكل درس جواها معاه locked أو لأ.
function curriculumFor(account) {
  const open = termIsOpen();
  let order = 0; // ترقيم الدروس على مستوى الصف كله، مش جوه الباقة

  return packagesForGrade.all(account.grade, TERM).map((pkg) => {
    const purchase = purchaseFor.get(account.id, pkg.id);
    const purchased = Boolean(purchase && purchase.active);
    const unlocked = purchased && open;

    return {
      id: pkg.id,
      grade: pkg.grade,
      term: pkg.term,
      label: pkg.label,
      position: pkg.position,
      purchased,
      unlocked_at: purchase ? purchase.unlocked_at : null,
      unlocked,
      lessons: lessonsForPackage.all(pkg.id).map((lesson) => ({
        id: lesson.id,
        position: lesson.position,
        order: ++order,
        title: lesson.title,
        locked: !unlocked
      }))
    };
  });
}

// ==========================================================
//  6) السيرفر
// ==========================================================
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function currentStudent(req) {
  const token = readCookies(req).sid;
  if (!token) return null;
  const id = studentSessions.get(token);
  if (!id) return null;
  const row = findById.get(id);
  if (!row) {
    studentSessions.delete(token);
    return null;
  }
  return row;
}

function startStudentSession(res, accountId) {
  const token = newToken();
  studentSessions.set(token, accountId);
  setCookie(res, 'sid', token, 60 * 60 * 24 * 30);
}

// ---------- تسجيل حساب جديد ----------
// الحساب بيفتح على طول. مفيش انتظار دفع على مستوى الحساب.
app.post('/api/signup', async (req, res) => {
  const body = req.body || {};
  const studentName = cleanText(body.student_name, 60);
  const parentName = cleanText(body.parent_name, 60);
  const studentPhone = normalizePhone(body.student_phone);
  const parentPhone = normalizePhone(body.parent_phone);
  const grade = Number(body.grade);
  const password = typeof body.password === 'string' ? body.password : '';

  if (studentName.length < 2) {
    return res.status(400).json({ ok: false, error: 'اكتب اسم الطالب.' });
  }
  if (parentName.length < 2) {
    return res.status(400).json({ ok: false, error: 'اكتب اسم ولي الأمر.' });
  }
  if (!EG_MOBILE.test(studentPhone)) {
    return res.status(400).json({ ok: false, error: 'رقم موبايل الطالب لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.' });
  }
  if (!EG_MOBILE.test(parentPhone)) {
    return res.status(400).json({ ok: false, error: 'رقم موبايل ولي الأمر لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.' });
  }
  if (![4, 5, 6].includes(grade)) {
    return res.status(400).json({ ok: false, error: 'اختار الصف: الرابع أو الخامس أو السادس الابتدائي.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ ok: false, error: 'الباسورد لازم 6 حروف أو أرقام على الأقل.' });
  }
  if (!PASSWORD_RE.test(password)) {
    return res.status(400).json({ ok: false, error: 'الباسورد بحروف إنجليزي وأرقام بس، من غير مسافات ولا رموز.' });
  }
  if (findByPhone.get(studentPhone)) {
    return res.status(409).json({ ok: false, error: 'الرقم ده متسجل قبل كده. ادخل بحسابك من صفحة الدخول، أو كلّمنا لو مش انت.' });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  let id;
  try {
    const info = db
      .prepare(`INSERT INTO accounts
        (student_name, parent_name, student_phone, parent_phone, grade, password_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(studentName, parentName, studentPhone, parentPhone, grade, passwordHash, new Date().toISOString());
    id = Number(info.lastInsertRowid);
  } catch (err) {
    // لو الرقم اتسجل في نفس اللحظة من طلب تاني
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ ok: false, error: 'الرقم ده متسجل قبل كده. ادخل بحسابك من صفحة الدخول، أو كلّمنا لو مش انت.' });
    }
    throw err;
  }

  startStudentSession(res, id);
  const row = findById.get(id);
  res.status(201).json({ ok: true, account: publicAccount(row), next: '/curriculum' });
});

// ---------- تسجيل الدخول ----------
app.post('/api/login', async (req, res) => {
  const body = req.body || {};
  const phone = normalizePhone(body.student_phone);
  const password = typeof body.password === 'string' ? body.password : '';

  const row = findByPhone.get(phone);
  const okPassword = row ? await bcrypt.compare(password, row.password_hash) : false;
  if (!row || !okPassword) {
    return res.status(401).json({ ok: false, error: 'الرقم أو الباسورد غلط.' });
  }

  startStudentSession(res, row.id);
  res.json({ ok: true, account: publicAccount(row), next: '/curriculum' });
});

// ---------- مين انا ----------
app.get('/api/me', (req, res) => {
  const row = currentStudent(req);
  if (!row) return res.status(401).json({ ok: false, error: 'لازم تدخل الأول.' });
  res.json({ ok: true, account: publicAccount(row) });
});

// ---------- المنهج: الباقات والدروس ----------
app.get('/api/curriculum', (req, res) => {
  const row = currentStudent(req);
  if (!row) return res.status(401).json({ ok: false, error: 'لازم تدخل الأول.' });
  res.json({
    ok: true,
    account: publicAccount(row),
    term: TERM,
    term_end: TERM_END,
    term_end_label: termEndLabel(),
    term_open: termIsOpen(),
    packages: curriculumFor(row)
  });
});

// ---------- خروج ----------
app.post('/api/logout', (req, res) => {
  const token = readCookies(req).sid;
  if (token) studentSessions.delete(token);
  clearCookie(res, 'sid');
  res.json({ ok: true });
});

// ---------- صفحة المنهج ----------
function curriculumPage(account) {
  const packages = curriculumFor(account);
  const open = termIsOpen();

  const lessonRow = (lesson) => `
        <li class="${lesson.locked ? 'is-locked' : ''}">
          <span class="n">${lesson.order}</span>
          <span class="lesson-name">${escapeHtml(lesson.title)}</span>
          ${lesson.locked
            ? '<span class="lock-note">مقفولة - محتاجة شراء الباقة</span>'
            : '<span class="open-note">مفتوحة</span>'}
        </li>`;

  const packageCard = (pkg) => `
    <div class="card pkg">
      <div class="pkg-head">
        <h2 class="pkg-title">${escapeHtml(pkg.label)}</h2>
        ${pkg.unlocked
          ? '<span class="pill pill-open">مفتوحة</span>'
          : '<span class="pill pill-locked">مقفولة</span>'}
      </div>
      <p class="muted">${pkg.lessons.length} دروس</p>
      <ul class="lesson-list">
${pkg.lessons.map(lessonRow).join('\n')}
      </ul>
    </div>`;

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>المنهج — دينو ماث</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="site-head"><div class="wrap head-inner">
  <span class="brand"><span class="brand-mark" aria-hidden="true">◈</span> دينو ماث</span>
  <form method="post" action="/logout" class="inline"><button class="btn btn-ghost btn-sm" type="submit">خروج</button></form>
</div></header>
<main class="wrap narrow">
  <div class="card">
    <h1 class="card-title">أهلاً ${escapeHtml(account.student_name)}</h1>
    <p class="muted">الصف ${escapeHtml(GRADE_NAMES[account.grade] || account.grade)} · الترم ${TERM}</p>
    <p class="term-line">الباقة بتفتح لحد آخر الترم — ${escapeHtml(termEndLabel())}.</p>
    ${open ? '' : '<p class="alert alert-bad">الترم خلص، الباقات مش بتفتح دلوقتي.</p>'}
  </div>

${packages.length === 0
  ? '  <div class="card"><p class="empty">لسه مفيش باقات متسجلة للصف ده.</p></div>'
  : packages.map(packageCard).join('\n')}

  <p class="muted">العناوين اللي مكتوب عليها «عنوان مؤقت» بتتبدّل بعناوين المنهج الحقيقية.</p>
</main>
<footer class="site-foot"><div class="wrap foot-inner">
  <span class="brand">دينو ماث</span>
  <p>نسخة محلية · ديسمبر ٢٠٢٦</p>
</div></footer>
</body>
</html>`;
}

app.get('/curriculum', (req, res) => {
  const row = currentStudent(req);
  if (!row) return res.redirect(303, '/login.html');
  res.type('html').send(curriculumPage(row));
});

// خروج من الفورم
app.post('/logout', (req, res) => {
  const token = readCookies(req).sid;
  if (token) studentSessions.delete(token);
  clearCookie(res, 'sid');
  res.redirect(303, '/login.html');
});

// ==========================================================
//  7) صفحة الأدمن
// ==========================================================
function isAdmin(req) {
  const token = readCookies(req).admin;
  return Boolean(token && adminSessions.has(token));
}

function adminLoginPage(message) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>دخول الأدمن — دينو ماث</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="site-head"><div class="wrap head-inner">
  <span class="brand"><span class="brand-mark" aria-hidden="true">◈</span> دينو ماث</span>
  <span class="head-tag">صفحة الأدمن</span>
</div></header>
<main class="wrap narrow">
  <div class="card">
    <h1 class="card-title">دخول الأدمن</h1>
    <p class="muted">اكتب المفتاح اللي في ملف <code>.env</code>، اسمه <code>ADMIN_KEY</code></p>
    ${message ? `<p class="alert alert-bad">${escapeHtml(message)}</p>` : ''}
    <form method="post" action="/admin/login">
      <label class="field">
        <span class="label">المفتاح</span>
        <input class="input" type="password" name="key" autocomplete="current-password" required>
      </label>
      <button class="btn" type="submit">دخول</button>
    </form>
  </div>
</main>
</body>
</html>`;
}

const allAccounts = db.prepare('SELECT * FROM accounts ORDER BY created_at DESC');

app.get('/admin', (req, res) => {
  if (!ADMIN_KEY) {
    return res
      .status(500)
      .type('html')
      .send(adminLoginPage('مفيش مفتاح أدمن. افتح ملف .env وحط ADMIN_KEY واعمل إعادة تشغيل للسيرفر.'));
  }
  if (!isAdmin(req)) {
    const message = req.query.bad ? 'المفتاح غلط.' : '';
    return res.status(401).type('html').send(adminLoginPage(message));
  }

  const accounts = allAccounts.all();

  const packageRow = (account, pkg) => {
    const purchase = purchaseFor.get(account.id, pkg.id);
    const lessonsCount = lessonsForPackage.all(pkg.id).length;
    const on = Boolean(purchase && purchase.active);

    return `
        <li>
          <span class="pkg-name">${escapeHtml(pkg.label)} <span class="pkg-lessons">${lessonsCount} دروس</span></span>
          ${on
            ? `<span class="state-on">مفعّلة · ${escapeHtml(String(purchase.unlocked_at).slice(0, 10))}</span>`
            : `<form method="post" action="/admin/purchase" class="inline">
                 <input type="hidden" name="account_id" value="${account.id}">
                 <input type="hidden" name="package_id" value="${pkg.id}">
                 <button class="btn btn-sm" type="submit">تفعيل</button>
               </form>`}
        </li>`;
  };

  const accountCard = (account) => {
    const packages = packagesForGrade.all(account.grade, TERM);

    return `
    <div class="acct">
      <div class="acct-head">
        <span class="acct-name">${escapeHtml(account.student_name)}</span>
        <span class="status-pill">${escapeHtml(GRADE_NAMES[account.grade] || account.grade)}</span>
      </div>
      <p class="acct-meta">موبايل الطالب ${escapeHtml(account.student_phone)} · موبايل ولي الأمر ${escapeHtml(account.parent_phone)}<br>ولي الأمر: ${escapeHtml(account.parent_name)} · اتسجل ${escapeHtml(String(account.created_at).slice(0, 10))}</p>
      ${packages.length === 0
        ? '<p class="empty">مفيش باقات للصف ده.</p>'
        : `<ul class="pkg-rows">${packages.map((pkg) => packageRow(account, pkg)).join('')}</ul>`}
    </div>`;
  };

  res.type('html').send(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>الحسابات والباقات — دينو ماث</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="site-head"><div class="wrap head-inner">
  <span class="brand"><span class="brand-mark" aria-hidden="true">◈</span> دينو ماث</span>
  <span class="head-tag">صفحة الأدمن</span>
</div></header>
<main class="wrap narrow">
  ${req.query.done ? '<p class="alert alert-ok">الباقة اتفعّلت للحساب.</p>' : ''}

  <div class="card">
    <h1 class="card-title">الحسابات (${accounts.length})</h1>
    <p class="muted">كل حساب بيفتح أول ما يتسجل. اللي بتفعّله هو الباقة: دوس <b>تفعيل</b> جنب الباقة، ودروسها بتفتح للحساب ده بس، وتقعد لحد آخر الترم (${escapeHtml(termEndLabel())}).</p>
  </div>

  ${accounts.length === 0
    ? '<div class="card"><p class="empty">لسه مفيش حسابات. سجّل حساب من صفحة التسجيل.</p></div>'
    : accounts.map(accountCard).join('\n')}

  <form method="post" action="/admin/logout" class="inline"><button class="btn btn-ghost" type="submit">خروج من الأدمن</button></form>
</main>
</body>
</html>`);
});

app.post('/admin/login', (req, res) => {
  const key = typeof (req.body || {}).key === 'string' ? req.body.key : '';
  if (!ADMIN_KEY || key !== ADMIN_KEY) {
    return res.redirect(303, '/admin?bad=1');
  }
  const token = newToken();
  adminSessions.set(token, true);
  setCookie(res, 'admin', token, 60 * 60 * 8);
  res.redirect(303, '/admin');
});

// تفعيل باقة لحساب: بيعمل صف الشراء لو مش موجود
app.post('/admin/purchase', (req, res) => {
  if (!isAdmin(req)) return res.redirect(303, '/admin');

  const accountId = Number((req.body || {}).account_id);
  const packageId = Number((req.body || {}).package_id);

  const account = Number.isInteger(accountId) ? findById.get(accountId) : null;
  const pkg = Number.isInteger(packageId) ? db.prepare('SELECT * FROM packages WHERE id = ?').get(packageId) : null;

  // الباقة لازم تكون من صف الطالب نفسه
  if (account && pkg && pkg.grade === account.grade) {
    db.prepare(`INSERT INTO purchases (account_id, package_id, unlocked_at, active)
                VALUES (?, ?, ?, 1)
                ON CONFLICT (account_id, package_id) DO UPDATE SET active = 1`)
      .run(account.id, pkg.id, new Date().toISOString());
  }

  res.redirect(303, '/admin?done=1');
});

app.post('/admin/logout', (req, res) => {
  const token = readCookies(req).admin;
  if (token) adminSessions.delete(token);
  clearCookie(res, 'admin');
  res.redirect(303, '/admin');
});

// ==========================================================
//  8) تشغيل السيرفر
// ==========================================================
app.listen(PORT, () => {
  console.log('');
  console.log('  دينو ماث شغال على:  http://localhost:' + PORT);
  console.log('  صفحة التسجيل:       http://localhost:' + PORT + '/signup.html');
  console.log('  صفحة الأدمن:        http://localhost:' + PORT + '/admin');
  if (!ADMIN_KEY) {
    console.log('');
    console.log('  تنبيه: مفيش ADMIN_KEY في ملف .env، صفحة الأدمن مش هتفتح.');
  }
  console.log('  عشان توقف السيرفر: Ctrl + C');
  console.log('');
});
