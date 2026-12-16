'use strict';
(() => {
  const {config,escape:esc,api,download} = Research;
  const root=document.querySelector('#admin');
  let rows=[];
  const names={about:'О чём игра',remembered:'Что запомнилось',action:'Действия игрока',audience:'Для кого игра',interest:'Интерес',clarity:'Понятность'};
  function login(message='') {
    root.innerHTML=`<section class="panel admin-login"><span class="eyebrow">Только для организатора</span><h1>Результаты исследования</h1><p class="login-note">Введи пароль организатора из переменной ADMIN_PASSWORD в настройках сервера Render.</p><form id="login"><label for="password">Пароль</label><input id="password" type="password" autocomplete="current-password" required><p class="form-error" role="alert">${esc(message)}</p><button class="button">Войти</button></form></section>`;
    document.querySelector('#login').onsubmit=async e=>{
      e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;
      try {await api('/api/admin/login',{method:'POST',body:{password:document.querySelector('#password').value}});await load();}
      catch {login('Не удалось войти. Проверь пароль и подключение к серверу.');}
    };
  }
  async function load() {
    root.innerHTML='<div class="empty-state" role="status">Загружаем ответы…</div>';
    try {
      rows=[];let page=[];let offset=0;
      do {page=await api(`/api/admin/responses?offset=${offset}`);rows.push(...page);offset+=1000;} while(page.length===1000);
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
    root.innerHTML=`<div class="admin-heading"><div><span class="eyebrow">5 секунд — первое впечатление</span><h1>Что запомнилось игрокам</h1><span class="muted small">${esc(config.studyId)} · завершённые прохождения</span></div><div class="admin-actions"><button class="button button-secondary" id="refresh">Обновить</button><button class="button button-secondary" id="csv">Скачать CSV</button><button class="button" id="json">Скачать JSON</button><button class="text-button" id="logout">Выйти</button></div></div><div class="stats-grid"><div class="stat"><b>${rows.length}</b><span>Завершённых тестов</span></div><div class="stat"><b>${rows.length?Math.round(interested/rows.length*100):0}%</b><span>Хотят попробовать · оценки 4–5</span></div><div class="stat"><b>${avg('clarity')} <small>/ 5</small></b><span>Средняя понятность</span></div><div class="stat"><b>${median?median+' с':'—'}</b><span>Медианное время прохождения</span></div></div><div class="charts-grid">${chart('interest','Хочется ли попробовать игру?')}${chart('clarity','Понятно ли, что делать в игре?')}</div><div class="admin-filter"><input type="search" id="search" placeholder="Поиск по текстам ответов" aria-label="Поиск по ответам"><span class="muted small" id="count"></span></div><div class="table-wrap" id="responses"></div>`;
    document.querySelector('#refresh').onclick=load;
    document.querySelector('#json').onclick=()=>download('research-results.json',JSON.stringify(rows,null,2),'application/json');
    document.querySelector('#csv').onclick=()=>{
      const cell=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replace(/"/g,'""')+'"';
      const header=['ID','Дата','Время, сек',...Object.values(names)];
      const lines=rows.map(r=>[r.id,r.received_at||r.completed_at,r.metrics.totalSeconds,...Object.keys(names).map(k=>r.answers[k])].map(cell).join(';'));
      download('research-results.csv','\uFEFF'+[header.map(cell).join(';'),...lines].join('\r\n'),'text/csv;charset=utf-8');
    };
    document.querySelector('#logout').onclick=async()=>{await api('/api/admin/logout',{method:'POST',body:{}});rows=[];login();};
    document.querySelector('#search').oninput=e=>table(e.target.value);
    table('');
  }
  function table(query) {
    const filtered=rows.filter(r=>JSON.stringify(r.answers).toLowerCase().includes(query.toLowerCase()));
    document.querySelector('#count').textContent=`Показано ${filtered.length} из ${rows.length}`;
    document.querySelector('#responses').innerHTML=filtered.length?`<table><thead><tr><th>Участник / дата</th><th>О чём игра</th><th>Что запомнилось</th><th>Действия / аудитория</th><th>Оценки</th></tr></thead><tbody>${filtered.map(r=>`<tr><td><strong>${esc(r.id.slice(0,8))}</strong><br><span class="muted">${esc(new Date(r.received_at||r.completed_at).toLocaleString('ru-RU'))}</span><br>${esc(r.metrics.totalSeconds)} с<details><summary>Детали показа</summary><p>Просмотров: ${esc(r.metrics.videoAttempts)}<br>Прерываний: ${esc(r.metrics.interruptions)}<br>Видео досмотрено: ${r.metrics.videoCompleted?'да':'нет'}</p></details></td><td class="answer-cell">${esc(r.answers.about)}</td><td class="answer-cell">${esc(r.answers.remembered)}</td><td class="answer-cell"><strong>Действия:</strong> ${esc(r.answers.action)}<br><br><strong>Аудитория:</strong> ${esc(r.answers.audience)}</td><td>Интерес: ${esc(r.answers.interest)}/5<br>Понятность: ${esc(r.answers.clarity)}/5</td></tr>`).join('')}</tbody></table>`:'<div class="empty-state">Пока нет ответов. После завершения теста они появятся здесь.</div>';
  }
  load();
})();
