/* بيانات الدرس. غيّر المحتوى هنا بس، والدرس بيشتغل.
   شكل السؤال:
   { prompt: 'نص السؤال (HTML بسيط مسموح، زي <span class="frac"><b>1</b><i>2</i></span>)',
     options: [ { label: '2/6', correct: false, why: 'سبب اختيار الطفل للإجابة دي' } ],
     reteach: 'إعادة الشرح بعد الغلط',
     retry: { prompt: 'سؤال تاني على نفس الغلطة', options: [...] },
     audio: 'assets/some-line.mp3' }   // اختياري: بيتحمّل وقت الضغط بس
*/
window.LESSON = {
  id: 'sample-adding-fractions',
  title: 'جمع الكسور',
  grade: 5,
  term: 2,
  intro: 'أهلاً! النهاردة هنجمع كسور. القاعدة سهلة، بس فيها غلطة بيقع فيها كل الناس أول مرة. يلا نجرب سؤال واحد.',
  questions: [
    {
      id: 'q1',
      prompt: '<span class="frac"><b>1</b><i>2</i></span> + <span class="frac"><b>1</b><i>4</i></span> = ؟',
      options: [
        { label: '<span class="frac"><b>2</b><i>6</i></span>', correct: false,
          why: 'جمعت اللي فوق مع بعض واللي تحت مع بعض. المقام معناه القطعة اتقسمت لكام جزء، فمش بيتجمع.' },
        { label: '<span class="frac"><b>1</b><i>6</i></span>', correct: false,
          why: 'جمعت المقامين بس، والبسط سيبته 1. لازم المقامين يبقوا زي بعض الأول، وبعدين تجمع اللي فوق.' },
        { label: '<span class="frac"><b>3</b><i>4</i></span>', correct: true,
          why: 'صح. 1/2 هي نفسها 2/4، يبقى 2/4 + 1/4 = 3/4.' }
      ],
      reteach: 'المقامين لازم يبقوا زي بعض قبل الجمع. 1/2 = 2/4، يبقى 2/4 + 1/4 = 3/4. خد بالك: بنضرب اللي فوق واللي تحت في نفس الرقم.',
      retry: {
        prompt: '<span class="frac"><b>1</b><i>3</i></span> + <span class="frac"><b>1</b><i>6</i></span> = ؟',
        options: [
          { label: '<span class="frac"><b>2</b><i>9</i></span>', correct: false,
            why: 'نفس الغلطة الأولى: جمعت البسطين والمقامين. المقام لازم يتوحّد الأول.' },
          { label: '<span class="frac"><b>2</b><i>6</i></span>', correct: false,
            why: 'قرّبت: وحّدت المقام، بس نسيت تحوّل 1/3 لـ 2/6. البسط بيتحوّل مع المقام.' },
          { label: '<span class="frac"><b>1</b><i>2</i></span>', correct: true,
            why: 'صح. 1/3 = 2/6، يبقى 2/6 + 1/6 = 3/6، و3/6 هي 1/2.' }
        ]
      }
    }
  ],
  outro: 'خلصت الدرس. الغلطة اللي وقفنا عندها هي أهم حاجة فيه: المقام بيتوحّد، مش بيتجمع.'
};
