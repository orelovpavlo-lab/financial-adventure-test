'use strict';
window.Research = (() => {
  const config = window.RESEARCH_CONFIG;
  const configured = Boolean(config.supabaseUrl && config.supabaseKey);
  const storage = {
    read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
  };
  const key = `adventure:${config.studyId}`;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function api(path, {method = 'GET', body, token, headers = {}} = {}) {
    if (!configured) throw new Error('Хранилище не подключено');
    const response = await fetch(config.supabaseUrl.replace(/\/$/, '') + path, {
      method, headers: {apikey: config.supabaseKey, 'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {}), ...headers},
      ...(body === undefined ? {} : {body: JSON.stringify(body)}), signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.msg || data?.message || `Ошибка ${response.status}`);
    return data;
  }
  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], {type}));
    const a = Object.assign(document.createElement('a'), {href: url, download: name});
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return {config, configured, storage, key, escape, api, download};
})();
