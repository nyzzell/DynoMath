// server.js — سيرفر دينو ماث (النسخة الأولى)
// بيشتغل بأمر واحد: node server.js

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
//  2) آخر يوم في الترم  <<< التاريخ اللي بيتحط للحساب لما يتفعّل
//  خريطة وزارة التربية والتعليم 2026/2027: الترم التاني من 6 فبراير
//  لـ 24 يونيو 2027. لو الوزارة حددت آخر يوم مختلف، غيّر التاريخ ده بس.
// ==========================================================
const TERM_END = '2027-06-24T23:59:59+02:00';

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

function cleanText(raw, max) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, max);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function publicAccount(row) {
  return {
    id: row.id,
    student_name: row.student_name,
    grade: row.grade,
    status: row.status,
    access_until: row.access_until,
    created_at: row.created_at
  };
}

function accessState(row) {
  if (!row) return 'guest';
  if (row.status !== 'active') return 'pending';
  if (row.access_until && new Date(row.access_until).getTime() < Date.now()) return 'expired';
  return 'active';
}

const findById = db.prepare('SELECT * FROM accounts WHERE id = ?');
const findByPhone = db.prepare('SELECT * FROM accounts WHERE student_phone = ?');

// ==========================================================
//  5) السيرفر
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

// ---------- تسجيل حساب جديد ----------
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
  if (findByPhone.get(studentPhone)) {
    return res.status(409).json({ ok: false, error: 'الرقم ده متسجل قبل كده. ادخل بحسابك من صفحة الدخول، أو كلّمنا لو مش انت.' });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  let id;
  try {
    const info = db
      .prepare(`INSERT INTO accounts
        (student_name, parent_name, student_phone, parent_phone, grade, password_hash, status, access_until, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, ?)`)
      .run(studentName, parentName, studentPhone, parentPhone, grade, passwordHash, new Date().toISOString());
    id = Number(info.lastInsertRowid);
  } catch (err) {
    // لو الرقم اتسجل في نفس اللحظة من طلب تاني
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ ok: false, error: 'الرقم ده متسجل قبل كده. ادخل بحسابك من صفحة الدخول، أو كلّمنا لو مش انت.' });
    }
    throw err;
  }

  res.status(201).json({ ok: true, id, status: 'pending' });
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

  const token = newToken();
  studentSessions.set(token, row.id);
  setCookie(res, 'sid', token, 60 * 60 * 24 * 30);

  res.json({ ok: true, account: publicAccount(row), access: accessState(row) });
});

// ---------- مين انا ----------
app.get('/api/me', (req, res) => {
  const row = currentStudent(req);
  if (!row) return res.status(401).json({ ok: false, error: 'لازم تدخل الأول.' });
  res.json({ ok: true, account: publicAccount(row), access: accessState(row) });
});

// ---------- خروج ----------
app.post('/api/logout', (req, res) => {
  const token = readCookies(req).sid;
  if (token) studentSessions.delete(token);
  clearCookie(res, 'sid');
  res.json({ ok: true });
});

// ---------- الدروس (محمية) ----------
// دي مجرد عناوين مؤقتة لحد ما محتوى الدروس الحقيقي يتبني
const PLACEHOLDER_LESSONS = {
  4: ['الأعداد الكبيرة', 'الجمع والطرح', 'الضرب في عدد من رقمين'],
  5: ['الضرب في عدد من رقمين', 'القسمة المطولة', 'المسائل الكلامية'],
  6: ['النسبة والتناسب', 'المعادلات البسيطة', 'حساب المساحات']
};

app.get('/api/lessons', (req, res) => {
  const row = currentStudent(req);
  if (!row) return res.status(401).json({ ok: false, error: 'لازم تدخل الأول.' });

  const state = accessState(row);
  if (state === 'pending') {
    return res.status(403).json({ ok: false, error: 'حسابك لسه مستني تأكيد الدفع. أول ما الدفع يتأكد الحساب يفتح.' });
  }
  if (state === 'expired') {
    return res.status(403).json({ ok: false, error: 'مدة الوصول للحساب خلصت. كلّمنا لو عايز تجدد.' });
  }

  res.json({
    ok: true,
    grade: row.grade,
    access_until: row.access_until,
    lessons: PLACEHOLDER_LESSONS[row.grade] || [],
    note: 'دي عناوين تجريبية بس، محتوى الدروس لسه بيتبني.'
  });
});

