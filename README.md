# DynoMath — داينو ماث

**لايف:** https://nyzzell.github.io/DynoMath/ — من ريبو `nyzzell/DynoMath` (public)، GitHub Pages من فرع `main` والروت.

موقع داينو ماث: صفحة تعريف + شاشة درس. HTML و CSS و JS عاديين، من غير أي framework، من غير npm، ومن غير build step. الملفات بتشتغل زي ما هي.

## الملفات

```
index.html                الصفحة الرئيسية (التعريف + داينو + زرار الدرس)
lesson.html               شاشة الدرس
assets/style.css          كل الستايل (ملف واحد للصفحتين)
assets/app.js             تحريك داينو (sprite sheet) + تشغيل الصوت وقت الضغط
assets/lesson.js          محرّك الدرس (سؤال → غلط → إعادة شرح → سؤال تاني)
assets/lesson-data.js     بيانات الدرس (المحتوى اللي بيتغيّر)
assets/dyno-sheet.png     شيت داينو: 4 فريمات 112×111 في صورة واحدة (4.8KB)
assets/dyno-greeting.mp3  صوت ترحيب داينو (بيتحمّل وقت الضغط بس)
tools/dyno-grid.ts        بيانات بكسل داينو الأصلية (مش بتتحمّل مع الموقع)
tools/make-sprite.py      بيولّد assets/dyno-sheet.png من الشبكة دي
```

## تشغيله محليًا

```bash
python3 -m http.server 8000
```

وبعدين افتح `http://localhost:8000`. فتح `index.html` بالدبل كليك كمان بيشتغل، بس السيرفر أحسن عشان الصوت.

## الوزن (مقاس فعليًا، مش تقدير)

أول تحميل للصفحة، بعد الضغط (gzip)، من غير الصوت:

| الصفحة | المستند | CSS | JS | الشيت | الإجمالي |
|---|---|---|---|---|---|
| `index.html` | 2.3KB | 2.5KB | 1.2KB | 5.1KB | **10.9KB** |
| `lesson.html` | 1.2KB | 2.5KB | 4.4KB (محرك + بيانات) | 5.1KB | **12.9KB** |

- من غير ضغط: 17.8KB و21.5KB.
- صوت الترحيب 54KB، وبيتحمّل **أول ما حد يدوس على داينو** بس (مفيش `<audio>` في الـHTML خالص).
- مفيش خطوط، مفيش صور تانية، مفيش طلبات خارجية.

## إزاي تحط بيانات درس حقيقي

كل حاجة في `assets/lesson-data.js`:

```js
window.LESSON = {
  title: 'اسم الدرس',
  grade: 5, term: 2,
  intro: 'كلام داينو في الأول',
  questions: [{
    prompt: 'نص السؤال',
    options: [
      { label: '2/6', correct: false, why: 'السبب اللي خلى الطفل يختار الإجابة دي' },
      { label: '3/4', correct: true,  why: 'ليه دي الصح' }
    ],
    reteach: 'إعادة الشرح بعد الغلط',
    retry: { prompt: 'سؤال تاني على نفس الغلطة', options: [ ... ] }
  }],
  outro: 'كلام داينو في الآخر'
};
```

`why` هي أهم خانة: السبب المحدد اللي بيخلي الطفل يختار الإجابة الغلط، ودي اللي بتظهرله بعد ما يغلط.
الكسر في النص بيتكتب HTML صغير: `<span class="frac"><b>1</b><i>2</i></span>`.

## داينو

`assets/dyno-sheet.png` صورة واحدة فيها 4 فريمات (سكون، رفرفة جناح، رمشة، كلام)، كل فريم 112×111.
الموقع بيغيّر `background-position` بس — مفيش canvas، ولا صور متحركة، ولا JS بيرسم بيكسل.
الشيت متولّد من شبكة البكسل الأصلية بـ `python3 tools/make-sprite.py` (محتاج Pillow، ومش جزء من الموقع).

## الستايل

- خطوط النظام بس، مفيش Google Fonts ولا ملفات خطوط.
- RTL من الأول: `<html lang="ar" dir="rtl">`.
- Mobile first، عرض أقصى 620px، أزرار مش أقل من 52px، مفيش سكرول أفقي على 320px.
- `prefers-reduced-motion` بيتحترم.

## النشر

الفولدر جاهز يتحط في ريبو `nyzzell/DynoMath` زي ما هو، و`index.html` في الروت:

```bash
git clone https://github.com/nyzzell/DynoMath.git
# انسخ ملفات المشروع دي جوه الفولدر
cd DynoMath && git add . && git commit -m "DynoMath v1" && git push
```

الريبو بقى public وPages متشغّل من `main` / `/ (root)`، فأي push على `main` بينشر الموقع تلقائيًا.
ملحوظة: Pages على ريبو private محتاج خطة مدفوعة؛ على ريبو public بيشتغل مجانًا.
