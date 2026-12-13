/* un.print · Compania de agenți — PWA fără server.
   Datele (agenți, sarcini, conversații, cheia API) stau doar pe dispozitivul tău (localStorage).
   Agenții vorbesc direct cu API-ul Claude de la Anthropic. */
(function () {
  'use strict';

  const STORE_KEY = 'unprint.agents.v1';
  const API_URL = 'https://api.anthropic.com/v1/messages';
  const MODELS = [
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (recomandat)' },
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (rapid, ieftin)' },
    { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (cel mai capabil)' }
  ];
  const STATUSES = [
    { id: 'todo', label: 'De făcut' },
    { id: 'doing', label: 'În lucru' },
    { id: 'review', label: 'La aprobare' },
    { id: 'done', label: 'Gata' }
  ];

  // ---------- Stare ----------
  const clone = (o) => JSON.parse(JSON.stringify(o));
  function defaults() {
    return {
      teamVersion: window.TEAM_VERSION,
      settings: { apiKey: '', model: MODELS[0].id, maxTokens: 2048 },
      company: window.DEFAULT_COMPANY,
      departments: clone(window.DEFAULT_DEPARTMENTS),
      agents: clone(window.DEFAULT_AGENTS),
      tasks: [],
      chats: {},
      activity: []
    };
  }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaults();
      return migrate(Object.assign(defaults(), { teamVersion: 1 }, JSON.parse(raw)));
    } catch (e) { return defaults(); }
  }
  // Când echipa implicită se schimbă (TEAM_VERSION), o actualizăm păstrând
  // agenții și departamentele angajate de patron din aplicație.
  function migrate(st) {
    if ((st.teamVersion || 1) >= window.TEAM_VERSION) return st;
    const customAgents = st.agents.filter((a) => /^a[0-9a-z]{6,}$/.test(a.id));
    const customDepts = st.departments.filter((d) => /^d[0-9a-z]{6,}$/.test(d.id));
    st.departments = clone(window.DEFAULT_DEPARTMENTS).concat(customDepts);
    st.agents = clone(window.DEFAULT_AGENTS).concat(customAgents.map((a) =>
      st.departments.some((d) => d.id === a.dept) ? a : Object.assign(a, { dept: 'marketing' })));
    Object.keys(st.chats).forEach((id) => { if (!st.agents.some((a) => a.id === id)) delete st.chats[id]; });
    if (/completează-le tu în Setări/.test(st.company)) st.company = window.DEFAULT_COMPANY;
    st.teamVersion = window.TEAM_VERSION;
    st.activity.unshift({ text: 'Echipa a fost actualizată: toți agenții lucrează acum la tipografia un.print', ts: Date.now() });
    return st;
  }
  let S = load();
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); }
    catch (e) { toast('Nu am putut salva pe dispozitiv: ' + e.message); }
    updateBadge();
  }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const agentById = (id) => S.agents.find((a) => a.id === id);
  const deptName = (id) => (S.departments.find((d) => d.id === id) || {}).name || id;
  function log(text) {
    S.activity.unshift({ text, ts: Date.now() });
    S.activity = S.activity.slice(0, 50);
  }

  // ---------- Utilitare UI ----------
  const $view = document.getElementById('view');
  const $title = document.getElementById('title');
  const $back = document.getElementById('backBtn');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function md(text) {
    // Markdown minimal, după escape.
    let t = esc(text);
    const blocks = [];
    t = t.replace(/```[\w-]*\n?([\s\S]*?)```/g, (_, code) => { blocks.push(code); return '\u0000' + (blocks.length - 1) + '\u0000'; });
    t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/^### (.*)$/gm, '<h4>$1</h4>')
      .replace(/^## (.*)$/gm, '<h4>$1</h4>')
      .replace(/^# (.*)$/gm, '<h4>$1</h4>')
      .replace(/^[-•] (.*)$/gm, '<span class="li">• $1</span>')
      .replace(/\n/g, '<br>')
      .replace(/<\/span><br>/g, '</span>');
    t = t.replace(/\u0000(\d+)\u0000/g, (_, i) => '<pre><code>' + blocks[+i] + '</code></pre>');
    return t;
  }

  let toastTimer;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }
  function fmtTime(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString('ro-RO', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Copiat'); }
    catch (e) { toast('Nu am putut copia'); }
  }
  function updateBadge() {
    const n = S.tasks.filter((t) => t.status === 'review').length;
    const b = document.getElementById('approvalBadge');
    b.hidden = n === 0;
    b.textContent = n;
  }

  // ---------- API Claude ----------
  function systemFor(agent, extra) {
    return agent.prompt + '\n\n--- Memoria companiei ---\n' + S.company + (extra ? '\n\n' + extra : '');
  }
  async function callClaude(system, messages, maxTokens) {
    if (!S.settings.apiKey) throw new Error('Adaugă cheia API în Setări.');
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': S.settings.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: S.settings.model,
        max_tokens: maxTokens || +S.settings.maxTokens || 2048,
        system,
        messages
      })
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* ignorat */ }
    if (!res.ok) {
      const msg = (data && data.error && data.error.message) || ('HTTP ' + res.status);
      if (res.status === 401) throw new Error('Cheia API nu e validă (401).');
      throw new Error(msg);
    }
    return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  }

  function extractJSON(text) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('Directorul nu a răspuns în formatul cerut.');
    return JSON.parse(text.slice(start, end + 1));
  }

  // ---------- Logica companiei ----------
  async function planGoal(goal) {
    const director = S.agents.find((a) => a.isDirector) || S.agents[0];
    const team = S.agents.filter((a) => !a.isDirector)
      .map((a) => `- ${a.id}: ${a.name} (${deptName(a.dept)}) — ${a.role}`).join('\n');
    const system = systemFor(director, 'Echipa disponibilă (id: nume — rol):\n' + team);
    const user = `Obiectiv de la patron:\n${goal}\n\nRăspunde DOAR cu JSON valid, fără alt text, în forma:\n{"rezumat":"o frază","sarcini":[{"agent":"id_agent","titlu":"titlu scurt","brief":"ce trebuie livrat exact"}]}`;
    const text = await callClaude(system, [{ role: 'user', content: user }], 2048);
    const plan = extractJSON(text);
    const goalId = uid();
    const created = [];
    (plan.sarcini || []).forEach((s) => {
      const agent = agentById(s.agent);
      if (!agent) return;
      const t = { id: uid(), goalId, goal, agentId: agent.id, title: s.titlu || 'Sarcină', brief: s.brief || '', status: 'todo', result: '', history: [], created: Date.now(), updated: Date.now() };
      S.tasks.unshift(t);
      created.push(t);
    });
    if (!created.length) throw new Error('Directorul nu a creat nicio sarcină. Reformulează obiectivul.');
    log(`Directorul a creat ${created.length} sarcini: ${plan.rezumat || goal}`);
    save();
    return { plan, created };
  }

  const running = new Set();
  async function runTask(task, feedback) {
    const agent = agentById(task.agentId);
    if (!agent) throw new Error('Agentul acestei sarcini nu mai există.');
    if (running.has(task.id)) return;
    running.add(task.id);
    task.status = 'doing'; task.updated = Date.now(); save(); rerender();
    try {
      const messages = [{ role: 'user', content: `Sarcină: ${task.title}\nObiectivul general: ${task.goal}\n\nBrief:\n${task.brief}` }];
      if (feedback && task.result) {
        messages.push({ role: 'assistant', content: task.result });
        messages.push({ role: 'user', content: 'Patronul a cerut modificări:\n' + feedback + '\n\nLivrează varianta nouă completă.' });
        task.history.push({ result: task.result, feedback, ts: Date.now() });
      }
      task.result = await callClaude(systemFor(agent), messages);
      task.status = 'review';
      log(`${agent.name} a terminat „${task.title}" — așteaptă aprobarea`);
    } catch (e) {
      task.status = 'todo';
      task.error = e.message;
      toast(e.message);
    } finally {
      running.delete(task.id);
      task.updated = Date.now();
      save(); rerender();
    }
  }

  // ---------- Router ----------
  let route = { tab: 'birou', sub: null, id: null };
  function go(tab, sub, id) {
    route = { tab, sub: sub || null, id: id || null };
    document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    render();
    $view.scrollTop = 0; window.scrollTo(0, 0);
  }
  function rerender() {
    // Nu redesena cât timp scrii într-un câmp (agenții termină în fundal).
    const el = document.activeElement;
    if (el && /^(TEXTAREA|INPUT|SELECT)$/.test(el.tagName) && $view.contains(el)) return;
    render(true);
  }
  $back.addEventListener('click', () => {
    if (route.sub === 'edit' && route.id) go('echipa', 'chat', route.id);
    else if (route.sub === 'task') go(route.from || 'sarcini');
    else go(route.tab);
  });
  document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));

  function render(keepScroll) {
    const y = window.scrollY;
    $back.hidden = !route.sub;
    const views = { birou: vBirou, echipa: vEchipa, sarcini: vSarcini, aprobari: vAprobari, setari: vSetari };
    if (route.sub === 'chat') vChat(route.id);
    else if (route.sub === 'edit') vEdit(route.id);
    else if (route.sub === 'task') vTask(route.id);
    else views[route.tab]();
    if (keepScroll) window.scrollTo(0, y);
  }

  // ---------- Ecrane ----------
  function vBirou() {
    $title.textContent = 'Birou';
    const count = (s) => S.tasks.filter((t) => t.status === s).length;
    const review = S.tasks.filter((t) => t.status === 'review').slice(0, 3);
    $view.innerHTML = `
      ${!S.settings.apiKey ? `<div class="card warn">Pentru ca agenții să lucreze, adaugă cheia API Anthropic în <a href="#" data-go="setari">Setări</a>.</div>` : ''}
      <section class="card goal">
        <h2>Ce vrei să facă echipa?</h2>
        <textarea id="goalInput" rows="3" placeholder="Ex.: Lansăm hanoracele personalizate săptămâna asta — caption, ofertă pentru 20 buc și răspuns tip pentru DM."></textarea>
        <div class="row">
          <button class="btn primary" id="planBtn">Dă obiectivul Directorului</button>
        </div>
        <label class="check"><input type="checkbox" id="autoRun" checked> Pornește sarcinile imediat</label>
      </section>
      <section class="stats">
        ${STATUSES.map((s) => `<button class="stat s-${s.id}" data-go="${s.id === 'review' ? 'aprobari' : 'sarcini'}"><b>${count(s.id)}</b><span>${s.label}</span></button>`).join('')}
      </section>
      ${review.length ? `<section><h3 class="sec">Așteaptă aprobarea ta</h3>${review.map(taskCard).join('')}</section>` : ''}
      <section>
        <h3 class="sec">Activitate</h3>
        ${S.activity.length ? `<ul class="activity">${S.activity.slice(0, 10).map((a) => `<li><span>${esc(a.text)}</span><time>${fmtTime(a.ts)}</time></li>`).join('')}</ul>` : '<p class="muted">Încă nimic. Dă primul obiectiv Directorului.</p>'}
      </section>`;
    bindCommon();
    const btn = document.getElementById('planBtn');
    btn.addEventListener('click', async () => {
      const goal = document.getElementById('goalInput').value.trim();
      if (!goal) { toast('Scrie obiectivul'); return; }
      const auto = document.getElementById('autoRun').checked;
      btn.disabled = true; btn.textContent = 'Directorul planifică…';
      try {
        const { created } = await planGoal(goal);
        toast(`${created.length} sarcini create`);
        go('sarcini');
        if (auto) for (const t of created) runTask(t);
      } catch (e) {
        toast(e.message);
        btn.disabled = false; btn.textContent = 'Dă obiectivul Directorului';
      }
    });
  }

  function taskCard(t) {
    const a = agentById(t.agentId) || { name: '?', emoji: '•' };
    const busy = running.has(t.id);
    return `<article class="task s-${t.status}" data-task="${t.id}">
      <div class="task-top"><span class="who">${esc(a.emoji)} ${esc(a.name)}</span><span class="pill s-${t.status}">${busy ? 'Lucrează…' : STATUSES.find((s) => s.id === t.status).label}</span></div>
      <div class="task-title">${esc(t.title)}</div>
      ${t.error && t.status === 'todo' ? `<div class="err">${esc(t.error)}</div>` : ''}
    </article>`;
  }

  function vEchipa() {
    $title.textContent = 'Echipă';
    $view.innerHTML = `
      <button class="btn primary block" id="hireBtn">+ Angajează agent</button>
      ${S.departments.map((d) => {
        const list = S.agents.filter((a) => a.dept === d.id);
        if (!list.length) return '';
        return `<section><h3 class="sec">${esc(d.name)}</h3><div class="agents">${list.map((a) => `
          <button class="agent ${a.mvp ? 'mvp' : ''}" data-agent="${a.id}">
            <span class="emoji">${esc(a.emoji || '🤖')}</span>
            <span class="txt"><b>${esc(a.name)}</b><small>${esc(a.role)}</small></span>
          </button>`).join('')}</div></section>`;
      }).join('')}`;
    document.getElementById('hireBtn').addEventListener('click', () => go('echipa', 'edit', 'new'));
    $view.querySelectorAll('[data-agent]').forEach((el) => el.addEventListener('click', () => go('echipa', 'chat', el.dataset.agent)));
  }

  function vChat(id) {
    const a = agentById(id);
    if (!a) { go('echipa'); return; }
    $title.textContent = a.name;
    const msgs = S.chats[id] || [];
    $view.innerHTML = `
      <div class="chat-head">
        <span class="emoji big">${esc(a.emoji || '🤖')}</span>
        <div><b>${esc(a.name)}</b><small>${esc(deptName(a.dept))} · ${esc(a.role)}</small></div>
      </div>
      <div class="row wrap">
        <button class="btn small" id="editBtn">Editează</button>
        ${msgs.length ? '<button class="btn small ghost" id="clearBtn">Șterge conversația</button>' : ''}
      </div>
      <div class="msgs" id="msgs">
        ${msgs.length ? msgs.map((m, i) => `<div class="msg ${m.role}">${md(m.content)}${m.role === 'assistant' ? `<button class="copy" data-copy="${i}">Copiază</button>` : ''}</div>`).join('') : `<p class="muted">Scrie-i lui ${esc(a.name)} ce ai nevoie.</p>`}
      </div>
      <form class="composer" id="composer">
        <textarea id="chatInput" rows="2" placeholder="Mesaj…"></textarea>
        <button class="btn primary" type="submit">Trimite</button>
      </form>`;
    document.getElementById('editBtn').addEventListener('click', () => go('echipa', 'edit', id));
    const clear = document.getElementById('clearBtn');
    if (clear) clear.addEventListener('click', () => { if (confirm('Ștergi conversația?')) { delete S.chats[id]; save(); rerender(); } });
    $view.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copy(msgs[+b.dataset.copy].content)));
    const form = document.getElementById('composer');
    const input = document.getElementById('chatInput');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      const list = S.chats[id] = S.chats[id] || [];
      list.push({ role: 'user', content: text, ts: Date.now() });
      save(); rerender();
      const box = document.getElementById('msgs');
      box.insertAdjacentHTML('beforeend', '<div class="msg assistant typing">scrie…</div>');
      window.scrollTo(0, document.body.scrollHeight);
      try {
        const reply = await callClaude(systemFor(a), list.slice(-20).map((m) => ({ role: m.role, content: m.content })));
        list.push({ role: 'assistant', content: reply, ts: Date.now() });
      } catch (err) {
        list.pop();
        toast(err.message);
        save(); rerender();
        document.getElementById('chatInput').value = text;
        return;
      }
      save();
      if (route.sub === 'chat' && route.id === id) { rerender(); window.scrollTo(0, document.body.scrollHeight); }
    });
    window.scrollTo(0, document.body.scrollHeight);
  }

  function vEdit(id) {
    const isNew = id === 'new';
    const a = isNew ? { id: '', name: '', dept: 'marketing', emoji: '🤖', role: '', prompt: '' } : agentById(id);
    if (!a) { go('echipa'); return; }
    $title.textContent = isNew ? 'Angajează agent' : 'Editează agent';
    $view.innerHTML = `
      <form class="card form" id="agentForm">
        <label>Nume<input name="name" required value="${esc(a.name)}" placeholder="Ex.: Copywriter reclame"></label>
        <div class="grid2">
          <label>Emoji<input name="emoji" value="${esc(a.emoji)}" maxlength="4"></label>
          <label>Departament<select name="dept">${S.departments.map((d) => `<option value="${d.id}" ${d.id === a.dept ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}<option value="__new">+ Departament nou…</option></select></label>
        </div>
        <label>Rol (o frază, o vede și Directorul)<input name="role" required value="${esc(a.role)}"></label>
        <label>Instrucțiuni (ce face, reguli, format)<textarea name="prompt" rows="10" required>${esc(a.prompt)}</textarea></label>
        <label class="check"><input type="checkbox" name="mvp" ${a.mvp ? 'checked' : ''}> Marcat ca faza 1 (MVP)</label>
        <div class="row wrap">
          <button class="btn primary" type="submit">${isNew ? 'Angajează' : 'Salvează'}</button>
          ${!isNew && !a.isDirector ? '<button class="btn ghost danger" type="button" id="fireBtn">Concediază</button>' : ''}
        </div>
      </form>`;
    const form = document.getElementById('agentForm');
    form.dept.addEventListener('change', () => {
      if (form.dept.value !== '__new') return;
      const name = (prompt('Numele departamentului nou:') || '').trim();
      if (!name) { form.dept.value = a.dept; return; }
      const d = { id: 'd' + uid(), name };
      S.departments.push(d); save();
      form.dept.insertAdjacentHTML('afterbegin', `<option value="${d.id}">${esc(name)}</option>`);
      form.dept.value = d.id;
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const data = { name: f.get('name').trim(), emoji: f.get('emoji').trim() || '🤖', dept: f.get('dept'), role: f.get('role').trim(), prompt: f.get('prompt').trim(), mvp: !!f.get('mvp') };
      if (isNew) {
        const agent = Object.assign({ id: 'a' + uid() }, data);
        S.agents.push(agent);
        log(`Agent nou angajat: ${agent.name}`);
        save(); toast('Agent angajat'); go('echipa', 'chat', agent.id);
      } else {
        Object.assign(a, data);
        save(); toast('Salvat'); go('echipa', 'chat', a.id);
      }
    });
    const fire = document.getElementById('fireBtn');
    if (fire) fire.addEventListener('click', () => {
      if (!confirm(`Concediezi agentul ${a.name}? Conversația lui se șterge.`)) return;
      S.agents = S.agents.filter((x) => x.id !== a.id);
      delete S.chats[a.id];
      log(`Agent concediat: ${a.name}`);
      save(); go('echipa');
    });
  }

  function vSarcini() {
    $title.textContent = 'Sarcini';
    const todo = S.tasks.filter((t) => t.status === 'todo').length;
    $view.innerHTML = `
      <div class="row wrap">
        ${todo ? `<button class="btn primary small" id="runAll">Pornește toate (${todo})</button>` : ''}
        ${S.tasks.some((t) => t.status === 'done') ? '<button class="btn small ghost" id="clearDone">Arhivează „Gata"</button>' : ''}
      </div>
      <div class="kanban">
        ${STATUSES.map((s) => {
          const list = S.tasks.filter((t) => t.status === s.id);
          return `<div class="col"><h3 class="sec">${s.label} <span class="muted">${list.length}</span></h3>${list.map(taskCard).join('') || '<p class="muted small">—</p>'}</div>`;
        }).join('')}
      </div>`;
    bindCommon();
    const runAll = document.getElementById('runAll');
    if (runAll) runAll.addEventListener('click', () => S.tasks.filter((t) => t.status === 'todo').forEach((t) => runTask(t)));
    const clearDone = document.getElementById('clearDone');
    if (clearDone) clearDone.addEventListener('click', () => {
      if (!confirm('Scoți sarcinile terminate din panou?')) return;
      S.tasks = S.tasks.filter((t) => t.status !== 'done'); save(); rerender();
    });
  }

  function vTask(id) {
    const t = S.tasks.find((x) => x.id === id);
    if (!t) { go('sarcini'); return; }
    const a = agentById(t.agentId) || { name: '?', emoji: '•' };
    const busy = running.has(t.id);
    $title.textContent = 'Sarcină';
    $view.innerHTML = `
      <article class="card">
        <div class="task-top"><span class="who">${esc(a.emoji)} ${esc(a.name)}</span><span class="pill s-${t.status}">${busy ? 'Lucrează…' : STATUSES.find((s) => s.id === t.status).label}</span></div>
        <h2>${esc(t.title)}</h2>
        <p class="muted small">Obiectiv: ${esc(t.goal)}</p>
        <label>Brief<textarea id="brief" rows="4">${esc(t.brief)}</textarea></label>
        ${t.error && t.status === 'todo' ? `<div class="err">${esc(t.error)}</div>` : ''}
      </article>
      ${t.result ? `<article class="card result"><h3 class="sec">Rezultat</h3><div class="out">${md(t.result)}</div></article>` : ''}
      <div class="row wrap actions">
        ${t.status === 'todo' && !busy ? '<button class="btn primary" id="run">Pornește</button>' : ''}
        ${t.status === 'review' ? '<button class="btn primary" id="approve">Aprobă</button><button class="btn" id="redo">Refă</button>' : ''}
        ${t.result ? '<button class="btn ghost" id="copyRes">Copiază rezultatul</button>' : ''}
        ${t.status === 'done' ? '<button class="btn ghost" id="reopen">Redeschide</button>' : ''}
        <button class="btn ghost danger" id="del">Șterge</button>
      </div>
      ${t.history.length ? `<details class="card"><summary>Versiuni anterioare (${t.history.length})</summary>${t.history.map((h) => `<div class="hist"><p class="muted small">${fmtTime(h.ts)} · cerut: ${esc(h.feedback)}</p><div class="out">${md(h.result)}</div></div>`).join('')}</details>` : ''}`;
    const brief = document.getElementById('brief');
    brief.addEventListener('change', () => { t.brief = brief.value; t.updated = Date.now(); save(); });
    const on = (elId, fn) => { const el = document.getElementById(elId); if (el) el.addEventListener('click', fn); };
    on('run', () => { t.error = ''; runTask(t); });
    on('approve', () => approve(t));
    on('redo', () => redo(t));
    on('copyRes', () => copy(t.result));
    on('reopen', () => { t.status = 'review'; save(); rerender(); });
    on('del', () => { if (confirm('Ștergi sarcina?')) { S.tasks = S.tasks.filter((x) => x.id !== t.id); save(); go(route.from || 'sarcini'); } });
  }

  function approve(t) {
    t.status = 'done'; t.updated = Date.now();
    log(`Aprobat: „${t.title}"`);
    save(); toast('Aprobat'); rerender();
  }
  function redo(t) {
    const fb = (prompt('Ce trebuie schimbat?') || '').trim();
    if (!fb) return;
    runTask(t, fb);
  }

  function vAprobari() {
    $title.textContent = 'Aprobări';
    const list = S.tasks.filter((t) => t.status === 'review');
    $view.innerHTML = list.length ? list.map((t) => {
      const a = agentById(t.agentId) || { name: '?', emoji: '•' };
      return `<article class="card approval">
        <div class="task-top"><span class="who">${esc(a.emoji)} ${esc(a.name)}</span><time class="muted small">${fmtTime(t.updated)}</time></div>
        <h3>${esc(t.title)}</h3>
        <div class="out">${md(t.result)}</div>
        <div class="row wrap">
          <button class="btn primary" data-approve="${t.id}">Aprobă</button>
          <button class="btn" data-redo="${t.id}">Refă</button>
          <button class="btn ghost" data-copyres="${t.id}">Copiază</button>
        </div>
      </article>`;
    }).join('') : '<div class="empty"><b>Nimic de aprobat</b><p class="muted">Când un agent termină o sarcină, rezultatul apare aici. Nimic nu iese fără OK-ul tău.</p></div>';
    const find = (id) => S.tasks.find((t) => t.id === id);
    $view.querySelectorAll('[data-approve]').forEach((b) => b.addEventListener('click', () => approve(find(b.dataset.approve))));
    $view.querySelectorAll('[data-redo]').forEach((b) => b.addEventListener('click', () => redo(find(b.dataset.redo))));
    $view.querySelectorAll('[data-copyres]').forEach((b) => b.addEventListener('click', () => copy(find(b.dataset.copyres).result)));
  }

  function vSetari() {
    $title.textContent = 'Setări';
    $view.innerHTML = `
      <form class="card form" id="apiForm">
        <h3 class="sec">Conexiunea cu Claude</h3>
        <label>Cheie API Anthropic
          <input name="apiKey" type="password" autocomplete="off" value="${esc(S.settings.apiKey)}" placeholder="sk-ant-…">
        </label>
        <p class="muted small">Cheia se păstrează doar pe acest dispozitiv și se trimite doar la api.anthropic.com. O creezi în console.anthropic.com → API Keys.</p>
        <label>Model<select name="model">${MODELS.map((m) => `<option value="${m.id}" ${m.id === S.settings.model ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
        <label>Lungime maximă răspuns (tokeni)<input name="maxTokens" type="number" min="256" max="16000" step="256" value="${esc(S.settings.maxTokens)}"></label>
        <div class="row wrap">
          <button class="btn primary" type="submit">Salvează</button>
          <button class="btn" type="button" id="testBtn">Testează conexiunea</button>
        </div>
      </form>
      <form class="card form" id="companyForm">
        <h3 class="sec">Memoria companiei</h3>
        <p class="muted small">Toți agenții citesc textul ăsta: brand, prețuri, produse, termene. Completează prețurile ca Ofertantul să calculeze corect.</p>
        <textarea name="company" rows="12">${esc(S.company)}</textarea>
        <button class="btn primary" type="submit">Salvează memoria</button>
      </form>
      <section class="card form">
        <h3 class="sec">Date</h3>
        <p class="muted small">Exportul include agenții, sarcinile și conversațiile, fără cheia API.</p>
        <div class="row wrap">
          <button class="btn" id="exportBtn">Exportă copie</button>
          <label class="btn file">Importă copie<input type="file" id="importInput" accept="application/json" hidden></label>
          <button class="btn ghost danger" id="resetBtn">Resetează tot</button>
        </div>
      </section>
      <p class="muted small center">un.print · Compania de agenți · v1.1</p>`;
    const apiForm = document.getElementById('apiForm');
    apiForm.addEventListener('submit', (e) => {
      e.preventDefault();
      S.settings.apiKey = apiForm.apiKey.value.trim();
      S.settings.model = apiForm.model.value;
      S.settings.maxTokens = Math.max(256, Math.min(16000, +apiForm.maxTokens.value || 2048));
      save(); toast('Setări salvate');
    });
    document.getElementById('testBtn').addEventListener('click', async (e) => {
      S.settings.apiKey = apiForm.apiKey.value.trim();
      S.settings.model = apiForm.model.value;
      save();
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Se testează…';
      try {
        const r = await callClaude('Răspunde cu un singur cuvânt.', [{ role: 'user', content: 'Scrie: Funcționează' }], 20);
        toast('Conexiune OK: ' + r);
      } catch (err) { toast(err.message); }
      b.disabled = false; b.textContent = 'Testează conexiunea';
    });
    const companyForm = document.getElementById('companyForm');
    companyForm.addEventListener('submit', (e) => {
      e.preventDefault();
      S.company = companyForm.company.value; save(); toast('Memoria companiei salvată');
    });
    document.getElementById('exportBtn').addEventListener('click', () => {
      const data = clone(S); data.settings.apiKey = '';
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = 'unprint-agenti-' + new Date().toISOString().slice(0, 10) + '.json';
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    document.getElementById('importInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data.agents || !data.tasks) throw new Error('Fișierul nu e o copie validă.');
        const key = S.settings.apiKey;
        S = migrate(Object.assign(defaults(), { teamVersion: 1 }, data));
        S.settings.apiKey = key;
        save(); toast('Copie importată'); go('birou');
      } catch (err) { toast(err.message); }
    });
    document.getElementById('resetBtn').addEventListener('click', () => {
      if (!confirm('Ștergi tot (agenți modificați, sarcini, conversații, cheie)? Nu se poate anula.')) return;
      localStorage.removeItem(STORE_KEY); S = defaults(); save(); go('birou');
    });
  }

  function bindCommon() {
    $view.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); go(el.dataset.go); }));
    $view.querySelectorAll('[data-task]').forEach((el) => el.addEventListener('click', () => {
      const from = route.tab;
      go(route.tab, 'task', el.dataset.task);
      route.from = from;
    }));
  }

  // ---------- Pornire ----------
  // Sarcinile rămase „În lucru" după o închidere a aplicației revin la „De făcut".
  S.tasks.forEach((t) => { if (t.status === 'doing') t.status = 'todo'; });
  save();
  go('birou');

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
