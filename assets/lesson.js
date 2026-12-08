/* محرّك الدرس: بيعرض الأسئلة، ويقف عند الغلطة، ويعيد الشرح، وبعدها سؤال تاني. */
(function () {
  var L = window.LESSON;
  if (!L) return;

  var $ = function (id) { return document.getElementById(id); };
  var say = $('say'), qcard = $('qcard'), prompt = $('prompt'), options = $('options');
  var why = $('why'), next = $('next'), progress = $('progress'), scoreEl = $('score');
  var done = $('done'), doneTitle = $('doneTitle'), doneText = $('doneText');
  var title = $('lessonTitle');

  var qi = 0, score = 0, asked = 0, mode = 'main', current = null, after = null;

  if (title && L.title) title.textContent = 'درس: ' + L.title;

  function setScore() { if (scoreEl) scoreEl.innerHTML = 'النقط <b>' + score + '</b>'; }
  function speak(text) { if (say) say.textContent = text; }

  function show(q, isRetry) {
    current = q;
    mode = isRetry ? 'retry' : 'main';
    asked += 1;
    qcard.hidden = false;
    progress.textContent = isRetry ? 'سؤال تاني على نفس الغلطة' : 'سؤال ' + (qi + 1) + ' من ' + L.questions.length;
    prompt.innerHTML = q.prompt;
    why.hidden = true;
    why.className = 'why';
    next.hidden = true;
    options.innerHTML = '';
    q.options.forEach(function (o, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'opt';
      b.innerHTML = o.label;
      b.addEventListener('click', function () { answer(o, b); });
      options.appendChild(b);
    });
    if (isRetry) speak('يلا، نفس الفكرة بس بأرقام تانية.');
  }

  function lock() {
    var all = options.querySelectorAll('.opt');
    for (var i = 0; i < all.length; i++) all[i].disabled = true;
  }

  function answer(o, btn) {
    lock();
    var btns = options.querySelectorAll('.opt');
    var correctBtn = null;
    for (var i = 0; i < btns.length; i++) {
      if (current.options[i].correct) correctBtn = btns[i];
    }
    if (o.correct) {
      score += 1;
      setScore();
      btn.dataset.state = 'ok';
      why.textContent = o.why || 'صح.';
      why.className = 'why is-ok';
      why.hidden = false;
      speak(mode === 'retry' ? 'تمام! الغلطة دي راحت.' : 'تمام عليك. ' + (o.why || ''));
      after = function () { advance(); };
      next.textContent = 'السؤال اللي بعده';
      next.hidden = false;
    } else {
      btn.dataset.state = 'no';
      if (correctBtn) correctBtn.dataset.state = 'ok';
      why.innerHTML = '<b>الإجابة الصح:</b> ' + correctBtn.innerHTML +
        '<span class="why-line">' + (o.why || '') + '</span>';
      why.className = 'why is-no';
      why.hidden = false;
      speak((current.reteach || '') || (o.why || ''));
      if (mode === 'main' && current.retry) {
        after = function () { show(current.retry, true); };
        next.textContent = 'فهمت، جرّب سؤال تاني';
      } else {
        after = function () { advance(); };
        next.textContent = 'السؤال اللي بعده';
      }
      next.hidden = false;
    }
  }

  function advance() {
    if (mode === 'main') {
      qi += 1;
      if (qi < L.questions.length) show(L.questions[qi], false);
      else finish();
    } else {
      qi += 1;
      if (qi < L.questions.length) show(L.questions[qi], false);
      else finish();
    }
  }

  function finish() {
    qcard.hidden = true;
    done.hidden = false;
    doneTitle.textContent = 'جبت ' + score + ' من ' + asked;
    doneText.textContent = 'خلصت الدرس، وداينو شاف الغلطة اللي وقفت عندها. تقدر ترجع للرئيسية، أو تجرب الدرس تاني من الأول.';
    speak(L.outro || 'خلصنا. شكراً إنك جرّبت.');
  }

  next.addEventListener('click', function () { if (after) after(); });

  speak(L.intro || 'أهلاً!');
  if (L.questions.length) show(L.questions[0], false);
  setScore();
}());