// ==========================================================
//  6) صفحة الأدمن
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

  const GRADE_LABELS = { 4: 'الرابع', 5: 'الخامس', 6: 'السادس' };
  const pending = db.prepare("SELECT * FROM accounts WHERE status = 'pending' ORDER BY created_at ASC").all();
  const active = db.prepare("SELECT * FROM accounts WHERE status = 'active' ORDER BY created_at DESC").all();

  const rowHtml = (row, withButton) => `
    <tr>
      <td data-label="الطالب">${escapeHtml(row.student_name)}</td>
      <td data-label="ولي الأمر">${escapeHtml(row.parent_name)}</td>
      <td class="num" data-label="موبايل الطالب">${escapeHtml(row.student_phone)}</td>
      <td class="num" data-label="موبايل ولي الأمر">${escapeHtml(row.parent_phone)}</td>
      <td data-label="الصف">${escapeHtml(GRADE_LABELS[row.grade] || row.grade)}</td>
      <td class="num" data-label="تاريخ التسجيل">${escapeHtml(String(row.created_at).slice(0, 10))}</td>
      ${withButton
        ? `<td><form method="post" action="/admin/activate" class="inline">
             <input type="hidden" name="id" value="${row.id}">
             <button class="btn btn-sm" type="submit">تفعيل</button>
           </form></td>`
        : `<td class="num" data-label="مفتوح لحد">${escapeHtml(String(row.access_until || '').slice(0, 10))}</td>`}
    </tr>`;

  res.type('html').send(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>الحسابات — دينو ماث</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="site-head"><div class="wrap head-inner">
  <span class="brand"><span class="brand-mark" aria-hidden="true">◈</span> دينو ماث</span>
  <span class="head-tag">صفحة الأدمن</span>
</div></header>
<main class="wrap">
  ${req.query.done ? '<p class="alert alert-ok">الحساب اتفعّل.</p>' : ''}

  <div class="card">
    <h1 class="card-title">حسابات مستنية تأكيد الدفع</h1>
    <p class="muted">لما تدوس تفعيل، الحساب بيفتح لحد آخر الترم (${escapeHtml(TERM_END.slice(0, 10))}).</p>
    ${pending.length === 0
      ? '<p class="empty">مفيش حسابات مستنية دلوقتي.</p>'
      : `<div class="table-wrap"><table class="table">
          <thead><tr><th>الطالب</th><th>ولي الأمر</th><th>موبايل الطالب</th><th>موبايل ولي الأمر</th><th>الصف</th><th>تاريخ التسجيل</th><th></th></tr></thead>
          <tbody>${pending.map((row) => rowHtml(row, true)).join('')}</tbody>
        </table></div>`}
  </div>

  <div class="card">
    <h1 class="card-title">حسابات مفعّلة (${active.length})</h1>
    ${active.length === 0
      ? '<p class="empty">لسه مفيش حسابات مفعّلة.</p>'
      : `<div class="table-wrap"><table class="table">
          <thead><tr><th>الطالب</th><th>ولي الأمر</th><th>موبايل الطالب</th><th>موبايل ولي الأمر</th><th>الصف</th><th>تاريخ التسجيل</th><th>مفتوح لحد</th></tr></thead>
          <tbody>${active.map((row) => rowHtml(row, false)).join('')}</tbody>
        </table></div>`}
  </div>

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

app.post('/admin/activate', (req, res) => {
  if (!isAdmin(req)) return res.redirect(303, '/admin');
  const id = Number((req.body || {}).id);
  if (Number.isInteger(id)) {
    db.prepare("UPDATE accounts SET status = 'active', access_until = ? WHERE id = ? AND status = 'pending'")
      .run(TERM_END, id);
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
//  7) تشغيل السيرفر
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
