'use strict';
(() => {
  const {config, configured, storage, key, escape: esc, api, download} = Research;
  const app = document.querySelector('#app');
  const questions = [
    {id:'about', title:'О чём была показанная игра?', hint:'Расскажи своими словами. Если не понял — так и напиши.', type:'text'},
    {id:'remembered', title:'Что запомнилось больше всего?', hint:'Вспомни любые детали ролика.', type:'text'},
    {id:'action', title:'Что игроку нужно делать в этой игре?', hint:'Как ты это понял по ролику?', type:'text'},
    {id:'audience', title:'Для кого, по твоему мнению, эта игра?', hint:'Напиши, кому она могла бы подойти.', type:'text'},
    {id:'interest', title:'Хотелось бы тебе попробовать эту игру?', type:'scale', labels:['Совсем не хочется','Скорее не хочется','Пока не знаю','Скорее хочется','Очень хочется']},
    {id:'clarity', title:'Насколько понятно, что делать в игре?', type:'scale', labels:['Совсем непонятно','Скорее непонятно','Не уверен','Скорее понятно','Всё понятно']},
    {id:'improve', title:'Что хотелось бы изменить или узнать об игре?', hint:'Этот вопрос можно пропустить.', type:'text', optional:true},
  ];
  let state = null, questionIndex = 0, currentScreen = 'welcome', saving = false, videoActive = false;
  const pendingKey = `${key}:pending`, completedKey = `${key}:completed`, localKey = `${key}:responses`;
  const saved = storage.read(completedKey, null);
  let pending = storage.read(pendingKey, null);
  function setScreen(name, html) {
    currentScreen = name; app.innerHTML = html; app.focus({preventScroll:true}); window.scrollTo(0,0);
  }
  function steps(active) {
    return `<nav class="steps" aria-label="Этапы исследования">${['Знакомство','5 секунд','Твои впечатления'].map((s,i)=>`<span class="${i===active?'active':i<active?'done':''}"><b>${i<active?'✓':i+1}</b>${s}</span>`).join('<i></i>')}</nav>`;
  }
  function welcome() {
    setScreen('welcome', `<section class="welcome"><img class="intro-art" src="assets/start-screen.png" alt="5 секунд — первое впечатление. Посмотрите короткий ролик, затем ответьте на несколько вопросов о том, что запомнилось. Здесь нет правильных или неправильных ответов.">
      <div class="mobile-intro"><span class="eyebrow">Маленький тест · большое спасибо</span><h1>5 секунд —<br>первое впечатление</h1><p>Посмотри короткий ролик, затем ответь на несколько вопросов о том, что запомнилось.</p><img src="assets/iskorka.png" alt="Дракончик Искорка приветствует тебя"><p>Здесь нет правильных или неправильных ответов.</p></div>
      <div class="welcome-action"><button class="button button-large" id="begin">${pending?'Продолжить отправку':saved?'Ответ уже сохранён':'Начать'} <span aria-hidden="true">→</span></button><span class="welcome-note">Без регистрации · 7 вопросов</span></div></section>`);
    document.querySelector('#begin').onclick = () => {
      if (pending) {state = pending; finish(); return;}
      if (saved) {state = saved; finish(true); return;}
      state = {id:crypto.randomUUID(), study_id:config.studyId, started_at:new Date().toISOString(), answers:{}, metrics:{videoAttempts:0, interruptions:0, videoCompleted:false, answerSeconds:{}, viewport:{width:innerWidth,height:innerHeight}, reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches}};
      ready();
    };
  }
  function ready(message = '') {
    videoActive = false;
    setScreen('ready', `${steps(1)}<section class="panel ready"><span class="eyebrow">Сначала — короткий ролик</span><h1>Готов посмотреть?</h1><p>Ролик появится один раз на 5 секунд.<br>После него — вопросы о твоих впечатлениях.</p><div class="five-icon">5<span>секунд</span></div>${message?`<p class="notice" role="status">${esc(message)}</p>`:''}<button class="button" id="watch">Смотреть 5 секунд <span aria-hidden="true">▷</span></button><p class="muted small">Звук необязателен. Во время показа оставайся на этой вкладке.</p></section>`);
    document.querySelector('#watch').onclick = playVideo;
  }
  function playVideo() {
    state.metrics.videoAttempts++;
    setScreen('video', `<section class="screening"><div class="screening-top"><span class="live-dot"></span>Смотри внимательно<span id="seconds">5 секунд</span></div><div class="video-stage"><video id="stimulus" preload="auto" playsinline disablepictureinpicture disableremoteplayback controlslist="nodownload noplaybackrate nofullscreen" aria-label="Ролик игры «Финансовое приключение»"><source src="assets/adventure-5sec.mp4" type="video/mp4"></video></div><div class="time-track"><div id="video-progress"></div></div><p class="muted small" id="video-status" role="status">Загрузка ролика…</p></section>`);
    const video = document.querySelector('#stimulus');
    const status = document.querySelector('#video-status');
    let completed = false, frameRequest = 0, began = false;
    const cleanup = () => {cancelAnimationFrame(frameRequest); clearTimeout(timeout); document.removeEventListener('visibilitychange', visibility);};
    const fail = message => {if(completed) return; completed = true; videoActive = false; video.pause(); cleanup(); ready(message);};
    const visibility = () => {
      if (document.hidden && !completed) {state.metrics.interruptions++; fail('Показ прервался при смене вкладки. Посмотри ролик целиком, чтобы продолжить.');}
    };
    document.addEventListener('visibilitychange', visibility);
    const timeout = setTimeout(()=>fail('Ролик не загрузился. Проверь подключение и попробуй ещё раз.'),25000);
    video.oncontextmenu = e => e.preventDefault();
    video.onloadedmetadata = () => {if(Math.abs(video.duration-config.videoSeconds)>.2) fail('Не удалось подготовить ролик. Сообщи организатору исследования.');};
    video.onplaying = () => {
      if(completed) return;
      videoActive = true; began = true; status.textContent = 'После показа ролик скроется';
    };
    video.onerror = () => fail('Не удалось открыть ролик. Попробуй ещё раз в другом браузере.');
    video.onended = () => {
      if(completed || !began) return; completed = true; videoActive = false; cleanup();
      state.metrics.videoCompleted = true; state.metrics.videoDuration = video.duration;
      questionIndex = 0; showQuestion();
    };
    function tick() {
      if(completed) return;
      document.querySelector('#video-progress').style.width = `${Math.min(100,video.currentTime/config.videoSeconds*100)}%`;
      document.querySelector('#seconds').textContent = `${Math.max(0,Math.ceil(config.videoSeconds-video.currentTime))} сек`;
      frameRequest = requestAnimationFrame(tick);
    }
    tick();
    video.play().catch(()=>fail('Браузер остановил воспроизведение. Нажми «Смотреть» ещё раз.'));
  }
  function showQuestion() {
    const q = questions[questionIndex], answer = state.answers[q.id];
    const started = performance.now();
    setScreen('question', `${steps(2)}<section class="panel question-panel"><div class="question-meta"><span class="eyebrow">Твои впечатления</span><span>${questionIndex+1} / ${questions.length}</span></div><div class="question-track"><div style="width:${(questionIndex+1)/questions.length*100}%"></div></div><form id="answer-form"><h1 id="question-title">${q.title}</h1>${q.hint?`<p class="hint" id="question-hint">${q.hint}</p>`:''}${q.type==='text'?`<label class="sr-only" for="answer">${q.title}</label><textarea id="answer" maxlength="1500" ${q.optional?'':'required'} placeholder="Твой ответ…" aria-labelledby="question-title" ${q.hint?'aria-describedby="question-hint"':''}>${esc(answer||'')}</textarea><div class="textarea-footer"><span>Пиши своими словами, без личных данных</span><span id="char-count">${(answer||'').length}/1500</span></div>`:`<fieldset class="scale"><legend class="sr-only">${q.title}</legend>${q.labels.map((label,i)=>`<label class="scale-choice"><input type="radio" name="rating" value="${i+1}" required ${answer===i+1?'checked':''}><span class="scale-number">${i+1}</span><span>${label}</span></label>`).join('')}</fieldset>`}<p class="form-error" id="answer-error" role="alert"></p><div class="question-actions"><button type="button" class="text-button" id="back" ${questionIndex===0?'disabled':''}>← Назад</button><button class="button" type="submit">${questionIndex===questions.length-1?'Завершить':'Дальше'} <span aria-hidden="true">→</span></button></div></form></section><p class="below-note">Мы спрашиваем о впечатлении, а не проверяем знания</p>`);
    document.querySelector('#back').onclick = () => {capture(false); questionIndex--; showQuestion();};
    const textarea = document.querySelector('#answer');
    if(textarea) textarea.oninput = () => document.querySelector('#char-count').textContent = `${textarea.value.length}/1500`;
    function capture(validate) {
      const value = q.type==='text' ? textarea.value.trim() : Number(document.querySelector('input[name=rating]:checked')?.value || 0);
      if(validate && !q.optional && !value) {document.querySelector('#answer-error').textContent = 'Напиши ответ или выбери вариант, чтобы продолжить.'; return false;}
      state.answers[q.id] = value;
      state.metrics.answerSeconds[q.id] = Math.round(((state.metrics.answerSeconds[q.id]||0)+(performance.now()-started)/1000)*10)/10;
      return true;
    }
    document.querySelector('#answer-form').onsubmit = e => {
      e.preventDefault(); if(!capture(true)) return;
      if(questionIndex<questions.length-1) {questionIndex++;showQuestion();}
      else {state.completed_at = new Date().toISOString();state.metrics.totalSeconds=Math.round((new Date(state.completed_at)-new Date(state.started_at))/1000);pending=state;storage.write(pendingKey,state);finish();}
    };
  }
  async function finish(alreadySaved = false) {
    setScreen('finish', `<section class="panel finish"><div class="success-icon">✓</div><span class="eyebrow">Исследование завершено</span><h1>Спасибо за помощь!</h1><p>Твои впечатления помогут нам сделать<br>«Финансовое приключение» лучше.</p><div id="save-status" class="save-status" role="status">${alreadySaved?'Твой ответ уже сохранён. Повторно проходить тест не нужно.':'Сохраняем ответы…'}</div><div class="finish-actions" id="finish-actions"></div><img class="finish-dragon" src="assets/iskorka.png" alt="Искорка благодарит тебя"></section>`);
    if(alreadySaved) return;
    await save();
  }
  async function save() {
    if(saving) return; saving = true;
    const status = document.querySelector('#save-status'), actions = document.querySelector('#finish-actions');
    status.textContent = 'Сохраняем ответы…'; actions.innerHTML = '';
    try {
      if(configured) {
        await api('/rest/v1/rpc/submit_research_response',{method:'POST',body:{payload:state}});
        status.textContent='Ответы отправлены организатору. Можно закрыть страницу.';
      } else {
        const rows=storage.read(localKey,[]);if(!rows.some(r=>r.id===state.id)) rows.push(state);
        if(!storage.write(localKey,rows)) throw new Error('local-storage-unavailable');
        status.textContent='Ответы сохранены только на этом устройстве. Для передачи организатору скачай файл с ответами.';
        actions.innerHTML='<button class="button button-secondary" id="download-response">Скачать ответы</button>';
        document.querySelector('#download-response').onclick=()=>download(`answer-${state.id.slice(0,8)}.json`,JSON.stringify(state,null,2),'application/json');
      }
      storage.write(completedKey,state); storage.write(pendingKey,null); pending=null;
    } catch {
      const buffered=storage.write(pendingKey,state);
      status.textContent=buffered?'Не получилось отправить ответы. Они сохранены на устройстве — попробуй отправить ещё раз.':'Не получилось сохранить ответы. Скачай их, чтобы не потерять.';
      actions.innerHTML='<button class="button" id="retry-save">Повторить отправку</button><button class="text-button" id="download-response">Скачать ответы</button>';
      document.querySelector('#retry-save').onclick=save;
      document.querySelector('#download-response').onclick=()=>download(`answer-${state.id.slice(0,8)}.json`,JSON.stringify(state,null,2),'application/json');
    } finally {saving=false;}
  }
  document.querySelector('#privacy').onclick=()=>document.querySelector('#privacy-dialog').showModal();
  document.querySelector('#close-privacy').onclick=()=>document.querySelector('#privacy-dialog').close();
  window.addEventListener('beforeunload', e => {if(videoActive || (currentScreen==='question' && !state?.completed_at)){e.preventDefault();e.returnValue='';}});
  window.addEventListener('online',()=>{if(currentScreen==='finish' && pending && !saving) save();});
  welcome();
})();
