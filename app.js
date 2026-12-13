/* un.print · Compania de agenți — PWA fără server.
   Datele (agenți, dosare, sarcini, conversații, cheia API) stau doar pe dispozitivul tău (localStorage).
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
  const EXAMPLES_IN_PROMPT = 3;
  const EXAMPLES_KEPT = 10;

  // ---------- Stare ----------
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function blankFile() {
    return { skills: [], lessons: [], examples: [], reviews: [], stats: { done: 0, firstTry: 0, redos: 0 }, probation: false, hiredAt: Date.now() };
  }
  function normalizeAgent(a) {
    const f = blankFile();
    Object.keys(f).forEach((k) => { if (a[k] == null) a[k] = f[k]; });
    a.stats = Object.assign({ done: 0, firstTry: 0, redos: 0 }, a.stats);
    return a;
  }
  function defaults() {
    return {
      teamVersion: window.TEAM_VERSION,
      settings: { apiKey: '', model: MODELS[0].id, maxTokens: 2048 },
      company: window.DEFAULT_COMPANY,
      departments: clone(window.DEFAULT_DEPARTMENTS),
      agents: clone(window.DEFAULT_AGENTS).map(normalizeAgent),
      tasks: [],
      chats: {},
      activity: [],
      flows: [],
      docs: clone(window.DEFAULT_DOCS || []).map((d) => Object.assign({ updated: Date.now() }, d)),
      teamReview: null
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
  // agenții, departamentele și dosarele create de patron.
  function migrate(st) {
    const from = st.teamVersion || 1;
    if (from < 2) {
      const customAgents = st.agents.filter((a) => /^a[0-9a-z]{6,}$/.test(a.id));
      const customDepts = st.departments.filter((d) => /^d[0-9a-z]{6,}$/.test(d.id));
      st.departments = clone(window.DEFAULT_DEPARTMENTS).concat(customDepts);
      st.agents = clone(window.DEFAULT_AGENTS).concat(customAgents.map((a) =>
        st.departments.some((d) => d.id === a.dept) ? a : Object.assign(a, { dept: 'marketing' })));
      Object.keys(st.chats).forEach((id) => { if (!st.agents.some((a) => a.id === id)) delete st.chats[id]; });
      if (/completează-le tu în Setări/.test(st.company)) st.company = window.DEFAULT_COMPANY;
      st.activity.unshift({ text: 'Echipa a fost actualizată: toți agenții lucrează acum la tipografia un.print', ts: Date.now() });
    }
    if (from < 3 && !st.agents.some((a) => a.isHR)) {
      const i = Math.max(0, st.agents.findIndex((a) => a.isDirector)) + 1;
      st.agents.splice(i, 0, clone(window.HR_AGENT));
      st.activity.unshift({ text: 'HR s-a alăturat echipei: angajează, dezvoltă și evaluează agenții', ts: Date.now() });
    }
    st.agents.forEach(normalizeAgent);
    st.teamVersion = window.TEAM_VERSION;
    return st;
  }
  let S = load();
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); }
    catch (e) { toast('Nu am putut salva pe dispozitiv: ' + e.message); }
    updateBadge();
  }

  const agentById = (id) => S.agents.find((a) => a.id === id);
  const hrAgent = () => S.agents.find((a) => a.isHR);
  const deptName = (id) => (S.departments.find((d) => d.id === id) || {}).name || id;
  function log(text) {
    S.activity.unshift({ text, ts: Date.now() });
    S.activity = S.activity.slice(0, 50);
  }
  function level(a) {
    const s = a.stats, rate = s.done ? s.firstTry / s.done : 0;
    if (s.done >= 30 && rate >= 0.8) return 'Senior';
    if (s.done >= 10 && rate >= 0.6) return 'Middle';
    return 'Junior';
  }
  const pct = (a) => (a.stats.done ? Math.round(100 * a.stats.firstTry / a.stats.done) + '%' : '—');

  // ---------- Utilitare UI ----------
  const $view = document.getElementById('view');
  const $title = document.getElementById('title');
  const $back = document.getElementById('backBtn');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function md(text) {
    let t = esc(text);
    const blocks = [];
    t = t.replace(/```[\w-]*\n?([\s\S]*?)```/g, (_, code) => { blocks.push(code); return '\u0000' + (blocks.length - 1) + '\u0000'; });
    t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/^#{1,3} (.*)$/gm, '<h4>$1</h4>')
      .replace(/^[-•] (.*)$/gm, '<span class="li">• $1</span>')
      .replace(/\n/g, '<br>')
      .replace(/<\/(span|h4)><br>/g, '</$1>');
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
  const pendingLessons = () => S.agents.reduce((n, a) => n + a.lessons.filter((l) => l.status === 'pending').length, 0);
  function updateBadge() {
    const n = S.tasks.filter((t) => t.status === 'review').length + pendingLessons() + S.flows.filter((f) => f.status === 'review').length;
    const live = document.getElementById('liveDot');
    if (live) live.hidden = !(running.size || runningFlows.size);
    const b = document.getElementById('approvalBadge');
    b.hidden = n === 0;
    b.textContent = n;
  }
  function busyButton(btn, label) {
    const old = btn.textContent;
    btn.disabled = true; btn.textContent = label;
    return () => { btn.disabled = false; btn.textContent = old; };
  }

  // ---------- API Claude ----------
  // Instrucțiunile unui angajat = fișa postului + skill-uri + lecții aprobate + exemple model + memoria companiei.
  function systemFor(agent, extra) {
    const parts = ['# Fișa postului: ' + agent.name + '\n' + agent.prompt];
    if (agent.skills.length) {
      parts.push('# Skill-urile tale\nFolosește skill-ul potrivit pentru fiecare cerere.\n\n' +
        agent.skills.map((s) => '## ' + s.name + '\n' + s.instructions).join('\n\n'));
    }
    const lessons = agent.lessons.filter((l) => l.status === 'approved');
    if (lessons.length) {
      parts.push('# Lecții de la patron (respectă-le întotdeauna)\n' + lessons.map((l) => '- ' + l.text).join('\n'));
    }
    const ex = agent.examples.slice(0, EXAMPLES_IN_PROMPT);
    if (ex.length) {
      parts.push('# Exemple de lucrări aprobate de patron (urmează stilul lor, nu le copia)\n' +
        ex.map((e) => '<exemplu>\nSarcina: ' + e.task + '\nRezultat:\n' + e.result.slice(0, 1500) + '\n</exemplu>').join('\n'));
    }
    parts.push('# Memoria companiei\n' + S.company);
    const docs = docsBlock(agent);
    if (docs) parts.push(docs);
    if (extra) parts.push(extra);
    return parts.join('\n\n');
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
      body: JSON.stringify({ model: S.settings.model, max_tokens: maxTokens || +S.settings.maxTokens || 2048, system, messages })
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* ignorat */ }
    if (!res.ok) {
      if (res.status === 401) throw new Error('Cheia API nu e validă (401).');
      throw new Error((data && data.error && data.error.message) || ('HTTP ' + res.status));
    }
    return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  }
  function extractJSON(text) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('Răspunsul nu a venit în formatul cerut. Încearcă din nou.');
    return JSON.parse(text.slice(start, end + 1));
  }
  async function askJSON(agent, instruction, shape, maxTokens) {
    const text = await callClaude(systemFor(agent), [{ role: 'user', content: instruction + '\n\nRăspunde DOAR cu JSON valid, fără alt text, în forma:\n' + shape }], maxTokens || 2048);
    return extractJSON(text);
  }
  const deptList = () => S.departments.map((d) => `- ${d.id}: ${d.name}`).join('\n');
  const teamList = () => S.agents.filter((a) => !a.isDirector)
    .map((a) => `- ${a.id}: ${a.name} (${deptName(a.dept)}) — ${a.role}`).join('\n');

  // ---------- Director: obiectiv → sarcini ----------
  async function planGoal(goal) {
    const director = S.agents.find((a) => a.isDirector) || S.agents[0];
    const plan = await askJSON(director,
      `Echipa disponibilă (id: nume — rol):\n${teamList()}\n\nObiectiv de la patron:\n${goal}`,
      '{"rezumat":"o frază","sarcini":[{"agent":"id_agent","titlu":"titlu scurt","brief":"ce trebuie livrat exact"}]}');
    const goalId = uid();
    const created = [];
    (plan.sarcini || []).forEach((s) => {
      const agent = agentById(s.agent);
      if (!agent) return;
      created.push(addTask({ goalId, goal, agentId: agent.id, title: s.titlu, brief: s.brief }));
    });
    if (!created.length) throw new Error('Directorul nu a creat nicio sarcină. Reformulează obiectivul.');
    log(`Directorul a creat ${created.length} sarcini: ${plan.rezumat || goal}`);
    save();
    return created;
  }
  function addTask(o) {
    const t = Object.assign({ id: uid(), goalId: uid(), goal: '', title: 'Sarcină', brief: '', status: 'todo', result: '', history: [], probation: false, created: Date.now(), updated: Date.now() }, o);
    S.tasks.unshift(t);
    return t;
  }

  const running = new Set();
  async function runTask(task, feedback) {
    const agent = agentById(task.agentId);
    if (!agent) { toast('Agentul acestei sarcini nu mai există.'); return; }
    if (running.has(task.id)) return;
    running.add(task.id);
    task.status = 'doing'; task.error = ''; task.updated = Date.now(); save(); rerender();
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

  function approve(t) {
    const a = agentById(t.agentId);
    t.status = 'done'; t.updated = Date.now();
    if (a) {
      a.stats.done++;
      if (!t.history.length) {
        a.stats.firstTry++;
        // Ce aprobi din prima devine exemplu model.
        a.examples.unshift({ id: uid(), task: t.title + (t.brief ? ' — ' + t.brief : ''), result: t.result, ts: Date.now() });
        a.examples = a.examples.slice(0, EXAMPLES_KEPT);
      }
      if (a.probation && !S.tasks.some((x) => x.agentId === a.id && x.probation && x.status !== 'done')) {
        log(`${a.name} a terminat perioada de probă — confirmă angajarea din dosar`);
      }
    }
    log(`Aprobat: „${t.title}"`);
    save(); toast('Aprobat'); rerender();
  }

  function redo(t) {
    const fb = (prompt('Ce trebuie schimbat?') || '').trim();
    if (!fb) return;
    const a = agentById(t.agentId);
    if (a) { a.stats.redos++; save(); learnFromFeedback(a, t, fb); }
    runTask(t, fb);
  }

  // HR transformă corectura într-o lecție generală, pe care o aprobi.
  async function learnFromFeedback(agent, task, feedback) {
    const hr = hrAgent();
    if (!hr) return;
    try {
      const r = await askJSON(hr,
        `Angajatul ${agent.name} (${agent.role}) a primit această corectură de la patron la sarcina „${task.title}":\n"${feedback}"\n\n` +
        `Lecțiile pe care le are deja:\n${agent.lessons.map((l) => '- ' + l.text).join('\n') || '(niciuna)'}\n\n` +
        'Dacă din corectură reiese o regulă generală, valabilă și pentru sarcinile viitoare, scrie-o ca o lecție scurtă (o propoziție, la imperativ). ' +
        'Dacă e doar o schimbare pentru sarcina asta sau lecția există deja, pune null.',
        '{"lectie":"text sau null"}', 300);
      const text = r && typeof r.lectie === 'string' ? r.lectie.trim() : '';
      if (!text || text.toLowerCase() === 'null') return;
      agent.lessons.push({ id: uid(), text, source: feedback, status: 'pending', ts: Date.now() });
      log(`HR propune o lecție pentru ${agent.name}: „${text}"`);
      save(); rerender();
    } catch (e) { /* lecția e un bonus: dacă nu merge, sarcina continuă */ }
  }

  // ---------- Router ----------
  let route = { tab: 'birou', sub: null, id: null };
  function go(tab, sub, id, extra) {
    route = Object.assign({ tab, sub: sub || null, id: id || null }, extra || {});
    document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    render();
    window.scrollTo(0, 0);
  }
  function rerender() {
    // Nu redesena cât timp scrii într-un câmp (agenții termină în fundal).
    const el = document.activeElement;
    if (el && /^(TEXTAREA|INPUT|SELECT)$/.test(el.tagName) && $view.contains(el)) { updateBadge(); return; }
    render(true);
  }
  $back.addEventListener('click', () => {
    if (route.sub === 'edit' && route.id !== 'new') go('echipa', 'dosar', route.id);
    else if (route.sub === 'task' && route.fromAgent) go('echipa', 'dosar', route.fromAgent);
    else if (route.sub === 'task') go(route.from || 'sarcini');
    else if (route.sub === 'skill') go('echipa', 'dosar', route.id);
    else if (route.sub === 'flow' || route.sub === 'newflow') go('fluxuri');
    else if (route.sub === 'doc') go('documente');
    else go(route.tab);
  });
  document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));

  function render(keepScroll) {
    const y = window.scrollY;
    $back.hidden = !route.sub;
    const subs = { chat: vChat, dosar: vDosar, edit: vEdit, task: vTask, hire: vHire, skill: vSkill, flow: vFlow, newflow: vNewFlow, doc: vDoc };
    const tabs = { birou: vBirou, sediu: vSediu, documente: vDocs, fluxuri: vFluxuri, echipa: vEchipa, sarcini: vSarcini, aprobari: vAprobari, setari: vSetari };
    if (route.sub) subs[route.sub](route.id); else tabs[route.tab]();
    if (keepScroll) window.scrollTo(0, y);
  }

  // ---------- Birou ----------
  function vBirou() {
    $title.textContent = 'Birou';
    const count = (s) => S.tasks.filter((t) => t.status === s).length;
    const review = S.tasks.filter((t) => t.status === 'review').slice(0, 3);
    $view.innerHTML = `
      ${!S.settings.apiKey ? `<div class="card warn">Pentru ca agenții să lucreze, adaugă cheia API Anthropic în <a href="#" data-go="setari">Setări</a>.</div>` : ''}
      ${hero('Bun venit la un.print', 'Echipa de agenți a tipografiei: dai obiectivul, ei își predau lucrul, tu aprobi.')}
      ${S.flows.some((f) => f.status !== 'done') ? `<section><h3 class="sec">Fluxuri în derulare</h3>${S.flows.filter((f) => f.status !== 'done').slice(0, 3).map(flowCard).join('')}</section>` : ''}
      <section class="card goal">
        <h2>Ce vrei să facă echipa?</h2>
        <textarea id="goalInput" rows="3" placeholder="Ex.: Lansăm hanoracele personalizate săptămâna asta — caption, ofertă pentru 20 buc și răspuns tip pentru DM."></textarea>
        <div class="row wrap"><button class="btn primary" id="planBtn">Sarcini separate</button><button class="btn" id="flowBtn">Flux între departamente</button></div>
        <label class="check"><input type="checkbox" id="autoRun" checked> Pornește sarcinile imediat</label>
      </section>
      <section class="stats">
        ${STATUSES.map((s) => `<button class="stat s-${s.id}" data-go="${s.id === 'review' ? 'aprobari' : 'sarcini'}"><b>${count(s.id)}</b><span>${s.label}</span></button>`).join('')}
      </section>
      ${pendingLessons() ? `<div class="card info">HR are <b>${pendingLessons()}</b> lecții noi pentru angajați. <a href="#" data-go="aprobari">Vezi la Aprobări</a></div>` : ''}
      ${review.length ? `<section><h3 class="sec">Așteaptă aprobarea ta</h3>${review.map(taskCard).join('')}</section>` : ''}
      <section>
        <h3 class="sec">Activitate</h3>
        ${S.activity.length ? `<ul class="activity">${S.activity.slice(0, 10).map((a) => `<li><span>${esc(a.text)}</span><time>${fmtTime(a.ts)}</time></li>`).join('')}</ul>` : '<p class="muted">Încă nimic. Dă primul obiectiv Directorului.</p>'}
      </section>`;
    bindCommon();
    $view.querySelectorAll('[data-flow]').forEach((el) => el.addEventListener('click', () => go('fluxuri', 'flow', el.dataset.flow)));
    document.getElementById('flowBtn').addEventListener('click', () => {
      flowDraft = { tpl: 'liber', title: '', brief: document.getElementById('goalInput').value.trim() };
      go('fluxuri', 'newflow');
    });
    const btn = document.getElementById('planBtn');
    btn.addEventListener('click', async () => {
      const goal = document.getElementById('goalInput').value.trim();
      if (!goal) { toast('Scrie obiectivul'); return; }
      const auto = document.getElementById('autoRun').checked;
      const done = busyButton(btn, 'Directorul planifică…');
      try {
        const created = await planGoal(goal);
        toast(`${created.length} sarcini create`);
        go('sarcini');
        if (auto) created.forEach((t) => runTask(t));
      } catch (e) { toast(e.message); done(); }
    });
  }

  function taskCard(t) {
    const a = agentById(t.agentId) || { name: '?', emoji: '•' };
    const busy = running.has(t.id);
    return `<article class="task s-${t.status}" data-task="${t.id}">
      <div class="task-top"><span class="who">${esc(a.emoji)} ${esc(a.name)}${t.probation ? ' <i class="tag">test</i>' : ''}</span><span class="pill s-${t.status}">${busy ? 'Lucrează…' : STATUSES.find((s) => s.id === t.status).label}</span></div>
      <div class="task-title">${esc(t.title)}</div>
      ${t.error && t.status === 'todo' ? `<div class="err">${esc(t.error)}</div>` : ''}
    </article>`;
  }

  // ---------- Echipă ----------
  function vEchipa() {
    $title.textContent = 'Echipă';
    $view.innerHTML = `
      <div class="row wrap top0">
        <button class="btn primary grow" id="hireBtn">+ Angajează prin HR</button>
        <button class="btn" id="teamReviewBtn">Evaluarea echipei</button>
      </div>
      ${S.teamReview ? `<details class="card review"><summary>Evaluarea HR · ${fmtTime(S.teamReview.ts)}</summary><div class="out">${md(S.teamReview.text)}</div></details>` : ''}
      ${S.departments.map((d) => {
        const list = S.agents.filter((a) => a.dept === d.id);
        if (!list.length) return '';
        return `<section><h3 class="sec">${esc(d.name)}</h3><div class="agents">${list.map(agentRow).join('')}</div></section>`;
      }).join('')}
      <p class="center"><a href="#" id="manualHire" class="small">Angajare manuală (scrii tu fișa postului)</a></p>`;
    document.getElementById('hireBtn').addEventListener('click', () => go('echipa', 'hire'));
    document.getElementById('manualHire').addEventListener('click', (e) => { e.preventDefault(); go('echipa', 'edit', 'new'); });
    document.getElementById('teamReviewBtn').addEventListener('click', (e) => teamReview(e.currentTarget));
    $view.querySelectorAll('[data-agent]').forEach((el) => el.addEventListener('click', () => go('echipa', 'chat', el.dataset.agent)));
  }
  function agentRow(a) {
    const lead = a.isDirector || a.isHR;
    return `<button class="agent ${a.mvp ? 'mvp' : ''}" data-agent="${a.id}">
      <span class="emoji">${esc(a.emoji || '🤖')}</span>
      <span class="txt"><b>${esc(a.name)}</b><small>${esc(a.role)}</small>
        ${lead ? '' : `<span class="meta">${a.probation ? '<i class="tag warn">Probă</i>' : `<i class="tag">${level(a)}</i>`} <i class="tag ghost">${a.skills.length} skill-uri · ${a.lessons.filter((l) => l.status === 'approved').length} lecții</i></span>`}
      </span>
    </button>`;
  }

  async function teamReview(btn) {
    const hr = hrAgent();
    if (!hr) { toast('Angajează întâi un HR.'); return; }
    const done = busyButton(btn, 'HR evaluează…');
    try {
      const rows = S.agents.filter((a) => !a.isDirector && !a.isHR).map((a) =>
        `- ${a.name} (${deptName(a.dept)}): ${a.stats.done} sarcini aprobate, ${pct(a)} din prima, ${a.stats.redos} refaceri, ${a.skills.length} skill-uri, ${a.lessons.filter((l) => l.status === 'approved').length} lecții, nivel ${level(a)}${a.probation ? ', în probă' : ''}`).join('\n');
      const open = S.tasks.filter((t) => t.status !== 'done').map((t) => `- ${(agentById(t.agentId) || {}).name}: ${t.title} (${t.status})`).join('\n') || '(niciuna)';
      S.teamReview = { text: await callClaude(systemFor(hr), [{ role: 'user', content:
        `Fă evaluarea echipei.\n\nAngajați:\n${rows}\n\nSarcini deschise:\n${open}\n\n` +
        'Scrie scurt: 1) cine merge bine, 2) cine are nevoie de skill-uri sau lecții noi și ce anume, 3) unde se adună munca și dacă e nevoie de un angajat nou, 4) agenți care se suprapun. Fără introducere.' }]), ts: Date.now() };
      log('HR a făcut evaluarea echipei');
      save(); rerender();
    } catch (e) { toast(e.message); done(); }
  }

  // ---------- Angajare prin HR ----------
  let hireDraft = null; // { need, questions, answers, offer }
  function vHire() {
    $title.textContent = 'Post vacant';
    const d = hireDraft || (hireDraft = { need: '', questions: null, answers: [], offer: null });
    if (d.offer) return vHireOffer(d);
    $view.innerHTML = `
      <section class="card">
        <h2>🤝 De cine ai nevoie?</h2>
        <p class="muted small">Scrie ca unui om de la HR: ce post, ce să facă, ce te deranjează acum.</p>
        <textarea id="need" rows="3" placeholder="Ex.: Am nevoie de un SMM care să se ocupe de Instagram și TikTok pentru un.print.">${esc(d.need)}</textarea>
        ${d.questions ? '' : `<div class="row wrap"><button class="btn primary" id="askBtn">Trimite la HR</button></div>`}
      </section>
      ${d.questions ? `
      <form class="card form" id="answersForm">
        <h3 class="sec">Întrebările HR</h3>
        ${d.questions.map((q, i) => `<label>${esc(q)}<textarea name="a${i}" rows="2">${esc(d.answers[i] || '')}</textarea></label>`).join('')}
        <p class="muted small">Poți lăsa goale întrebările la care nu știi răspunsul.</p>
        <div class="row wrap">
          <button class="btn primary" type="submit">HR scrie fișa postului</button>
          <button class="btn ghost" type="button" id="restart">De la capăt</button>
        </div>
      </form>` : ''}`;
    const need = document.getElementById('need');
    need.addEventListener('input', () => { d.need = need.value; });
    const askBtn = document.getElementById('askBtn');
    if (askBtn) askBtn.addEventListener('click', async () => {
      d.need = need.value.trim();
      if (!d.need) { toast('Scrie de cine ai nevoie'); return; }
      const done = busyButton(askBtn, 'HR se gândește…');
      try {
        const r = await askJSON(hrAgent(),
          `Patronul vrea să angajeze: "${d.need}"\n\nEchipa actuală:\n${teamList()}\n\n` +
          'Pune 3–4 întrebări scurte, practice, ca să scrii o fișă a postului bună (ce face concret, cât de des, ton, ce nu are voie). ' +
          'Dacă cineva din echipă face deja asta, spune-o într-o întrebare.',
          '{"intrebari":["...","..."]}', 600);
        d.questions = (r.intrebari || []).slice(0, 5);
        if (!d.questions.length) d.questions = ['Ce trebuie să facă concret în fiecare săptămână?'];
        render();
      } catch (e) { toast(e.message); done(); }
    });
    const form = document.getElementById('answersForm');
    if (form) {
      form.addEventListener('input', () => { d.answers = d.questions.map((_, i) => form['a' + i].value); });
      document.getElementById('restart').addEventListener('click', () => { hireDraft = null; render(); });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        d.answers = d.questions.map((_, i) => form['a' + i].value.trim());
        const done = busyButton(form.querySelector('[type=submit]'), 'HR scrie fișa…');
        try {
          const qa = d.questions.map((q, i) => `Î: ${q}\nR: ${d.answers[i] || '(fără răspuns, decide tu rezonabil)'}`).join('\n\n');
          d.offer = await askJSON(hrAgent(),
            `Patronul vrea să angajeze: "${d.need}"\n\n${qa}\n\nDepartamente existente (id: nume):\n${deptList()}\n\n` +
            'Scrie oferta de angajare. "fisa" sunt instrucțiunile complete pe care agentul le va urma (rol, responsabilități, reguli, format de livrare, ce să nu facă), la persoana a doua. ' +
            'Dă-i 2–4 skill-uri de start, fiecare cu instrucțiuni concrete. Adaugă 2–3 sarcini de test pentru perioada de probă, realiste pentru un.print. ' +
            'Pentru departament folosește un id existent sau scrie numele unui departament nou.',
            '{"nume":"...","emoji":"un emoji","departament":"id sau nume nou","rol":"o frază","fisa":"...","skilluri":[{"nume":"...","instructiuni":"..."}],"sarcini_test":[{"titlu":"...","brief":"..."}]}', 4000);
          render();
        } catch (err) { toast(err.message); done(); }
      });
    }
  }

  function vHireOffer(d) {
    const o = d.offer;
    const deptKnown = S.departments.some((x) => x.id === o.departament);
    $title.textContent = 'Oferta de angajare';
    $view.innerHTML = `
      <form class="card form" id="offerForm">
        <p class="muted small">HR a scris fișa postului. Verific-o, schimbă ce vrei și angajează.</p>
        <div class="grid2">
          <label>Emoji<input name="emoji" value="${esc(o.emoji || '🤖')}" maxlength="4"></label>
          <label>Nume<input name="name" required value="${esc(o.nume)}"></label>
        </div>
        <label>Departament<select name="dept">
          ${S.departments.map((x) => `<option value="${x.id}" ${x.id === o.departament ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
          ${!deptKnown && o.departament ? `<option value="__new" selected>+ ${esc(o.departament)} (nou)</option>` : ''}
        </select></label>
        <label>Rol<input name="role" required value="${esc(o.rol)}"></label>
        <label>Fișa postului<textarea name="prompt" rows="10" required>${esc(o.fisa)}</textarea></label>
        <h3 class="sec">Skill-uri de start</h3>
        ${(o.skilluri || []).map((s, i) => `<label class="skill-pick"><span><input type="checkbox" name="s${i}" checked> <b>${esc(s.nume)}</b></span><small class="muted">${esc(s.instructiuni)}</small></label>`).join('') || '<p class="muted small">—</p>'}
        <h3 class="sec">Perioada de probă</h3>
        ${(o.sarcini_test || []).map((t, i) => `<label class="skill-pick"><span><input type="checkbox" name="t${i}" checked> <b>${esc(t.titlu)}</b></span><small class="muted">${esc(t.brief)}</small></label>`).join('') || '<p class="muted small">—</p>'}
        <label class="check"><input type="checkbox" name="runTests" checked> Pornește sarcinile de test imediat</label>
        <div class="row wrap">
          <button class="btn primary" type="submit">Angajează</button>
          <button class="btn ghost" type="button" id="backQ">Înapoi la întrebări</button>
        </div>
      </form>`;
    document.getElementById('backQ').addEventListener('click', () => { d.offer = null; render(); });
    const form = document.getElementById('offerForm');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      let dept = form.dept.value;
      if (dept === '__new') {
        const nd = { id: 'd' + uid(), name: o.departament };
        S.departments.push(nd); dept = nd.id;
      }
      const agent = normalizeAgent({
        id: 'a' + uid(), name: form.name.value.trim(), emoji: form.emoji.value.trim() || '🤖', dept,
        role: form.role.value.trim(), prompt: form.prompt.value.trim(), probation: true
      });
      agent.skills = (o.skilluri || []).filter((_, i) => form['s' + i] && form['s' + i].checked)
        .map((s) => ({ id: uid(), name: s.nume, instructions: s.instructiuni, ts: Date.now() }));
      S.agents.push(agent);
      const tests = (o.sarcini_test || []).filter((_, i) => form['t' + i] && form['t' + i].checked)
        .map((t) => addTask({ goal: 'Perioada de probă: ' + agent.name, agentId: agent.id, title: t.titlu, brief: t.brief, probation: true }));
      if (!tests.length) agent.probation = false;
      log(`HR l-a angajat pe ${agent.name} (${deptName(dept)})${tests.length ? ` — ${tests.length} sarcini de probă` : ''}`);
      save();
      hireDraft = null;
      toast(`${agent.name} a fost angajat`);
      if (form.runTests.checked) tests.forEach((t) => runTask(t));
      go('echipa', 'dosar', agent.id);
    });
  }

  // ---------- Agent: chat și dosar ----------
  function agentHead(a, active) {
    return `<div class="chat-head">
        <span class="emoji big">${esc(a.emoji || '🤖')}</span>
        <div><b>${esc(a.name)}</b><small>${esc(deptName(a.dept))} · ${esc(a.role)}</small></div>
      </div>
      <div class="seg">
        <button data-seg="chat" class="${active === 'chat' ? 'on' : ''}">Chat</button>
        <button data-seg="dosar" class="${active === 'dosar' ? 'on' : ''}">Dosar</button>
      </div>`;
  }
  function bindHead(a) {
    $view.querySelectorAll('[data-seg]').forEach((b) => b.addEventListener('click', () => go('echipa', b.dataset.seg, a.id)));
  }

  function vChat(id) {
    const a = agentById(id);
    if (!a) { go('echipa'); return; }
    $title.textContent = a.name;
    const msgs = S.chats[id] || [];
    $view.innerHTML = `
      ${agentHead(a, 'chat')}
      <div class="msgs" id="msgs">
        ${msgs.length ? msgs.map((m, i) => `<div class="msg ${m.role}">${md(m.content)}${m.role === 'assistant' ? `<span class="msg-actions"><button data-copy="${i}">Copiază</button><button data-example="${i}">⭐ Exemplu model</button></span>` : ''}</div>`).join('') : `<p class="muted">Scrie-i lui ${esc(a.name)} ce ai nevoie.</p>`}
        ${msgs.length ? '<button class="btn small ghost" id="clearBtn">Șterge conversația</button>' : ''}
      </div>
      <form class="composer" id="composer">
        <textarea id="chatInput" rows="2" placeholder="Mesaj…"></textarea>
        <button class="btn primary" type="submit">Trimite</button>
      </form>`;
    bindHead(a);
    const clear = document.getElementById('clearBtn');
    if (clear) clear.addEventListener('click', () => { if (confirm('Ștergi conversația?')) { delete S.chats[id]; save(); rerender(); } });
    $view.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copy(msgs[+b.dataset.copy].content)));
    $view.querySelectorAll('[data-example]').forEach((b) => b.addEventListener('click', () => {
      const i = +b.dataset.example;
      const ask = msgs.slice(0, i).reverse().find((m) => m.role === 'user');
      a.examples.unshift({ id: uid(), task: ask ? ask.content.slice(0, 300) : 'Din chat', result: msgs[i].content, ts: Date.now() });
      a.examples = a.examples.slice(0, EXAMPLES_KEPT);
      save(); toast('Salvat ca exemplu model');
    }));
    const form = document.getElementById('composer');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('chatInput');
      const text = input.value.trim();
      if (!text) return;
      const list = S.chats[id] = S.chats[id] || [];
      list.push({ role: 'user', content: text, ts: Date.now() });
      input.value = ''; input.blur();
      save(); rerender();
      document.getElementById('msgs').insertAdjacentHTML('beforeend', '<div class="msg assistant typing">scrie…</div>');
      window.scrollTo(0, document.body.scrollHeight);
      try {
        const reply = await callClaude(systemFor(a), list.slice(-20).map((m) => ({ role: m.role, content: m.content })));
        list.push({ role: 'assistant', content: reply, ts: Date.now() });
        save();
      } catch (err) {
        list.pop(); save(); toast(err.message);
      }
      if (route.sub === 'chat' && route.id === id) { rerender(); window.scrollTo(0, document.body.scrollHeight); }
    });
    window.scrollTo(0, document.body.scrollHeight);
  }

  function vDosar(id) {
    const a = agentById(id);
    if (!a) { go('echipa'); return; }
    $title.textContent = a.name;
    const lead = a.isDirector || a.isHR;
    const tests = S.tasks.filter((t) => t.agentId === a.id && t.probation);
    const testsLeft = tests.filter((t) => t.status !== 'done').length;
    const pending = a.lessons.filter((l) => l.status === 'pending');
    const approved = a.lessons.filter((l) => l.status === 'approved');
    const lastReview = a.reviews[0];
    $view.innerHTML = `
      ${agentHead(a, 'dosar')}
      ${lead ? '' : `
      <section class="card">
        <div class="kpis">
          <div><b>${a.probation ? 'Probă' : level(a)}</b><span>nivel</span></div>
          <div><b>${a.stats.done}</b><span>aprobate</span></div>
          <div><b>${pct(a)}</b><span>din prima</span></div>
          <div><b>${a.stats.redos}</b><span>refaceri</span></div>
        </div>
        <p class="muted small">Junior → Middle la 10 sarcini aprobate și 60% din prima → Senior la 30 și 80%. Angajat ${fmtTime(a.hiredAt)}.</p>
      </section>`}
      ${a.probation ? `
      <section class="card warn">
        <b>Perioada de probă</b>
        <p class="small">${tests.length ? `${tests.length - testsLeft} din ${tests.length} sarcini de test aprobate.` : 'Nu are sarcini de test.'}</p>
        ${tests.map(taskCard).join('')}
        <div class="row wrap">
          <button class="btn primary" id="confirmHire" ${testsLeft ? 'disabled' : ''}>Confirmă angajarea</button>
          <button class="btn ghost danger" id="fireBtn2">Nu trece proba</button>
        </div>
      </section>` : ''}

      <section class="card">
        <div class="sec-row"><h3 class="sec">Skill-uri (${a.skills.length})</h3><button class="btn small" id="addSkill">+ Skill nou</button></div>
        ${a.skills.length ? a.skills.map((s) => `<details class="item"><summary>${esc(s.name)}</summary><div class="out small">${md(s.instructions)}</div>
          <div class="row"><button class="btn small" data-editskill="${s.id}">Editează</button><button class="btn small ghost danger" data-delskill="${s.id}">Șterge</button></div></details>`).join('')
          : '<p class="muted small">Niciun skill încă. Apasă „+ Skill nou" și spune ce vrei să învețe.</p>'}
      </section>

      <section class="card">
        <div class="sec-row"><h3 class="sec">Lecții (${approved.length})</h3><button class="btn small" id="addLesson">+ Lecție</button></div>
        ${pending.map((l) => lessonRow(l, true)).join('')}
        ${approved.map((l) => lessonRow(l, false)).join('') || (pending.length ? '' : '<p class="muted small">Când apeși „Refă" cu o corectură, HR propune aici o lecție pe care angajatul o ține minte.</p>')}
      </section>

      <section class="card">
        <h3 class="sec">Exemple model (${a.examples.length})</h3>
        ${a.examples.length ? a.examples.map((e, i) => `<details class="item"><summary>${i < EXAMPLES_IN_PROMPT ? '★ ' : ''}${esc(e.task.slice(0, 80))}</summary><div class="out small">${md(e.result)}</div>
          <div class="row"><button class="btn small ghost danger" data-delex="${e.id}">Scoate</button></div></details>`).join('') + `<p class="muted small">Cele cu ★ (ultimele ${EXAMPLES_IN_PROMPT}) le folosește ca model.</p>`
          : '<p class="muted small">Lucrările aprobate din prima (și mesajele marcate cu ⭐ în chat) devin exemple pe care le imită.</p>'}
      </section>

      ${lead ? '' : `
      <section class="card">
        <div class="sec-row"><h3 class="sec">Evaluare HR</h3><button class="btn small" id="reviewBtn">Cere evaluare</button></div>
        ${lastReview ? `<p class="muted small">${fmtTime(lastReview.ts)}</p><div class="out small">${md(lastReview.text)}</div>` : '<p class="muted small">HR se uită la statistici, corecturi și lecții și îți spune ce să-i îmbunătățești.</p>'}
      </section>`}

      <div class="row wrap">
        <button class="btn" id="editBtn">Editează fișa postului</button>
        ${lead ? '' : '<button class="btn ghost danger" id="fireBtn">Concediază</button>'}
      </div>`;
    bindHead(a);
    bindCommon();
    const on = (elId, fn) => { const el = document.getElementById(elId); if (el) el.addEventListener('click', fn); };
    on('editBtn', () => go('echipa', 'edit', a.id));
    on('fireBtn', () => fire(a));
    on('fireBtn2', () => fire(a));
    on('confirmHire', () => { a.probation = false; log(`${a.name} a trecut proba și e angajat definitiv`); save(); toast('Angajare confirmată'); rerender(); });
    on('addSkill', () => go('echipa', 'skill', a.id, { skillId: null }));
    on('addLesson', () => {
      const t = (prompt('Lecția (o regulă pe care s-o respecte mereu):') || '').trim();
      if (!t) return;
      a.lessons.push({ id: uid(), text: t, source: 'scrisă de patron', status: 'approved', ts: Date.now() });
      save(); rerender();
    });
    on('reviewBtn', (e) => reviewAgent(a, e.currentTarget));
    $view.querySelectorAll('[data-editskill]').forEach((b) => b.addEventListener('click', () => go('echipa', 'skill', a.id, { skillId: b.dataset.editskill })));
    $view.querySelectorAll('[data-delskill]').forEach((b) => b.addEventListener('click', () => {
      if (!confirm('Ștergi skill-ul?')) return;
      a.skills = a.skills.filter((s) => s.id !== b.dataset.delskill); save(); rerender();
    }));
    $view.querySelectorAll('[data-delex]').forEach((b) => b.addEventListener('click', () => {
      a.examples = a.examples.filter((x) => x.id !== b.dataset.delex); save(); rerender();
    }));
    bindLessons();
  }

  function lessonRow(l, pending) {
    return `<div class="lesson ${pending ? 'pending' : ''}">
      <span>${pending ? '<i class="tag warn">propusă de HR</i> ' : ''}${esc(l.text)}${pending && l.source ? `<small class="muted">din corectura: „${esc(l.source)}"</small>` : ''}</span>
      <span class="lesson-actions">${pending ? `<button class="btn small primary" data-lok="${l.id}">Aprobă</button><button class="btn small ghost" data-lno="${l.id}">Respinge</button>` : `<button class="btn small ghost" data-lno="${l.id}" aria-label="Șterge lecția">✕</button>`}</span>
    </div>`;
  }
  function findLesson(id) {
    for (const a of S.agents) { const l = a.lessons.find((x) => x.id === id); if (l) return { a, l }; }
    return null;
  }
  function bindLessons() {
    $view.querySelectorAll('[data-lok]').forEach((b) => b.addEventListener('click', () => {
      const r = findLesson(b.dataset.lok); if (!r) return;
      r.l.status = 'approved'; log(`${r.a.name} a învățat: „${r.l.text}"`); save(); toast('Lecție învățată'); rerender();
    }));
    $view.querySelectorAll('[data-lno]').forEach((b) => b.addEventListener('click', () => {
      const r = findLesson(b.dataset.lno); if (!r) return;
      r.a.lessons = r.a.lessons.filter((x) => x.id !== r.l.id); save(); rerender();
    }));
  }

  async function reviewAgent(a, btn) {
    const done = busyButton(btn, 'HR evaluează…');
    try {
      const feedbacks = S.tasks.filter((t) => t.agentId === a.id).flatMap((t) => t.history.map((h) => `- „${t.title}": ${h.feedback}`)).slice(0, 15).join('\n') || '(niciuna)';
      const text = await callClaude(systemFor(hrAgent()), [{ role: 'user', content:
        `Evaluează angajatul ${a.name} (${deptName(a.dept)}).\n\nFișa postului:\n${a.prompt}\n\n` +
        `Skill-uri: ${a.skills.map((s) => s.name).join(', ') || '(niciunul)'}\n` +
        `Lecții: ${a.lessons.filter((l) => l.status === 'approved').map((l) => l.text).join(' | ') || '(niciuna)'}\n` +
        `Statistici: ${a.stats.done} aprobate, ${pct(a)} din prima, ${a.stats.redos} refaceri, nivel ${level(a)}.\n\nCorecturile patronului:\n${feedbacks}\n\n` +
        'Scrie scurt: ce face bine, ce greșește des, ce skill nou sau lecție i-ar trebui (concret), și dacă fișa postului trebuie schimbată. Fără introducere.' }]);
      a.reviews.unshift({ text, ts: Date.now() });
      a.reviews = a.reviews.slice(0, 5);
      log(`HR l-a evaluat pe ${a.name}`);
      save(); rerender();
    } catch (e) { toast(e.message); done(); }
  }

  function fire(a) {
    if (!confirm(`Concediezi agentul ${a.name}? Dosarul și conversația lui se șterg.`)) return;
    S.agents = S.agents.filter((x) => x.id !== a.id);
    delete S.chats[a.id];
    log(`Agent concediat: ${a.name}`);
    save(); go('echipa');
  }

  // ---------- Skill nou / editare ----------
  let skillDraft = null;
  function vSkill(id) {
    const a = agentById(id);
    if (!a) { go('echipa'); return; }
    const existing = route.skillId ? a.skills.find((s) => s.id === route.skillId) : null;
    $title.textContent = existing ? 'Editează skill' : 'Skill nou';
    if (!existing && (!skillDraft || skillDraft.agentId !== a.id)) skillDraft = { agentId: a.id, ask: '', name: '', instructions: '' };
    const d = existing ? { name: existing.name, instructions: existing.instructions } : skillDraft;
    $view.innerHTML = `
      ${existing ? '' : `
      <section class="card">
        <h2>Ce vrei să învețe ${esc(a.name)}?</h2>
        <p class="muted small">Descrie cerința ta. HR scrie skill-ul, tu îl verifici.</p>
        <textarea id="ask" rows="3" placeholder="Ex.: Să scrie scenarii de TikTok de 15 secunde pentru produsele noi.">${esc(d.ask)}</textarea>
        <div class="row"><button class="btn primary" id="genSkill">HR creează skill-ul</button></div>
      </section>`}
      <form class="card form" id="skillForm" ${!existing && !d.instructions ? 'hidden' : ''}>
        <label>Numele skill-ului<input name="name" required value="${esc(d.name)}"></label>
        <label>Instrucțiuni<textarea name="instructions" rows="10" required>${esc(d.instructions)}</textarea></label>
        <button class="btn primary" type="submit">${existing ? 'Salvează' : 'Adaugă în dosar'}</button>
      </form>
      ${existing ? '' : '<p class="center"><a href="#" id="manualSkill" class="small">Scriu eu skill-ul</a></p>'}`;
    const ask = document.getElementById('ask');
    if (ask) ask.addEventListener('input', () => { d.ask = ask.value; });
    const form = document.getElementById('skillForm');
    const manual = document.getElementById('manualSkill');
    if (manual) manual.addEventListener('click', (e) => { e.preventDefault(); form.hidden = false; form.name.focus(); });
    const gen = document.getElementById('genSkill');
    if (gen) gen.addEventListener('click', async () => {
      d.ask = ask.value.trim();
      if (!d.ask) { toast('Scrie ce vrei să învețe'); return; }
      const done = busyButton(gen, 'HR scrie skill-ul…');
      try {
        const r = await askJSON(hrAgent(),
          `Angajatul ${a.name} (${a.role}) trebuie să învețe un skill nou. Cerința patronului:\n"${d.ask}"\n\n` +
          `Fișa postului lui:\n${a.prompt}\n\nSkill-uri existente: ${a.skills.map((s) => s.name).join(', ') || '(niciunul)'}\n\n` +
          'Scrie skill-ul: un nume scurt și instrucțiuni concrete (când se folosește, pașii, formatul de livrare, reguli, greșeli de evitat), la persoana a doua.',
          '{"nume":"...","instructiuni":"..."}', 2000);
        d.name = r.nume || ''; d.instructions = r.instructiuni || '';
        render();
      } catch (e) { toast(e.message); done(); }
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = form.name.value.trim(), instructions = form.instructions.value.trim();
      if (existing) { existing.name = name; existing.instructions = instructions; }
      else {
        a.skills.push({ id: uid(), name, instructions, ts: Date.now() });
        log(`${a.name} a învățat un skill nou: ${name}`);
        skillDraft = null;
      }
      save(); toast('Skill salvat'); go('echipa', 'dosar', a.id);
    });
  }

  // ---------- Editare manuală / angajare manuală ----------
  function vEdit(id) {
    const isNew = id === 'new';
    const a = isNew ? { id: '', name: '', dept: 'marketing', emoji: '🤖', role: '', prompt: '' } : agentById(id);
    if (!a) { go('echipa'); return; }
    $title.textContent = isNew ? 'Angajare manuală' : 'Fișa postului';
    $view.innerHTML = `
      <form class="card form" id="agentForm">
        <label>Nume<input name="name" required value="${esc(a.name)}" placeholder="Ex.: SMM TikTok"></label>
        <div class="grid2">
          <label>Emoji<input name="emoji" value="${esc(a.emoji)}" maxlength="4"></label>
          <label>Departament<select name="dept">${S.departments.map((d) => `<option value="${d.id}" ${d.id === a.dept ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}<option value="__new">+ Departament nou…</option></select></label>
        </div>
        <label>Rol (o frază, o vede și Directorul)<input name="role" required value="${esc(a.role)}"></label>
        <label>Fișa postului (ce face, reguli, format)<textarea name="prompt" rows="10" required>${esc(a.prompt)}</textarea></label>
        <label class="check"><input type="checkbox" name="mvp" ${a.mvp ? 'checked' : ''}> Marcat ca faza 1 (MVP)</label>
        <div class="row wrap"><button class="btn primary" type="submit">${isNew ? 'Angajează' : 'Salvează'}</button></div>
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
        const agent = normalizeAgent(Object.assign({ id: 'a' + uid() }, data));
        S.agents.push(agent);
        log(`Agent nou angajat: ${agent.name}`);
        save(); toast('Agent angajat'); go('echipa', 'dosar', agent.id);
      } else {
        Object.assign(a, data);
        save(); toast('Salvat'); go('echipa', 'dosar', a.id);
      }
    });
  }

  // ---------- Sarcini ----------
  function vSarcini() {
    $title.textContent = 'Sarcini';
    const todo = S.tasks.filter((t) => t.status === 'todo').length;
    $view.innerHTML = `
      <div class="row wrap top0">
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
      if (!confirm('Scoți sarcinile terminate din panou? Statisticile și exemplele angajaților rămân.')) return;
      S.tasks = S.tasks.filter((t) => t.status !== 'done' || (t.probation && (agentById(t.agentId) || {}).probation));
      save(); rerender();
    });
  }

  function vTask(id) {
    const t = S.tasks.find((x) => x.id === id);
    if (!t) { go('sarcini'); return; }
    const a = agentById(t.agentId) || { name: '?', emoji: '•' };
    const busy = running.has(t.id);
    $title.textContent = t.probation ? 'Sarcină de probă' : 'Sarcină';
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
        ${t.result ? '<button class="btn ghost" id="copyRes">Copiază rezultatul</button><button class="btn ghost" id="docRes">📁 În Documente</button>' : ''}
        <button class="btn ghost danger" id="del">Șterge</button>
      </div>
      ${t.history.length ? `<details class="card"><summary>Versiuni anterioare (${t.history.length})</summary>${t.history.map((h) => `<div class="hist"><p class="muted small">${fmtTime(h.ts)} · cerut: ${esc(h.feedback)}</p><div class="out">${md(h.result)}</div></div>`).join('')}</details>` : ''}`;
    const brief = document.getElementById('brief');
    brief.addEventListener('change', () => { t.brief = brief.value; t.updated = Date.now(); save(); });
    const on = (elId, fn) => { const el = document.getElementById(elId); if (el) el.addEventListener('click', fn); };
    on('run', () => runTask(t));
    on('approve', () => approve(t));
    on('redo', () => redo(t));
    on('copyRes', () => copy(t.result));
    on('docRes', () => saveToDocs(t.title, t.result));
    on('del', () => { if (confirm('Ștergi sarcina?')) { S.tasks = S.tasks.filter((x) => x.id !== t.id); save(); go(route.from || 'sarcini'); } });
  }

  // ---------- Aprobări ----------
  function vAprobari() {
    $title.textContent = 'Aprobări';
    const list = S.tasks.filter((t) => t.status === 'review');
    const lessons = S.agents.flatMap((a) => a.lessons.filter((l) => l.status === 'pending').map((l) => ({ a, l })));
    const flowsRev = S.flows.filter((f) => f.status === 'review');
    $view.innerHTML = `
      ${flowsRev.length ? `<section><h3 class="sec">Fluxuri gata de aprobat</h3>${flowsRev.map(flowCard).join('')}</section>` : ''}
      ${lessons.length ? `<section class="card"><h3 class="sec">Lecții propuse de HR</h3>
        ${lessons.map(({ a, l }) => `<p class="small who">${esc(a.emoji)} ${esc(a.name)}</p>${lessonRow(l, true)}`).join('')}</section>` : ''}
      ${list.map((t) => {
        const a = agentById(t.agentId) || { name: '?', emoji: '•' };
        return `<article class="card approval">
          <div class="task-top"><span class="who">${esc(a.emoji)} ${esc(a.name)}${t.probation ? ' <i class="tag">test</i>' : ''}</span><time class="muted small">${fmtTime(t.updated)}</time></div>
          <h3>${esc(t.title)}</h3>
          <div class="out">${md(t.result)}</div>
          <div class="row wrap">
            <button class="btn primary" data-approve="${t.id}">Aprobă</button>
            <button class="btn" data-redo="${t.id}">Refă</button>
            <button class="btn ghost" data-copyres="${t.id}">Copiază</button>
          </div>
        </article>`;
      }).join('')}
      ${!list.length && !lessons.length && !flowsRev.length ? '<div class="empty"><b>Nimic de aprobat</b><p class="muted">Când un angajat termină o sarcină, rezultatul apare aici. Nimic nu iese fără OK-ul tău.</p></div>' : ''}`;
    const find = (id) => S.tasks.find((t) => t.id === id);
    $view.querySelectorAll('[data-flow]').forEach((el) => el.addEventListener('click', () => go('fluxuri', 'flow', el.dataset.flow)));
    $view.querySelectorAll('[data-approve]').forEach((b) => b.addEventListener('click', () => approve(find(b.dataset.approve))));
    $view.querySelectorAll('[data-redo]').forEach((b) => b.addEventListener('click', () => redo(find(b.dataset.redo))));
    $view.querySelectorAll('[data-copyres]').forEach((b) => b.addEventListener('click', () => copy(find(b.dataset.copyres).result)));
    bindLessons();
  }

  // ---------- Setări ----------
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
        <p class="muted small">Toți angajații citesc textul ăsta: brand, prețuri, produse, termene. Completează prețurile ca Ofertantul să calculeze corect.</p>
        <textarea name="company" rows="12">${esc(S.company)}</textarea>
        <button class="btn primary" type="submit">Salvează memoria</button>
      </form>
      <section class="card form">
        <h3 class="sec">Documente</h3>
        <p class="muted small">Prețuri, ghid de brand, șabloane și reguli, împărțite pe fișiere. Alegi ce departamente citesc fiecare document.</p>
        <button class="btn" type="button" data-go="documente">📁 Deschide Documente (${S.docs.length})</button>
      </section>
      <section class="card form">
        <h3 class="sec">Date</h3>
        <p class="muted small">Exportul include agenții cu dosarele lor, sarcinile și conversațiile, fără cheia API.</p>
        <div class="row wrap">
          <button class="btn" id="exportBtn">Exportă copie</button>
          <label class="btn file">Importă copie<input type="file" id="importInput" accept="application/json" hidden></label>
          <button class="btn ghost danger" id="resetBtn">Resetează tot</button>
        </div>
      </section>
      <p class="muted small center">un.print · Compania de agenți · v1.4</p>`;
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
      const done = busyButton(e.currentTarget, 'Se testează…');
      try {
        const r = await callClaude('Răspunde cu un singur cuvânt.', [{ role: 'user', content: 'Scrie: Funcționează' }], 20);
        toast('Conexiune OK: ' + r);
      } catch (err) { toast(err.message); }
      done();
    });
    bindCommon();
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
      if (!confirm('Ștergi tot (agenți, dosare, sarcini, conversații, cheie)? Nu se poate anula.')) return;
      localStorage.removeItem(STORE_KEY); S = defaults(); save(); go('birou');
    });
  }

  function bindCommon() {
    $view.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); go(el.dataset.go); }));
    $view.querySelectorAll('[data-task]').forEach((el) => el.addEventListener('click', () => {
      const back = route.sub === 'dosar' ? { from: 'echipa', fromAgent: route.id } : { from: route.tab };
      go(route.tab, 'task', el.dataset.task, back);
    }));
  }

  // ---------- Fluxuri: agenții își predau lucrul de la un departament la altul ----------
  const FLOW_TEMPLATES = [
    { id: 'comanda', label: 'Comandă nouă', title: 'Comandă nouă', hint: 'Ordinea obișnuită: Vânzări (ofertă/clarificare) → Design (machetă) → Verificare fișiere → Producție și stoc → Costuri și profit → Comenzi și livrare (mesaj final către client).', placeholder: 'Ex.: 20 hanorace albe, logo mare pe spate, client firmă, termen vineri.' },
    { id: 'lansare', label: 'Lansare produs', title: 'Lansare produs nou', hint: 'Ordinea obișnuită: Idei design → Costuri și profit (preț) → Campanii și promoții → Caption Instagram → Reels cu mascota → Plan postări.', placeholder: 'Ex.: Lansăm căni cu nume pentru Crăciun.' },
    { id: 'campanie', label: 'Campanie', title: 'Campanie', hint: 'Ordinea obișnuită: Campanii și promoții → Costuri și profit (verifică reducerea) → Idei design → Caption Instagram → Plan postări.', placeholder: 'Ex.: Reducere de Black Friday la tricouri.' },
    { id: 'liber', label: 'Alt flux', title: '', hint: 'Alege tu departamentele potrivite, în ordinea logică a muncii.', placeholder: 'Descrie ce trebuie făcut de la cap la coadă.' }
  ];
  const STEP_STATUS = { waiting: 'Așteaptă', doing: 'În lucru', done: 'Gata', error: 'Eroare' };
  const FLOW_STATUS = { ready: 'Pregătit', running: 'În derulare', review: 'La aprobare', done: 'Finalizat', error: 'Oprit' };
  const runningFlows = new Set();
  const flowById = (id) => S.flows.find((f) => f.id === id);
  const flowProgress = (f) => Math.round(100 * f.steps.filter((s) => s.status === 'done').length / Math.max(1, f.steps.length));
  const nameOf = (id) => (id === 'patron' ? 'Patron' : (agentById(id) || { name: '?' }).name);
  const emojiOf = (id) => (id === 'patron' ? '👑' : (agentById(id) || { emoji: '•' }).emoji);

  async function planFlow(tpl, title, brief) {
    const director = S.agents.find((a) => a.isDirector) || S.agents[0];
    const plan = await askJSON(director,
      `Construiește un FLUX: un lanț de pași în care angajații își predau lucrul unul altuia, de la primul departament la ultimul. Fiecare pas folosește rezultatul pașilor dinainte.\n` +
      `Tip de flux: ${tpl.label}. ${tpl.hint}\n\nEchipa disponibilă (id: nume — rol):\n${teamList()}\n\nCe vrea patronul:\n${title ? title + '\n' : ''}${brief}\n\n` +
      'Alege 3–7 pași, în ordinea în care se face munca într-un print shop real. Un angajat poate apărea o singură dată. Fiecare pas are o instrucțiune concretă: ce primește de la colegi și ce livrează mai departe.',
      '{"titlu":"titlu scurt al fluxului","pasi":[{"agent":"id_agent","titlu":"ce face (2–4 cuvinte)","instructiune":"ce livrează concret"}]}', 2500);
    const steps = (plan.pasi || []).filter((p) => agentById(p.agent))
      .filter((p, i, arr) => arr.findIndex((x) => x.agent === p.agent) === i)
      .map((p) => ({ agentId: p.agent, title: p.titlu || 'Pas', instruction: p.instructiune || '', status: 'waiting', result: '', handoff: '', redos: 0 }));
    if (steps.length < 2) throw new Error('Directorul nu a construit un lanț valid. Mai încearcă o dată.');
    const flow = {
      id: uid(), code: '#F-' + String(1000 + S.flows.length + 1), type: tpl.id,
      title: title || plan.titlu || tpl.title || 'Flux', brief, steps, messages: [],
      status: 'ready', created: Date.now(), updated: Date.now()
    };
    flow.messages.push({ from: 'patron', to: steps[0].agentId, text: brief, ts: Date.now() });
    S.flows.unshift(flow);
    log(`Directorul a construit fluxul „${flow.title}" cu ${steps.length} pași`);
    save();
    return flow;
  }

  function splitHandoff(text) {
    const idx = text.lastIndexOf('PREDARE');
    if (idx < 0) return { result: text.trim(), handoff: 'Am terminat partea mea, ți-am lăsat rezultatul mai sus.' };
    return {
      result: text.slice(0, idx).replace(/[\s*_#>-]+$/, '').trim(),
      handoff: text.slice(idx + 7).replace(/^[\s:*_]+/, '').replace(/[*_]+$/, '').trim() || 'Gata partea mea.'
    };
  }

  async function runFlow(flow, fromIndex, feedback) {
    if (runningFlows.has(flow.id)) return;
    runningFlows.add(flow.id);
    const start = fromIndex || 0;
    flow.steps.forEach((s, i) => { if (i >= start) { s.status = 'waiting'; } });
    flow.status = 'running'; flow.error = ''; flow.updated = Date.now();
    if (!flow.started) flow.started = Date.now();
    save(); rerender();
    try {
      for (let i = start; i < flow.steps.length; i++) {
        const step = flow.steps[i];
        const agent = agentById(step.agentId);
        if (!agent) throw new Error(`Angajatul de la pasul ${i + 1} nu mai există.`);
        const next = flow.steps[i + 1];
        const nextName = next ? nameOf(next.agentId) : 'patron';
        const prev = flow.steps.slice(0, i).filter((s) => s.result);
        const handoffIn = i > 0 ? flow.steps[i - 1].handoff : '';
        step.status = 'doing'; flow.updated = Date.now(); save(); rerender();
        const user =
          `Lucrezi într-un flux de echipă al tipografiei un.print.\nFlux: ${flow.title} (${flow.code})\nCe vrea patronul:\n${flow.brief}\n\n` +
          `Lanțul de lucru:\n${flow.steps.map((s, j) => `${j + 1}. ${nameOf(s.agentId)} — ${s.title}${j === i ? '  ← TU' : ''}`).join('\n')}\n\n` +
          (prev.length ? 'Ce au livrat colegii înaintea ta:\n' + prev.map((s) => `### ${nameOf(s.agentId)} — ${s.title}\n${s.result.slice(0, 2000)}`).join('\n\n') : 'Ești primul din lanț.') +
          (handoffIn ? `\n\nMesajul de predare de la ${nameOf(flow.steps[i - 1].agentId)}: „${handoffIn}"` : '') +
          `\n\nPasul tău (${i + 1}): ${step.title}\n${step.instruction}` +
          (feedback && i === start ? `\n\nPatronul a cerut la acest pas: ${feedback}` : '') +
          '\n\nLivrează rezultatul pasului tău, complet și gata de folosit. Nu reface munca colegilor. Ce lipsește din memoria companiei marchezi clar, nu inventezi.' +
          `\nPe ultimul rând scrie: PREDARE: un mesaj scurt (max. 2 propoziții) către ${nextName} despre ce i-ai lăsat și ce are de făcut.`;
        const text = await callClaude(systemFor(agent), [{ role: 'user', content: user }]);
        const { result, handoff } = splitHandoff(text);
        step.result = result; step.handoff = handoff; step.status = 'done'; step.ts = Date.now();
        flow.messages.push({ from: step.agentId, to: next ? next.agentId : 'patron', text: handoff, ts: Date.now() });
        flow.updated = Date.now();
        save(); rerender();
      }
      flow.status = 'review';
      log(`Fluxul „${flow.title}" e gata și așteaptă aprobarea ta`);
    } catch (e) {
      const step = flow.steps.find((s) => s.status === 'doing');
      if (step) step.status = 'error';
      flow.status = 'error'; flow.error = e.message;
      toast(e.message);
    } finally {
      runningFlows.delete(flow.id);
      flow.updated = Date.now();
      save(); rerender();
    }
  }

  function approveFlow(flow) {
    flow.status = 'done'; flow.updated = Date.now(); flow.finished = Date.now();
    flow.steps.forEach((s) => {
      const a = agentById(s.agentId);
      if (!a) return;
      a.stats.done++;
      if (!s.redos) {
        a.stats.firstTry++;
        a.examples.unshift({ id: uid(), task: `${s.title} (flux: ${flow.title})`, result: s.result, ts: Date.now() });
        a.examples = a.examples.slice(0, EXAMPLES_KEPT);
      }
    });
    flow.messages.push({ from: 'patron', to: 'echipa', text: 'Aprobat. Mulțumesc, echipă!', ts: Date.now() });
    log(`Fluxul „${flow.title}" a fost aprobat`);
    save(); toast('Flux aprobat'); rerender();
  }

  function redoFlowStep(flow, i) {
    const step = flow.steps[i];
    const fb = (prompt(`Ce trebuie schimbat la pasul ${i + 1} (${nameOf(step.agentId)})? Pașii de după se refac și ei.`) || '').trim();
    if (!fb) return;
    step.redos = (step.redos || 0) + 1;
    const a = agentById(step.agentId);
    if (a) { a.stats.redos++; learnFromFeedback(a, { title: step.title }, fb); }
    flow.messages.push({ from: 'patron', to: step.agentId, text: fb, ts: Date.now() });
    save();
    runFlow(flow, i, fb);
  }

  const flowEmojis = (f) => f.steps.map((s) => `<span class="dot s-${s.status}" title="${esc(nameOf(s.agentId))}">${esc(emojiOf(s.agentId))}</span>`).join('<i class="dash"></i>');
  function flowCard(f) {
    return `<article class="flow-card" data-flow="${f.id}">
      <div class="task-top"><span class="who">${esc(f.title)} <i class="tag ghost">${esc(f.code)}</i></span><span class="pill f-${f.status}">${FLOW_STATUS[f.status]}</span></div>
      <div class="chain-mini">${flowEmojis(f)}</div>
      <div class="bar"><i style="width:${flowProgress(f)}%"></i></div>
    </article>`;
  }

  function hero(title, sub) {
    return `<section class="hero">
      <img src="img/mascota.jpg" alt="Mascota un.print, pata de cerneală cu șapcă și cană">
      <div><h2>${title}</h2><p>${sub}</p></div>
    </section>`;
  }

  function vFluxuri() {
    $title.textContent = 'Fluxuri';
    const active = S.flows.filter((f) => f.status !== 'done');
    const done = S.flows.filter((f) => f.status === 'done');
    $view.innerHTML = `
      ${hero('Orchestrare agenți', 'Colaborare · Predare sarcini · Execuție automată · Livrare completă')}
      <button class="btn primary block" id="newFlow">+ Flux nou</button>
      <h3 class="sec">Fluxuri active <span class="muted">${active.length}</span></h3>
      ${active.map(flowCard).join('') || '<p class="muted small">Niciun flux activ. Pornește unul: de exemplu o comandă nouă de hanorace.</p>'}
      ${done.length ? `<h3 class="sec">Finalizate <span class="muted">${done.length}</span></h3>${done.slice(0, 10).map(flowCard).join('')}` : ''}`;
    document.getElementById('newFlow').addEventListener('click', () => go('fluxuri', 'newflow'));
    $view.querySelectorAll('[data-flow]').forEach((el) => el.addEventListener('click', () => go('fluxuri', 'flow', el.dataset.flow)));
  }

  let flowDraft = null;
  function vNewFlow() {
    $title.textContent = 'Flux nou';
    const d = flowDraft || (flowDraft = { tpl: 'comanda', title: '', brief: '' });
    const tpl = FLOW_TEMPLATES.find((t) => t.id === d.tpl);
    $view.innerHTML = `
      <form class="card form" id="flowForm">
        <h3 class="sec">Ce fel de flux?</h3>
        <div class="chips">${FLOW_TEMPLATES.map((t) => `<button type="button" class="chip ${t.id === d.tpl ? 'on' : ''}" data-tpl="${t.id}">${t.label}</button>`).join('')}</div>
        <p class="muted small">${esc(tpl.hint)}</p>
        <label>Titlu (opțional)<input name="title" value="${esc(d.title)}" placeholder="${esc(tpl.title || 'Ex.: Merch pentru evenimentul X')}"></label>
        <label>Detalii<textarea name="brief" rows="4" required placeholder="${esc(tpl.placeholder)}">${esc(d.brief)}</textarea></label>
        <label class="check"><input type="checkbox" name="auto" checked> Pornește fluxul imediat după ce Directorul îl construiește</label>
        <div class="row wrap"><button class="btn primary" type="submit">Directorul construiește lanțul</button></div>
      </form>`;
    const form = document.getElementById('flowForm');
    form.addEventListener('input', () => { d.title = form.title.value; d.brief = form.brief.value; });
    $view.querySelectorAll('[data-tpl]').forEach((b) => b.addEventListener('click', () => { d.tpl = b.dataset.tpl; render(); }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      d.title = form.title.value.trim(); d.brief = form.brief.value.trim();
      if (!d.brief) { toast('Scrie detaliile'); return; }
      const auto = form.auto.checked;
      const done = busyButton(form.querySelector('[type=submit]'), 'Directorul construiește…');
      try {
        const flow = await planFlow(tpl, d.title, d.brief);
        flowDraft = null;
        go('fluxuri', 'flow', flow.id);
        if (auto) runFlow(flow, 0);
      } catch (err) { toast(err.message); done(); }
    });
  }

  function vFlow(id) {
    const f = flowById(id);
    if (!f) { go('fluxuri'); return; }
    $title.textContent = f.title;
    const busy = runningFlows.has(f.id);
    const pctDone = flowProgress(f);
    const last = f.steps[f.steps.length - 1];
    const phases = [
      { label: 'Planificat', on: true },
      { label: 'În lucru', on: f.steps.some((s) => s.status !== 'waiting') },
      { label: 'La aprobare', on: f.status === 'review' || f.status === 'done' },
      { label: 'Finalizat', on: f.status === 'done' }
    ];
    $view.innerHTML = `
      <section class="flow-head card">
        <div class="task-top"><span class="who">⇄ Flux ${esc(f.code)}</span><span class="pill f-${f.status}">${busy ? 'În derulare' : FLOW_STATUS[f.status]}</span></div>
        <h2>${esc(f.title)}</h2>
        <p class="small">${esc(f.brief)}</p>
        <div class="phases">${phases.map((p, i) => `<span class="phase ${p.on ? 'on' : ''}"><i>${p.on ? '✓' : i + 1}</i>${p.label}</span>`).join('<b></b>')}</div>
        <div class="bar big"><i style="width:${pctDone}%"></i></div>
        <p class="muted small">Progres: ${pctDone}% · ${f.steps.filter((s) => s.status === 'done').length} din ${f.steps.length} departamente au predat${f.error ? ` · <span class="err">${esc(f.error)}</span>` : ''}</p>
        <div class="row wrap">
          ${f.status === 'ready' ? '<button class="btn primary" id="startFlow">Pornește fluxul</button>' : ''}
          ${f.status === 'error' && !busy ? '<button class="btn primary" id="resumeFlow">Reia de unde s-a oprit</button>' : ''}
          ${f.status === 'review' ? '<button class="btn primary" id="approveFlow">Aprobă fluxul</button>' : ''}
          ${last && last.result ? '<button class="btn ghost" id="copyFinal">Copiază rezultatul final</button>' : ''}
          ${!busy ? '<button class="btn ghost danger" id="delFlow">Șterge</button>' : ''}
        </div>
      </section>
      <div class="flow-grid">
        <section>
          <h3 class="sec">Lanțul de lucru</h3>
          <ol class="chain">
            ${f.steps.map((s, i) => {
              const a = agentById(s.agentId) || { name: '?', emoji: '•', dept: '' };
              const nxt = f.steps[i + 1];
              return `<li class="step s-${s.status}">
                <div class="step-card">
                  <span class="num">${i + 1}</span>
                  <div class="step-main">
                    <div class="task-top"><span class="who"><span class="semoji">${esc(a.emoji)}</span> ${esc(a.name)}</span><span class="pill st-${s.status}">${STEP_STATUS[s.status]}</span></div>
                    <div class="task-title">${esc(s.title)}</div>
                    <small class="muted">${esc(deptName(a.dept))}${s.redos ? ` · refăcut ${s.redos}×` : ''}</small>
                    ${s.result ? `<details><summary>Vezi ce a livrat</summary><div class="out small">${md(s.result)}</div>
                      <div class="row wrap"><button class="btn small ghost" data-copystep="${i}">Copiază</button><button class="btn small ghost" data-docstep="${i}">📁 În Documente</button>${!busy && f.status !== 'done' ? `<button class="btn small" data-redostep="${i}">Refă de aici</button>` : ''}</div></details>` : ''}
                  </div>
                </div>
                ${nxt ? `<div class="handoff ${s.status === 'done' ? 'on' : ''}"><span>${s.handoff ? '➜ ' + esc(s.handoff.length > 90 ? s.handoff.slice(0, 88) + '…' : s.handoff) : '➜ predă către ' + esc(nameOf(nxt.agentId))}</span></div>` : ''}
              </li>`;
            }).join('')}
          </ol>
        </section>
        <section class="convo">
          <h3 class="sec">Conversații între agenți ${busy ? '<span class="live inline"><i></i>Live</span>' : ''}</h3>
          ${f.messages.map((m) => `<div class="cmsg ${m.from === 'patron' ? 'boss' : ''}">
            <div class="cmeta"><span>${esc(emojiOf(m.from))} ${esc(nameOf(m.from))} → ${m.to === 'echipa' ? 'Echipa' : esc(nameOf(m.to))}</span><time>${new Date(m.ts).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })}</time></div>
            <div class="cbubble">${esc(m.text)}</div>
          </div>`).join('')}
          ${busy ? '<div class="cmsg"><div class="cbubble typing">lucrează…</div></div>' : ''}
        </section>
      </div>`;
    const on = (elId, fn) => { const el = document.getElementById(elId); if (el) el.addEventListener('click', fn); };
    on('startFlow', () => runFlow(f, 0));
    on('resumeFlow', () => runFlow(f, Math.max(0, f.steps.findIndex((s) => s.status !== 'done'))));
    on('approveFlow', () => approveFlow(f));
    on('copyFinal', () => copy(last.result));
    on('delFlow', () => { if (confirm('Ștergi fluxul?')) { S.flows = S.flows.filter((x) => x.id !== f.id); save(); go('fluxuri'); } });
    $view.querySelectorAll('[data-copystep]').forEach((b) => b.addEventListener('click', () => copy(f.steps[+b.dataset.copystep].result)));
    $view.querySelectorAll('[data-docstep]').forEach((b) => b.addEventListener('click', () => { const s = f.steps[+b.dataset.docstep]; saveToDocs(`${s.title} — ${f.title}`, s.result); }));
    $view.querySelectorAll('[data-redostep]').forEach((b) => b.addEventListener('click', () => redoFlowStep(f, +b.dataset.redostep)));
  }

  // ---------- Documente: biblioteca companiei, citită de agenți ----------
  const docById = (id) => S.docs.find((d) => d.id === id);
  function docsFor(agent) {
    return S.docs.filter((d) => d.access === 'all' || (Array.isArray(d.access) && (d.access.includes(agent.dept) || agent.isDirector || agent.isHR)));
  }
  function docsBlock(agent) {
    const list = docsFor(agent).filter((d) => d.content.trim());
    if (!list.length) return '';
    let budget = 14000, out = [];
    for (const d of list) {
      if (budget <= 0) break;
      const body = d.content.slice(0, Math.min(4000, budget));
      budget -= body.length;
      out.push(`## ${d.folder ? d.folder + ' / ' : ''}${d.title}\n${body}`);
    }
    return '# Documentele companiei (folosește-le ca sursă de adevăr)\n' + out.join('\n\n');
  }
  function saveToDocs(title, content, folder) {
    const d = { id: 'doc' + uid(), title, folder: folder || 'Lucrări aprobate', access: 'all', content, updated: Date.now() };
    S.docs.unshift(d);
    log(`Document nou: „${title}"`);
    save(); toast('Salvat în Documente');
    return d;
  }
  const accessLabel = (d) => d.access === 'all' ? 'Toți angajații' : d.access.map(deptName).join(', ') || 'Nimeni';

  function vDocs() {
    $title.textContent = 'Documente';
    const folders = [...new Set(S.docs.map((d) => d.folder || 'Fără dosar'))];
    $view.innerHTML = `
      <section class="card info">📁 Agenții citesc documentele la care au acces: prețuri, ghidul de brand, șabloane, reguli. Ține-le la zi și vor răspunde corect.</section>
      <button class="btn primary block" id="newDoc">+ Document nou</button>
      ${folders.map((fo) => `<section><h3 class="sec">📂 ${esc(fo)}</h3>
        ${S.docs.filter((d) => (d.folder || 'Fără dosar') === fo).map((d) => `<button class="doc-row" data-doc="${d.id}">
          <span class="doc-ic">📄</span><span class="txt"><b>${esc(d.title)}</b><small>${esc(accessLabel(d))} · ${d.content.trim() ? d.content.length + ' caractere' : '<i class="tag warn">gol</i>'} · ${fmtTime(d.updated)}</small></span></button>`).join('')}
      </section>`).join('') || '<p class="muted">Niciun document.</p>'}`;
    document.getElementById('newDoc').addEventListener('click', () => go('documente', 'doc', 'new'));
    $view.querySelectorAll('[data-doc]').forEach((b) => b.addEventListener('click', () => go('documente', 'doc', b.dataset.doc)));
  }

  function vDoc(id) {
    const isNew = id === 'new';
    const d = isNew ? { id: '', title: '', folder: 'Companie', access: 'all', content: '' } : docById(id);
    if (!d) { go('documente'); return; }
    $title.textContent = isNew ? 'Document nou' : d.title;
    const all = d.access === 'all';
    $view.innerHTML = `
      <form class="card form" id="docForm">
        <label>Titlu<input name="title" required value="${esc(d.title)}" placeholder="Ex.: Prețuri 2027"></label>
        <label>Dosar<input name="folder" list="folders" value="${esc(d.folder)}"><datalist id="folders">${[...new Set(S.docs.map((x) => x.folder))].map((f) => `<option value="${esc(f)}">`).join('')}</datalist></label>
        <h3 class="sec">Cine îl citește</h3>
        <label class="check"><input type="checkbox" name="all" ${all ? 'checked' : ''}> Toți angajații</label>
        <div class="chips" id="deptChips" ${all ? 'hidden' : ''}>${S.departments.map((x) => `<label class="chip ${!all && d.access.includes(x.id) ? 'on' : ''}"><input type="checkbox" name="dept" value="${x.id}" ${!all && d.access.includes(x.id) ? 'checked' : ''} hidden>${esc(x.name)}</label>`).join('')}</div>
        <label>Conținut<textarea name="content" rows="14" placeholder="Scrie aici: prețuri, reguli, șabloane…">${esc(d.content)}</textarea></label>
        <div class="row wrap">
          <button class="btn primary" type="submit">Salvează</button>
          ${isNew ? '' : '<button class="btn ghost" type="button" id="copyDoc">Copiază</button><button class="btn ghost danger" type="button" id="delDoc">Șterge</button>'}
        </div>
      </form>`;
    const form = document.getElementById('docForm');
    form.all.addEventListener('change', () => { document.getElementById('deptChips').hidden = form.all.checked; });
    $view.querySelectorAll('#deptChips input').forEach((c) => c.addEventListener('change', () => c.parentElement.classList.toggle('on', c.checked)));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = {
        title: form.title.value.trim(), folder: form.folder.value.trim() || 'Companie', content: form.content.value,
        access: form.all.checked ? 'all' : [...form.querySelectorAll('input[name=dept]:checked')].map((c) => c.value), updated: Date.now()
      };
      if (isNew) { S.docs.unshift(Object.assign({ id: 'doc' + uid() }, data)); log(`Document nou: „${data.title}"`); }
      else Object.assign(d, data);
      save(); toast('Document salvat'); go('documente');
    });
    const cp = document.getElementById('copyDoc'); if (cp) cp.addEventListener('click', () => copy(d.content));
    const del = document.getElementById('delDoc');
    if (del) del.addEventListener('click', () => { if (confirm('Ștergi documentul?')) { S.docs = S.docs.filter((x) => x.id !== d.id); save(); go('documente'); } });
  }

  // ---------- Sediul un.print: birou virtual în pixel art ----------
  const PALETTE = {
    hair: ['#2b1d14', '#6b3e1f', '#c98b3b', '#f2d16b', '#1d1d2b', '#9b2d2d', '#e8e8f0', '#4a2b6b'],
    skin: ['#f5cfa8', '#e0ac7e', '#b87a4b', '#8a5532'],
    shirt: ['#ff2bd6', '#22d3ee', '#8b5cf6', '#22e07a', '#ff9d2e', '#ffd400', '#ff5577', '#3b82f6']
  };
  function hashStr(s) { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
  // Personaj pixel 8×11, culori stabile pentru fiecare agent.
  function sprite(agent) {
    const h = hashStr(agent.id + agent.name);
    const hair = PALETTE.hair[h % 8], skin = PALETTE.skin[(h >> 3) % 4], shirt = PALETTE.shirt[(h >> 5) % 8];
    const map = [
      '..HHHH..',
      '.HHHHHH.',
      '.HSSSSH.',
      '.SESSES.',
      '.SSSSSS.',
      '..SMMS..',
      '.TTTTTT.',
      'TTTTTTTT',
      'S.TTTT.S',
      '..PPPP..',
      '..P..P..'
    ];
    const col = { H: hair, S: skin, E: '#1b1430', M: '#c2475b', T: shirt, P: '#2d2a4a' };
    let r = '';
    map.forEach((row, y) => [...row].forEach((ch, x) => { if (col[ch]) r += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${col[ch]}"/>`; }));
    return `<svg class="px" viewBox="0 0 8 11" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
  }

  function agentState(a) {
    const flowStep = S.flows.some((f) => runningFlows.has(f.id) && f.steps.some((s) => s.agentId === a.id && s.status === 'doing'));
    const busyTask = S.tasks.some((t) => t.agentId === a.id && running.has(t.id));
    if (flowStep || busyTask) return { cls: 'work', text: 'Se gândește' };
    if (S.tasks.some((t) => t.agentId === a.id && t.status === 'review')) return { cls: 'wait', text: 'Așteaptă OK' };
    const recent = Math.max(0, ...S.flows.flatMap((f) => f.steps.filter((s) => s.agentId === a.id && s.ts).map((s) => s.ts)),
      ...S.tasks.filter((t) => t.agentId === a.id && t.status !== 'todo').map((t) => t.updated));
    if (Date.now() - recent < 90000) return { cls: 'done', text: 'Gata ✓' };
    if (S.tasks.some((t) => t.agentId === a.id && t.status === 'todo')) return { cls: 'todo', text: 'Are de lucru' };
    return { cls: 'idle', text: 'Liber' };
  }

  function deskHTML(a) {
    const st = agentState(a);
    return `<button class="desk st-${st.cls}" data-desk="${a.id}" title="${esc(a.name)}">
      <span class="bubble">${st.cls === 'work' ? `${st.text}<i class="dots"><b>.</b><b>.</b><b>.</b></i>` : esc(st.text)}</span>
      <span class="char">${sprite(a)}</span>
      <span class="table"><i class="screen"></i><i class="mug">${esc(a.emoji || '☕')}</i></span>
      <span class="nameplate">${esc(a.name)}${a.probation ? ' · probă' : ''}</span>
    </button>`;
  }

  const seenHandoffs = new Set();
  function vSediu() {
    $title.textContent = 'Sediul un.print';
    const lead = S.agents.filter((a) => a.isDirector || a.isHR);
    const rooms = S.departments.filter((d) => d.id !== 'conducere')
      .map((d) => ({ d, list: S.agents.filter((a) => a.dept === d.id && !a.isDirector && !a.isHR) }))
      .filter((r) => r.list.length);
    const working = S.agents.filter((a) => agentState(a).cls === 'work').length;
    const feed = S.flows.flatMap((f) => f.messages.map((m) => Object.assign({ flow: f.title }, m))).sort((x, y) => y.ts - x.ts).slice(0, 4);
    $view.innerHTML = `
      <section class="office-bar">
        <span class="live ${working ? '' : 'off'}"><i></i>${working ? `${working} lucrează acum` : 'Toți sunt liberi'}</span>
        <span class="muted small">${S.agents.length} angajați · ${rooms.length + 1} camere</span>
        <button class="btn small" id="toDocs">📁 Documente</button>
      </section>
      <div class="office" id="office">
        <section class="room lead">
          <div class="plaque">👑 Conducere</div>
          <div class="decor"><span class="shelf"></span><span class="board"></span></div>
          <div class="desks">${lead.map(deskHTML).join('')}
            <div class="reception"><img src="img/mascota.jpg" alt="Mascota un.print la recepție"><small>Recepție</small></div>
          </div>
        </section>
        ${rooms.map((r) => `<section class="room">
          <div class="plaque">${esc(r.d.name)}</div>
          <div class="decor"><span class="plant">🪴</span><span class="win"></span></div>
          <div class="desks">${r.list.map(deskHTML).join('')}</div>
        </section>`).join('')}
        <section class="room lounge">
          <div class="plaque">☕ Bucătărie</div>
          <div class="decor"><span>🫖 🪴</span><span>🖨️</span></div>
          <p class="muted small center">Aici se odihnesc agenții liberi între sarcini.</p>
        </section>
        <div class="fx" id="fx"></div>
      </div>
      <section class="card">
        <h3 class="sec">Ultimele predări</h3>
        ${feed.length ? feed.map((m) => `<div class="cmsg ${m.from === 'patron' ? 'boss' : ''}"><div class="cmeta"><span>${esc(emojiOf(m.from))} ${esc(nameOf(m.from))} → ${m.to === 'echipa' ? 'Echipa' : esc(nameOf(m.to))}</span><time>${new Date(m.ts).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })}</time></div><div class="cbubble">${esc(m.text)}</div></div>`).join('')
          : '<p class="muted small">Pornește un flux și o să vezi cum își trimit lucrul de la un birou la altul.</p>'}
        <div class="row"><button class="btn small" id="toFlows">⇄ Fluxuri</button></div>
      </section>`;
    $view.querySelectorAll('[data-desk]').forEach((b) => b.addEventListener('click', () => go('echipa', 'chat', b.dataset.desk)));
    document.getElementById('toDocs').addEventListener('click', () => go('documente'));
    document.getElementById('toFlows').addEventListener('click', () => go('fluxuri'));
    // Plic care zboară de la un birou la altul pentru predările noi.
    const fresh = S.flows.flatMap((f) => f.messages.map((m, i) => Object.assign({ key: f.id + ':' + i }, m)))
      .filter((m) => !seenHandoffs.has(m.key) && Date.now() - m.ts < 20000 && m.from !== 'patron' && m.to !== 'patron' && m.to !== 'echipa');
    S.flows.forEach((f) => f.messages.forEach((m, i) => seenHandoffs.add(f.id + ':' + i)));
    fresh.forEach((m, k) => setTimeout(() => flyEnvelope(m.from, m.to), 150 + k * 900));
  }

  function flyEnvelope(fromId, toId) {
    const office = document.getElementById('office');
    if (!office) return;
    const a = office.querySelector(`[data-desk="${fromId}"]`), b = office.querySelector(`[data-desk="${toId}"]`);
    if (!a || !b) return;
    const o = office.getBoundingClientRect(), ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    const env = document.createElement('div');
    env.className = 'envelope';
    env.textContent = '✉️';
    env.style.left = (ra.left - o.left + ra.width / 2 - 12) + 'px';
    env.style.top = (ra.top - o.top + 10) + 'px';
    document.getElementById('fx').appendChild(env);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      env.style.transform = `translate(${rb.left - ra.left}px, ${rb.top - ra.top}px)`;
    }));
    setTimeout(() => { b.classList.add('got'); env.remove(); setTimeout(() => b.classList.remove('got'), 900); }, 1300);
  }

  // Cât timp e deschis sediul, reîmprospătăm stările „Gata ✓" care expiră.
  setInterval(() => { if (route.tab === 'sediu' && !route.sub && !document.hidden) rerender(); }, 15000);

  // ---------- Pornire ----------
  // Sarcinile rămase „În lucru" după o închidere a aplicației revin la „De făcut".
  S.tasks.forEach((t) => { if (t.status === 'doing') t.status = 'todo'; });
  (S.flows || (S.flows = [])).forEach((f) => {
    if (f.status === 'running') { f.status = 'error'; f.error = 'Aplicația s-a închis în timpul fluxului.'; }
    f.steps.forEach((s) => { if (s.status === 'doing') s.status = 'error'; });
  });
  save();
  go('birou');

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
