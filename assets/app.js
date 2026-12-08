/* Dyno: sprite frames from one PNG + greeting audio that only loads on tap. */
(function () {
  var sheet = document.querySelectorAll('[data-dyno]');
  if (!sheet.length) return;

  var FRAMES = 4;                     // idle, flap, blink, talk
  function frame(el, i) { el.style.backgroundPosition = (i * 100) / (FRAMES - 1) + '% 0'; }
  function all(i) { for (var k = 0; k < sheet.length; k++) frame(sheet[k], i); }

  var idle = 0;
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!calm) {
    setInterval(function () { idle = idle ? 0 : 1; all(idle); }, 700);
    setInterval(function () {
      all(2);
      setTimeout(function () { all(idle); }, 140);
    }, 4300);
  }

  var talkTimer = null;
  function talk(on) {
    if (on && !talkTimer) {
      var flip = 0;
      talkTimer = setInterval(function () { flip = flip ? 0 : 3; all(flip); }, 120);
    } else if (!on && talkTimer) {
      clearInterval(talkTimer);
      talkTimer = null;
      all(idle);
    }
  }

  var btn = document.getElementById('dynoBtn');
  if (!btn) return;
  var hint = document.getElementById('dynoHint');
  var audio = null;

  btn.addEventListener('click', function () {
    if (!audio) {
      audio = new Audio('assets/dyno-greeting.mp3');
      audio.addEventListener('playing', function () {
        talk(true);
        if (hint) hint.textContent = 'داينو بيقول: أهلاً بيك!';
      });
      audio.addEventListener('ended', function () {
        talk(false);
        if (hint) hint.textContent = 'دوس عليه تاني لو عايز تسمعه';
      });
      audio.addEventListener('error', function () {
        talk(false);
        if (hint) hint.textContent = 'الصوت مش راضي يشتغل دلوقتي';
      });
    }
    if (audio.paused) {
      audio.currentTime = 0;
      var p = audio.play();
      if (p && p.catch) p.catch(function () { if (hint) hint.textContent = 'الصوت مش راضي يشتغل دلوقتي'; });
    } else {
      audio.pause();
      talk(false);
      if (hint) hint.textContent = 'دوس عليه تاني لو عايز تسمعه';
    }
  });
}());
