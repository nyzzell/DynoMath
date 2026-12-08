/* محرّك الدرس: شرح خطوة خطوة في فقاعة داينو، وبعدها أسئلة.
   لو الطفل غلط: داينو يقول السبب بالظبط، وبعدها سؤال تاني على نفس الغلطة. */
(function () {
  var L = window.LESSON;
  if (!L) return;

  var $ = function (id) { return document.getElementById(id); };
  var say = $('say'), qcard = $('qcard'), prompt = $('prompt'), options = $('options');
  var why = $('why'), next = $('next'), progress = $('progress'), scoreEl = $('score');
  var done = $('done'), doneTitle = $('doneTitle'), doneText = $('doneText');
  var title = $('lessonTitle'), meta = $('lessonMeta');
  var stepcard = $('stepcard'), visual = $('visual'), stepNext = $('stepNext');
  var qvisual = $('qvisual');

  var steps = L.steps || [];
  var si = 0, qi = 0, score = 0, asked = 0, wrong = 0;
  var mode = 'main', current = null, after = null;

  if (title && (L.short || L.title)) title.textContent = L.short || L.title;
  if (meta && L.meta) meta.textContent = L.meta;

  function setScore() { if (scoreEl) scoreEl.innerHTML = 'النقط <b>' + score + '</b>'; }
  function speak(text) { if (say) say.textContent = text; }
  function tag(name, cls) { var e = document.createElement(name); if (cls) e.className = cls; return e; }

  /* ---------- الرسومات ---------- */
  function gridBox(g) {
    var box = tag('div', 'gridbox');
    if (g.label) { var l = tag('p', 'grid-label'); l.textContent = g.label; box.appendChild(l); }
    var grid = tag('div', 'grid');
    var on = (g.full || 0) * 10 + (g.extra || 0);
    for (var i = 0; i < 100; i++) grid.appendChild(tag('i', i < on ? 'on' : ''));
    box.appendChild(grid);
    return box;
  }

  function placesBox(p) {
    var box = tag('div', 'places');
    (p.cells || []).forEach(function (c) {
      if (c.dot) { var d = tag('span', 'pdot'); d.textContent = c.dot; box.appendChild(d); return; }
      var cell = tag('span', 'pcell');
      var b = tag('b'); b.textContent = c.d; cell.appendChild(b);
      var i = tag('i'); i.textContent = c.l; cell.appendChild(i);
      box.appendChild(cell);
    });
    return box;
  }

  function draw(v, into) {
    if (!into) return;
    into.innerHTML = '';
    if (!v) { into.hidden = true; return; }
    into.hidden = false;
    if (v.type === 'places') into.appendChild(placesBox(v));
    else if (v.type === 'grids') {
      var row = tag('div', 'gridrow');
      (v.grids || []).forEach(function (g) { row.appendChild(gridBox(g)); });
      into.appendChild(row);
    }
  }

  /* ---------- الشرح خطوة خطوة ---------- */
  function showStep() {
    var s = steps[si];
    qcard.hidden = true;
    done.hidden = true;
    stepcard.hidden = false;
    speak(s.say || '');
    draw(s.visual, visual);
    stepNext.textContent = si < steps.length - 1 ? 'التالي' : 'يلا، أول سؤال';
  }

  stepNext.addEventListener('click', function () {
    si += 1;
    if (si < steps.length) { showStep(); return; }
    stepcard.hidden = true;
    if (L.questions && L.questions.length) show(L.questions[0], false);
    else finish();
  });

  /* ---------- الأسئلة ---------- */
  function show(q, isRetry) {
    current = q;
    qcard.className = 'qcard';
    mode = isRetry ? 'retry' : 'main';
    asked += 1;
    stepcard.hidden = true;
    qcard.hidden = false;
    progress.textContent = isRetry ? 'سؤال تاني على نفس الغلطة' : 'سؤال ' + (qi + 1) + ' من ' + L.questions.length;
    prompt.innerHTML = q.prompt;
    draw(q.visual, qvisual);
    why.hidden = true;
    why.className = 'why';
    next.hidden = true;
    options.innerHTML = '';
    q.options.forEach(function (o) {
      var b = tag('button', 'opt');
      b.type = 'button';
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
    qcard.className = 'qcard is-answered';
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
      after = advance;
      next.textContent = 'السؤال اللي بعده';
      next.hidden = false;
      return;
    }

    wrong += 1;
    btn.dataset.state = 'no';
    if (correctBtn) correctBtn.dataset.state = 'ok';
    why.hidden = true;
    speak(((o.why || '') + ' ' + (current.reteach || '')).trim());

    var rq = o.retry || current.retry;
    if (mode === 'main' && rq) {
      after = function () { show(rq, true); };
      next.textContent = 'فهمت، جرّب سؤال تاني';
    } else {
      after = advance;
      next.textContent = 'السؤال اللي بعده';
    }
    next.hidden = false;
  }

  function advance() {
    qi += 1;
    if (qi < L.questions.length) show(L.questions[qi], false);
    else finish();
  }

  function finish() {
    qcard.hidden = true;
    stepcard.hidden = true;
    done.hidden = false;
    doneTitle.textContent = 'جبت ' + score + ' من ' + asked;
    if (wrong === 0) {
      doneText.textContent = 'مفيش ولا غلطة واحدة. داينو مبسوط. جرّب الدرس اللي بعده لما ينزل.';
    } else {
      doneText.textContent = 'غلطت في ' + wrong + ' سؤال، وداينو رجع شرحهم معاك خطوة خطوة. لو حابب تثبّت أكتر، افتح الدرس تاني من الأول.';
    }
    speak(L.outro || 'خلصنا. شكراً إنك جرّبت.');
  }

  next.addEventListener('click', function () { if (after) after(); });

  speak(L.intro || 'أهلاً!');
  setScore();
  if (steps.length) showStep();
  else if (L.questions && L.questions.length) show(L.questions[0], false);
}());
