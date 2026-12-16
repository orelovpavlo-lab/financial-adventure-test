'use strict';
(() => {
  const {config,configured,storage,key,escape:esc,api,download} = Research;
  const root=document.querySelector('#admin');
  let token='', rows=[];
  const names={about:'О чём игра',remembered:'Что запомнилось',action:'Действия игрока',audience:'Для кого игра',interest:'Интерес',clarity:'Понятность',improve:'Что изменить'};
  function login(message='') {
    root.innerHTML=`<section class="panel admin-login"><span class="eyebrow">Только для организатора</span><h1>Результаты исследования</h1><p class="login-note">Войди с учётной записью исследователя, добавленной в Supabase.</p><form id="login"><label for="email">Почта</label><input id="email" type="email" autocomplete="username" required><label for="password">Пароль</label><input id="password" type="password" autocomplete="current-password" required><p class="form-error" role="alert">${esc(message)}</p><button class="button">Войти</button></form></section>`;
    document.querySelector('#login').onsubmit=async e=>{
      e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;
      try {const data=await api('/auth/v1/token?grant_type=password',{method:'POST',body:{email:document.querySelector('#email').value,password:document.querySelector('#password').value}});token=data.access_token;await load();}
      catch {login('Не удалось войти. Проверь почту, пароль и подключение хранилища.');}
    };
  }
  async function load() {
    root.innerHTML='<div class="empty-state" role="status">Загружаем ответы…</div>';
    try {
      if(configured) {
        const admins=await api('/rest/v1/research_admins?select=user_id&limit=1',{token});
        if(!admins.length) {login('У этой учётной записи нет доступа к результатам.');return;}
        rows=[];let page=[];let offset=0;
        do {page=await api(`/rest/v1/research_responses?study_id=eq.${encodeURIComponent(config.studyId)}&select=*&order=received_at.desc,id.desc&limit=1000&offset=${offset}`,{token});rows.push(...page);offset+=1000;} while(page.length===1000);
      } else rows=storage.read(`${key}:responses`,[]);
      dashboard();
    } catch {login('Не удалось загрузить результаты. Проверь соединение и настройку доступа.');}
  }
  const avg=field=>rows.length?(rows.reduce((n,r)=>n+Number(r.answers[field]||0),0)/rows.length).toFixed(1):'—';
  function chart(field,title) {
    const counts=[1,2,3,4,5].map(n=>rows.filter(r=>Number(r.answers[field])===n).length);
    return `<section class="chart-card"><h3>${title}</h3><p class="muted small">1 — низкая оценка, 5 — высокая</p>${counts.map((n,i)=>`<div class="bar-row"><span>${i+1}</span><div class="bar-track"><div style="width:${rows.length?n/rows.length*100:0}%"></div></div><small>${n} · ${rows.length?Math.round(n/rows.length*100):0}%</small></div>`).join('')}</section>`;
  }
  function dashboard() {
    const interested=rows.filter(r=>r.answers.interest>=4).length;
    const times=rows.map(r=>Number(r.metrics.totalSeconds)||0).sort((a,b)=>a-b);
    const median=times.length?Math.round((times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2):0;
    root.innerHTML=`<div class="admin-heading"><div><span class="eyebrow">5 секунд — первое впечатление</span><h1>Что запомнилось игрокам</h1><span class="muted small">${esc(config.studyId)} · завершённые прохождения</span></div><div class="admin-actions"><button class="button button-secondary" id="refresh">Обновить</button><button class="button button-secondary" id="csv">Скачать CSV</button><button class="button" id="json">Скачать JSON</button>${configured?'<button class="text-button" id="logout">Выйти</button>':''}</div></div>${!configured?'<div class="notice-banner">Локальный режим: здесь только ответы из этого браузера и импортированных файлов. Для общего сбора подключи Supabase по инструкции README.</div>':''}<div class="stats-grid"><div class="stat"><b>${rows.length}</b><span>Завершённых тестов</span></div><div class="stat"><b>${rows.length?Math.round(interested/rows.length*100):0}%</b><span>Хотят попробовать · оценки 4–5</span></div><div class="stat"><b>${avg('clarity')} <small>/ 5</small></b><span>Средняя понятность</span></div><div class="stat"><b>${median?median+' с':'—'}</b><span>Медианное время прохождения</span></div></div><div class="charts-grid">${chart('interest','Хочется ли попробовать игру?')}${chart('clarity','Понятно ли, что делать в игре?')}</div><div class="admin-filter"><input type="search" id="search" placeholder="Поиск по текстам ответов" aria-label="Поиск по ответам">${!configured?'<label>Импорт JSON <input type="file" id="import" accept=".json,application/json" multiple></label>':''}<span class="muted small" id="count"></span></div><div class="table-wrap" id="responses"></div>`;
    document.querySelector('#refresh').onclick=load;
    document.querySelector('#json').onclick=()=>download('research-results.json',JSON.stringify(rows,null,2),'application/json');
    document.querySelector('#csv').onclick=()=>{
      const cell=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replace(/"/g,'""')+'"';
      const header=['ID','Дата','Время, сек',...Object.values(names)];
      const lines=rows.map(r=>[r.id,r.received_at||r.completed_at,r.metrics.totalSeconds,...Object.keys(names).map(k=>r.answers[k])].map(cell).join(';'));
      download('research-results.csv','\uFEFF'+[header.map(cell).join(';'),...lines].join('\r\n'),'text/csv;charset=utf-8');
    };
    if(configured) document.querySelector('#logout').onclick=()=>{token='';rows=[];login();};
    document.querySelector('#search').oninput=e=>table(e.target.value);
    const importer=document.querySelector('#import');
    if(importer) importer.onchange=async e=>{
      try {const result=[...rows];for(const file of e.target.files){const parsed=JSON.parse(await file.text());for(const r of Array.isArray(parsed)?parsed:[parsed]){if(!r.id||r.study_id!==config.studyId||!r.answers||!r.metrics||typeof r.answers.interest!=='number'||typeof r.answers.clarity!=='number')throw Error();if(!result.some(x=>x.id===r.id))result.push(r);}}storage.write(`${key}:responses`,result);rows=result;dashboard();}
      catch {alert('Не удалось импортировать файл. Выбери JSON с ответами этого исследования.');}
    };
    table('');
  }
  function table(query) {
    const filtered=rows.filter(r=>JSON.stringify(r.answers).toLowerCase().includes(query.toLowerCase()));
    document.querySelector('#count').textContent=`Показано ${filtered.length} из ${rows.length}`;
    document.querySelector('#responses').innerHTML=filtered.length?`<table><thead><tr><th>Участник / дата</th><th>О чём игра</th><th>Что запомнилось</th><th>Действия / аудитория</th><th>Оценки</th><th>Пожелания</th></tr></thead><tbody>${filtered.map(r=>`<tr><td><strong>${esc(r.id.slice(0,8))}</strong><br><span class="muted">${esc(new Date(r.received_at||r.completed_at).toLocaleString('ru-RU'))}</span><br>${esc(r.metrics.totalSeconds)} с<details><summary>Детали показа</summary><p>Просмотров: ${esc(r.metrics.videoAttempts)}<br>Прерываний: ${esc(r.metrics.interruptions)}<br>Видео досмотрено: ${r.metrics.videoCompleted?'да':'нет'}</p></details></td><td class="answer-cell">${esc(r.answers.about)}</td><td class="answer-cell">${esc(r.answers.remembered)}</td><td class="answer-cell"><strong>Действия:</strong> ${esc(r.answers.action)}<br><br><strong>Аудитория:</strong> ${esc(r.answers.audience)}</td><td>Интерес: ${esc(r.answers.interest)}/5<br>Понятность: ${esc(r.answers.clarity)}/5</td><td class="answer-cell">${esc(r.answers.improve)||'—'}</td></tr>`).join('')}</tbody></table>`:'<div class="empty-state">Пока нет ответов. После завершения теста они появятся здесь.</div>';
  }
  if(configured)login();else load();
})();
