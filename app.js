/* 劲塑 12 · 独立 PWA 逻辑 */
(function () {
  'use strict';

  const APP = 'jingsu12';
  const LS_KEY = APP + '.v1';
  const LS_BACKUPS = APP + '.backups.v1';
  const LS_CONTENT = APP + '.content.v1';
  const LS_UI = APP + '.ui.v1';
  const CACHE_NAME = 'jingsu12-v5';
  const DAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const FEEL_LABEL = { easy: '轻松', ok: '刚好', hard: '太累' };
  const ASSETS = [
    './', './index.html', './styles.css', './app.js', './content.json', './manifest.webmanifest',
    './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
    './icons/favicon-32.png', './icons/favicon-64.png'
  ];

  let CONTENT = null;
  let state = null;
  let ui = { tab: 'today', overlay: null, timer: { id: null, left: 0, total: 0 } };
  let toastTimer = null;
  let saveTimer = null;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYMD(s) {
    const p = String(s || '').split('-').map(Number);
    if (p.length !== 3 || !p[0] || !p[1] || !p[2]) return new Date();
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function todayYMD() { return ymd(new Date()); }
  function mondayOfWeek(dateStr) {
    const d = parseYMD(dateStr || todayYMD());
    const dow = d.getDay();
    d.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow));
    return ymd(d);
  }
  function addDays(dateStr, n) { const d = parseYMD(dateStr); d.setDate(d.getDate() + n); return ymd(d); }
  function diffDays(from, to) {
    const a = parseYMD(from), b = parseYMD(to);
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }
  function fmtMD(s) { const d = parseYMD(s); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
  function fmtDateCN(s) { const d = parseYMD(s); return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + DAY_NAMES[d.getDay()]; }
  function clock(sec) { const s = Math.max(0, Math.round(sec)); return Math.floor(s / 60) + ':' + pad(s % 60); }

  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  /* ---------- state ---------- */
  function freshState() { return { schemaVersion: 1, startDate: mondayOfWeek(), logs: {}, metrics: [] }; }
  function normalizeState(obj) {
    const s = (obj && typeof obj === 'object') ? obj : freshState();
    s.schemaVersion = 1;
    s.startDate = /^\d{4}-\d{2}-\d{2}$/.test(s.startDate || '') ? s.startDate : todayYMD();
    s.logs = (s.logs && typeof s.logs === 'object') ? s.logs : {};
    s.metrics = Array.isArray(s.metrics) ? s.metrics : [];
    Object.keys(s.logs).forEach(date => {
      const l = s.logs[date] || {};
      l.exercises = (l.exercises && typeof l.exercises === 'object') ? l.exercises : {};
      l.run = (l.run && typeof l.run === 'object') ? l.run : {};
      l.feel = l.feel || 'ok';
      l.note = l.note || '';
      l.status = l.status || 'in_progress';
      s.logs[date] = l;
    });
    return s;
  }
  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return freshState();
      return normalizeState(JSON.parse(raw));
    } catch (e) { console.warn(e); return freshState(); }
  }
  function saveState() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
    catch (e) { console.warn(e); toast('保存失败：浏览器存储不可用'); }
  }
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 160); }

  function getBackups() {
    try { const arr = JSON.parse(localStorage.getItem(LS_BACKUPS) || '[]'); return Array.isArray(arr) ? arr : []; }
    catch (e) { return []; }
  }
  function putBackups(arr) {
    try { localStorage.setItem(LS_BACKUPS, JSON.stringify(arr.slice(0, 5))); } catch (e) { console.warn(e); }
  }
  function backupNow(reason) {
    const arr = getBackups();
    arr.unshift({ time: new Date().toISOString(), reason: reason || '手动备份', data: JSON.parse(JSON.stringify(state)) });
    putBackups(arr);
  }
  function maybeDailyBackup() {
    const arr = getBackups();
    const last = arr[0];
    const lastDay = last && last.time ? ymd(new Date(last.time)) : null;
    if (lastDay !== todayYMD()) backupNow('每日自动备份');
  }

  /* ---------- content ---------- */
  function fetchWithTimeout(url, options, ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms || 5000);
    const opts = Object.assign({}, options || {}, { signal: ctrl.signal });
    return fetch(url, opts).finally(() => clearTimeout(timer));
  }
  function readCachedContent() {
    try {
      const raw = localStorage.getItem(LS_CONTENT) || '';
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (data && data.workouts && data.schedule) return data;
    } catch (e) { /* ignore */ }
    return null;
  }
  async function fetchContentFresh(ms) {
    const res = await fetchWithTimeout('content.json?t=' + Date.now(), { cache: 'no-store' }, ms || 5000);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || !data.workouts || !data.schedule) throw new Error('内容格式不正确');
    try { localStorage.setItem(LS_CONTENT, JSON.stringify(data)); } catch (e) { /* ignore */ }
    return data;
  }
  async function loadContent() {
    const cached = readCachedContent();
    if (cached) { CONTENT = cached; return; }
    CONTENT = await fetchContentFresh(8000);
  }
  async function refreshContentSilently() {
    try {
      const data = await fetchContentFresh(4500);
      if (CONTENT && JSON.stringify(data) === JSON.stringify(CONTENT)) return;
      CONTENT = data;
      // Don't re-render an open workout / run / video overlay: it would steal focus mid-set.
      if (!ui.overlay && !isVideoOpen()) render();
    } catch (e) { /* offline or slow network: keep the local copy */ }
  }
  async function refreshContent() {
    try {
      const data = await fetchContentFresh(6000);
      CONTENT = data;
      render();
      toast('内容已更新');
    } catch (e) {
      toast('更新失败：请检查网络后重试');
    }
  }

  /* ---------- UI session (survive iOS app switch / reload) ---------- */
  function saveUI() {
    try {
      localStorage.setItem(LS_UI, JSON.stringify({ tab: ui.tab, overlay: ui.overlay, date: todayYMD() }));
    } catch (e) { /* ignore */ }
  }
  function loadUI() {
    try {
      const o = JSON.parse(localStorage.getItem(LS_UI) || 'null');
      if (!o || typeof o !== 'object') return;
      if (['today', 'plan', 'diet', 'progress', 'me'].indexOf(o.tab) >= 0) ui.tab = o.tab;
      if (o.date === todayYMD() && o.overlay && (o.overlay.type === 'workout' || o.overlay.type === 'run')) {
        ui.overlay = o.overlay;
      }
    } catch (e) { /* ignore */ }
  }

  /* ---------- plan helpers ---------- */
  function getDayPlan(dateStr) {
    const d = parseYMD(dateStr);
    return CONTENT.schedule[String(d.getDay())] || CONTENT.schedule['0'];
  }
  function getRawWeek(dateStr) { return Math.floor(diffDays(state.startDate, dateStr) / 7) + 1; }
  function getCycleWeek(dateStr) {
    const w = getRawWeek(dateStr);
    return Math.min(12, Math.max(1, w));
  }
  function getPhase(week) {
    const w = Math.min(12, Math.max(1, week));
    let found = CONTENT.phases[CONTENT.phases.length - 1];
    for (let i = 0; i < CONTENT.phases.length; i++) {
      const p = CONTENT.phases[i];
      if (w >= p.weeks[0] && w <= p.weeks[1]) { found = p; break; }
    }
    if (week > 12) {
      return Object.assign({}, found, { label: '巩固期', summary: '按第 12 周继续，或评估升级器械', note: '12 周已完成。可以继续按加强期训练，或在“我的”里重设开始日期开启新一轮；历史记录会保留。' });
    }
    return found;
  }
  function recSets(ex, phase) { return ex.main ? phase.setsMain : phase.setsAccessory; }
  function ensureLog(dateStr) {
    const plan = getDayPlan(dateStr);
    if (!state.logs[dateStr]) {
      state.logs[dateStr] = { dayType: plan.type + (plan.key ? ':' + plan.key : ''), status: 'in_progress', feel: 'ok', note: '', exercises: {}, run: {} };
    }
    const log = state.logs[dateStr];
    log.dayType = plan.type + (plan.key ? ':' + plan.key : '');
    log.exercises = log.exercises || {};
    log.run = log.run || {};
    log.feel = log.feel || 'ok';
    log.note = log.note || '';
    log.status = log.status || 'in_progress';
    return log;
  }
  function ensureSets(log, ex, count) {
    if (!log.exercises[ex.id]) log.exercises[ex.id] = { sets: [] };
    const sets = log.exercises[ex.id].sets = Array.isArray(log.exercises[ex.id].sets) ? log.exercises[ex.id].sets : [];
    while (sets.length < count) sets.push({ w: '', r: '', rir: '', done: false });
    return sets;
  }
  function isExerciseComplete(log, ex, count) {
    if (!log || !log.exercises || !log.exercises[ex.id]) return false;
    const sets = log.exercises[ex.id].sets || [];
    if (sets.length < count) return false;
    for (let i = 0; i < count; i++) if (!sets[i] || !sets[i].done) return false;
    return true;
  }
  function weekStats(week) {
    const stats = { strength: 0, runs: 0, hard: 0, pain: 0, rirs: [], strengthTarget: 3, runTarget: 2 };
    const w = Math.min(12, Math.max(1, week));
    for (let i = 0; i < 7; i++) {
      const date = addDays(state.startDate, (w - 1) * 7 + i);
      const plan = getDayPlan(date);
      const log = state.logs[date];
      if (!log || log.status !== 'done') continue;
      if (plan.type === 'strength') stats.strength++;
      else if (plan.type === 'run') stats.runs++;
      if (log.feel === 'hard') stats.hard++;
      if (log.pain) stats.pain++;
      Object.keys(log.exercises || {}).forEach(id => {
        ((log.exercises[id] || {}).sets || []).forEach(s => {
          if (s && s.done && String(s.rir) !== '' && Number.isFinite(Number(s.rir))) stats.rirs.push(Number(s.rir));
        });
      });
    }
    return stats;
  }
  function avgRir(stats) {
    if (!stats.rirs.length) return '—';
    return (stats.rirs.reduce((a, b) => a + b, 0) / stats.rirs.length).toFixed(1);
  }
  function weekSuggestion(week) {
    const s = weekStats(week);
    if (s.strength === 0 && s.runs === 0) return '这一周还没有记录。先从今天的一次训练或一次 20 分钟快走开始，不用等状态完美。';
    if (s.pain > 0) return '本周记录了疼痛/不适：先暂停引起疼痛的动作，改为无痛范围或休息；持续不缓解请就医。';
    if (s.hard >= 2) return '本周有 2 次以上“太累”：下周把每动作减 1 组或重量降 10–20%，优先睡够、吃够。';
    if (s.strength >= 3 && s.runs >= 2) return '本周完成得很完整：下周按计划继续；达到次数上限的动作，只加最小重量或加 1 组。';
    if (s.strength >= 2) return '本周基本盘保住了：下周争取补上第 3 次力量；跑步保持轻松，不要报复性加量。';
    return '本周完成偏少：下周先保住 2 次力量 + 1 次跑步，把节奏找回来即可。';
  }
  function planWeekLabel(week) { return week > 12 ? '巩固期' : ('第 ' + week + ' 周'); }

  /* ---------- shared render bits ---------- */
  function renderNotice() {
    const n = CONTENT.notice;
    if (!n) return '';
    if (typeof n === 'string') return '<div class="notice-bar">📣 ' + esc(n) + '</div>';
    if (n.text) return '<div class="notice-bar">📣 ' + esc(n.text) + (n.url ? ' <a href="' + esc(n.url) + '" target="_blank" rel="noopener">' + esc(n.label || '查看') + '</a>' : '') + '</div>';
    return '';
  }
  function videoLinks(ex) {
    if (!ex.videos || !ex.videos.length) return '';
    return '<div class="video-row">' + ex.videos.map(v => {
      const ok = /^BV[0-9A-Za-z]+$/.test(v.bvid || '');
      if (!ok) return '';
      return '<button type="button" class="video-btn" data-act="play-video" data-bvid="' + esc(v.bvid) + '" data-title="' + esc(v.title) + '" data-owner="' + esc(v.owner) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg><span>' + esc(v.title) + ' <small>' + esc(v.owner) + ' · ' + esc(v.duration) + '</small></span></button>';
    }).join('') + '</div>';
  }
  function isVideoOpen() {
    const m = $('#videoModal');
    return !!(m && m.classList.contains('open'));
  }
  function openVideo(bvid, title, owner) {
    if (!/^BV[0-9A-Za-z]+$/.test(bvid || '')) { toast('视频链接无效'); return; }
    const modal = $('#videoModal'), frame = $('#videoFrame');
    if (!modal || !frame) return;
    $('#videoTitle').textContent = title || '动作讲解';
    $('#videoMeta').textContent = owner || '';
    $('#videoOpen').href = 'https://www.bilibili.com/video/' + bvid + '/';
    // Official Bilibili embed player: keeps the user inside this PWA, so iOS does not reload the app.
    frame.src = 'https://player.bilibili.com/player.html?bvid=' + encodeURIComponent(bvid) + '&page=1&high_quality=1&danmaku=0';
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }
  function closeVideo() {
    const modal = $('#videoModal'), frame = $('#videoFrame');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    if (frame) frame.src = '';
    document.body.style.overflow = ui.overlay ? 'hidden' : '';
  }
  function warmupBlock(w) {
    if (!w.warmup || !w.warmup.length) return '';
    return '<div class="warmup-box"><h4>热身 5–8 分钟</h4><ul>' + w.warmup.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></div>';
  }

  /* ---------- today ---------- */
  function renderToday() {
    const date = todayYMD();
    const plan = getDayPlan(date);
    const rawWeek = getRawWeek(date);
    const week = getCycleWeek(date);
    const phase = getPhase(rawWeek);
    const log = state.logs[date];
    const done = !!(log && log.status === 'done');
    const stats = weekStats(week);
    let heroTitle = plan.title || '';
    let heroSub = plan.subtitle || '';
    let extra = '';
    let cta = '';

    if (plan.type === 'strength') {
      const w = CONTENT.workouts[plan.key];
      const list = w.exercises.map((ex, i) => {
        const n = recSets(ex, phase);
        const d = isExerciseComplete(log, ex, n);
        return '<div class="ex-preview ' + (d ? 'done' : '') + '"><div class="ex-preview-index">' + (d ? '✓' : (i + 1)) + '</div><div class="ex-preview-body"><div class="ex-preview-name">' + esc(ex.name) + '</div><div class="ex-preview-meta">' + n + ' 组 × ' + esc(ex.reps) + ' · 休 ' + ex.rest + ' 秒 · ' + esc(ex.tool) + '</div></div><div class="ex-preview-right">' + (d ? '已完成' : '待练') + '</div></div>';
      }).join('');
      extra = '<div class="section"><div class="section-head"><div><div class="section-title">今天练什么</div><div class="section-sub">' + esc(w.subtitle) + ' · 共 ' + w.exercises.length + ' 个动作</div></div><span class="pill pill-soft">RIR ' + esc(phase.rir) + '</span></div><div class="ex-preview-list">' + list + '</div></div>';
      cta = '<button type="button" class="btn btn-primary" data-act="start-workout">' + (done ? '查看 / 修改今日记录' : (log ? '继续训练' : '开始训练')) + '</button>';
    } else if (plan.type === 'run') {
      const rp = CONTENT.runPlans[phase.id] || CONTENT.runPlans.base;
      heroTitle = '轻松跑 · ' + rp.distance;
      heroSub = rp.duration + ' · ' + rp.intensity;
      extra = '<div class="section"><div class="card card-soft"><h3>跑步提示</h3><p style="margin-top:6px;font-size:13px">' + esc(rp.note) + '</p><ul class="bullet-list" style="margin-top:8px"><li>跑前：快走 3 分钟 + 动态热身（髋绕环、小腿拉伸）。</li><li>跑中：能说完整句子但不能唱歌；腿酸就改走跑交替。</li><li>跑后：慢走 5 分钟 + 小腿/大腿前后侧拉伸。</li></ul></div></div>';
      cta = '<button type="button" class="btn btn-primary" data-act="record-run">' + (done ? '查看 / 修改跑步记录' : '记录跑步') + '</button>';
    } else {
      extra = '<div class="section"><div class="card card-soft"><h3>' + esc(plan.title) + '</h3><p style="margin-top:6px;font-size:13px">' + esc(plan.note || '休息也是训练的一部分。') + '</p><p class="small muted" style="margin-top:6px">如果今天特别想动：散步 20–30 分钟或做 5 分钟拉伸即可，不要补练力量。</p></div></div>';
    }

    const latest = state.metrics.filter(m => Number.isFinite(Number(m.weight)) && Number(m.weight) > 0).sort((a, b) => a.date.localeCompare(b.date)).slice(-1)[0];
    const badges = '<span class="hero-badge">' + esc(phase.label) + '</span><span class="hero-badge">本周力量 ' + stats.strength + '/3 · 跑 ' + stats.runs + '/2</span>' + (latest ? '<span class="hero-badge">体重 ' + esc(latest.weight) + ' kg</span>' : '') + (done ? '<span class="hero-badge">✓ 今日已完成</span>' : '');
    const hero = '<div class="hero"><div class="eyebrow">' + esc(fmtDateCN(date)) + ' · ' + esc(planWeekLabel(rawWeek)) + '</div><h1>' + esc(heroTitle) + '</h1><p>' + esc(heroSub) + '</p><div class="hero-meta">' + badges + '</div><div class="hero-actions">' + cta + '</div></div>';
    const tip = '<div class="section"><div class="card card-soft"><h3>本阶段提示</h3><p class="small muted" style="margin-top:6px">' + esc(phase.note) + '</p><p class="small muted" style="margin-top:6px">' + esc(CONTENT.meta.disclaimer) + '</p></div></div>';
    const tmr = addDays(date, 1);
    const tp = getDayPlan(tmr);
    const tmrTitle = tp.type === 'run' ? '轻松跑' : tp.title;
    const nextCard = '<div class="section"><div class="card card-soft" style="display:flex;justify-content:space-between;align-items:center;gap:12px"><div><div class="small muted">明日预告 · ' + esc(fmtMD(tmr)) + ' ' + DAY_NAMES[parseYMD(tmr).getDay()] + '</div><strong style="font-size:14px">' + esc(tmrTitle) + '</strong><div class="small muted">' + esc(tp.subtitle || '') + '</div></div><span class="pill pill-light">提前准备</span></div></div>';
    return renderNotice() + hero + extra + tip + nextCard;
  }

  /* ---------- plan ---------- */
  function renderPlan() {
    const rawWeek = getRawWeek(todayYMD());
    const cycle = getCycleWeek(todayYMD());
    const phases = CONTENT.phases.map(p => {
      const cur = rawWeek >= p.weeks[0] && rawWeek <= p.weeks[1];
      const range = p.weeks[0] === p.weeks[1] ? ('第 ' + p.weeks[0] + ' 周') : ('第 ' + p.weeks[0] + '–' + p.weeks[1] + ' 周');
      return '<div class="card phase-card ' + (cur ? 'current' : '') + '"><div class="phase-head"><h3>' + esc(p.label) + '</h3>' + (cur ? '<span class="pill pill-soft">当前</span>' : '') + '</div><div class="phase-meta"><span class="pill pill-light">' + range + '</span><span class="pill pill-light">主项 ' + p.setsMain + ' 组</span><span class="pill pill-light">辅助 ' + p.setsAccessory + ' 组</span><span class="pill pill-light">RIR ' + esc(p.rir) + '</span></div><p>' + esc(p.summary) + '</p><p class="small muted" style="margin-top:4px">' + esc(p.note) + '</p></div>';
    }).join('');
    const extraPhase = rawWeek > 12 ? '<div class="card phase-card current"><div class="phase-head"><h3>巩固期</h3><span class="pill pill-soft">第 13 周起</span></div><p>12 周已完成。可按第 12 周继续，或评估升级器械；也可在“我的”里重设开始日期开启新一轮，历史记录保留。</p></div>' : '';
    const order = [1, 2, 3, 4, 5, 6, 0];
    const todayDow = new Date().getDay();
    const schedule = order.map(dow => {
      const d = CONTENT.schedule[String(dow)];
      return '<div class="week-schedule-row ' + (dow === todayDow ? 'today' : '') + ' ' + (d.type === 'rest' ? 'rest-row' : '') + '"><div class="week-schedule-day">' + DAY_NAMES[dow] + '</div><div><div class="week-schedule-name">' + esc(d.title) + '</div><div class="week-schedule-sub">' + esc(d.subtitle || '') + '</div></div><div>' + (dow === todayDow ? '<span class="pill pill-soft">今天</span>' : '') + '</div></div>';
    }).join('');
    const libs = ['A', 'B', 'C'].map((key, idx) => {
      const w = CONTENT.workouts[key];
      const items = w.exercises.map(ex => '<details class="lib-item"><summary><span>' + esc(ex.name) + '</span><span>' + esc(ex.reps) + ' · ' + esc(ex.tool) + '</span></summary><div class="lib-detail"><ul class="cue-list">' + ex.cues.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul><p style="margin-top:6px"><b>替代/注意：</b>' + esc(ex.alt) + '</p>' + videoLinks(ex) + '</div></details>').join('');
      return '<details class="lib-group" ' + (idx === 0 ? 'open' : '') + '><summary>' + esc(w.name) + ' · ' + esc(w.subtitle) + '</summary><div class="lib-body">' + items + '</div></details>';
    }).join('');
    const faq = CONTENT.faq.map(f => '<details class="lib-item"><summary><span>' + esc(f.q) + '</span></summary><div class="lib-detail"><p>' + esc(f.a) + '</p></div></details>').join('');
    return '<div class="section"><div class="section-title">12 周计划<small>每周 3 次力量 + 2 次轻松跑</small></div><div class="section-sub">不用追完美，一次只改一个变量。</div><div style="margin-top:10px">' + phases + extraPhase + '</div></div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">每周安排</div><div class="section-sub">周六力量 C，周日完全休息</div></div></div><div class="week-schedule">' + schedule + '</div></div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">动作库</div><div class="section-sub">点开看要点与视频讲解</div></div></div>' + libs + '</div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">常见问题</div></div></div><div class="card">' + faq + '</div></div>';
  }

  /* ---------- diet ---------- */
  function renderDiet() {
    const n = CONTENT.nutrition;
    const principles = '<ul class="bullet-list">' + n.principles.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    const meals = n.mealTemplate.map(m => '<div class="meal-card"><div class="meal-time">' + esc(m.time) + '</div><div class="meal-title">' + esc(m.title) + '</div><div class="meal-example">' + esc(m.example) + '</div><div class="meal-protein">' + esc(m.protein) + '</div></div>').join('');
    const picks = '<div class="pick-list">' + n.takeawayPicks.map(p => '<div class="pick-item"><div class="pick-head"><strong>' + esc(p.name) + '</strong><span>' + esc(p.protein) + '</span></div><p>' + esc(p.order) + '</p></div>').join('') + '</div>';
    const supps = n.supplements.map(s => '<div class="card supp-card" style="margin-top:8px"><div class="supp-head"><strong>' + esc(s.name) + '</strong><span class="pill ' + (s.priority.indexOf('推荐') === 0 ? 'pill-soft' : 'pill-light') + '">' + esc(s.priority) + '</span></div><p><b>用法：</b>' + esc(s.dose) + '</p><p>' + esc(s.why) + '</p><p class="muted">' + esc(s.note) + '</p></div>').join('');
    const sample = n.sampleDay.map(x => '<div class="sample-row"><b>' + esc(x.time) + '</b><span>' + esc(x.text) + '</span></div>').join('');
    return '<div class="section"><div class="card diet-hero"><span class="pill pill-orange">饮食落地方案</span><h2 style="font-size:22px;line-height:1.3;margin-top:9px">' + esc(n.headline) + '</h2><div class="diet-stat"><strong>' + esc(n.proteinTarget.split('（')[0]) + '</strong></div><p class="small muted" style="margin-top:2px">1.6–2.0 g/kg · 分 3–4 餐 · 每餐 20–40 g</p><p style="margin-top:8px;font-size:13px">' + esc(n.calorieTarget) + '</p><p class="small muted" style="margin-top:6px">' + esc(n.lead) + '</p></div></div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">3 个蛋白锚点</div><div class="section-sub">不用顿顿称重</div></div></div><div class="card">' + principles + '</div></div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">一日模板</div><div class="section-sub">按你的外卖场景</div></div></div>' + meals + '</div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">外卖怎么点</div><div class="section-sub">蛋白为估算，按份量调整</div></div></div>' + picks + '</div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">一日示例</div><div class="section-sub">约 110–135 g 蛋白</div></div></div><div class="card">' + sample + '<p class="small muted" style="margin-top:8px">' + esc(n.total) + '</p></div></div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">补剂怎么买</div><div class="section-sub">先食物，后补剂</div></div></div>' + supps + '<div class="card card-warn" style="margin-top:10px"><h3>不用买</h3><p style="margin-top:6px;font-size:13px">' + n.doNotBuy.map(esc).join(' · ') + '</p><p class="small muted" style="margin-top:8px">' + esc(n.important) + '</p></div></div>';
  }

  /* ---------- progress ---------- */
  function sparkline(metrics, key, color, unit) {
    const vals = metrics.map(m => ({ date: m.date, v: Number(m[key]) })).filter(x => Number.isFinite(x.v) && x.v > 0).sort((a, b) => a.date.localeCompare(b.date)).slice(-12);
    if (vals.length < 2) return '<p class="muted small" style="margin-top:8px">记录至少 2 次后显示趋势。</p>';
    const w = 300, h = 76, padX = 8, padY = 10;
    const min = Math.min.apply(null, vals.map(x => x.v));
    const max = Math.max.apply(null, vals.map(x => x.v));
    const span = (max - min) || 1;
    const xs = i => padX + i * (w - 2 * padX) / (vals.length - 1);
    const ys = v => h - padY - ((v - min) / span) * (h - 2 * padY);
    const pts = vals.map((x, i) => xs(i).toFixed(1) + ',' + ys(x.v).toFixed(1)).join(' ');
    const last = vals[vals.length - 1];
    return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" role="img" aria-label="' + key + '趋势"><polyline points="' + pts + '" fill="none" stroke="' + color + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="' + xs(vals.length - 1).toFixed(1) + '" cy="' + ys(last.v).toFixed(1) + '" r="3.5" fill="' + color + '"/></svg><div class="small muted">最近 ' + vals.length + ' 次：' + esc(vals[0].v) + ' → ' + esc(last.v) + ' ' + unit + '（' + fmtMD(last.date) + '）</div>';
  }
  function renderProgress() {
    const date = todayYMD();
    const rawWeek = getRawWeek(date);
    const week = getCycleWeek(date);
    const phase = getPhase(rawWeek);
    const stats = weekStats(week);
    const metrics = state.metrics.slice().sort((a, b) => a.date.localeCompare(b.date));
    const latestW = metrics.filter(m => Number.isFinite(Number(m.weight)) && Number(m.weight) > 0).slice(-1)[0];
    const latestWaist = metrics.filter(m => Number.isFinite(Number(m.waist)) && Number(m.waist) > 0).slice(-1)[0];
    const weeks = [];
    for (let w = 1; w <= 12; w++) {
      const s = weekStats(w);
      const dots = '<span class="wdot str ' + (s.strength >= 1 ? 'done' : '') + '"></span><span class="wdot str ' + (s.strength >= 2 ? 'done' : '') + '"></span><span class="wdot str ' + (s.strength >= 3 ? 'done' : '') + '"></span><span class="wdot run ' + (s.runs >= 1 ? 'done' : '') + '"></span><span class="wdot run ' + (s.runs >= 2 ? 'done' : '') + '"></span>';
      const status = w === week ? '本周' : (w < week ? (s.strength + s.runs > 0 ? s.strength + ' 力量 · ' + s.runs + ' 跑' : '未记录') : '待开始');
      weeks.push('<div class="week-cell ' + (w === week ? 'current' : '') + '"><div class="week-cell-name">第 ' + w + ' 周</div><div class="week-dots">' + dots + '<span class="wdot-note">' + s.strength + '/3 力量 · ' + s.runs + '/2 跑</span></div><div class="week-cell-status">' + status + '</div></div>');
    }
    const metricHistory = metrics.slice().reverse().slice(0, 8).map(m => '<div class="history-item"><span><b>' + fmtDateCN(m.date) + '</b></span><span>' + (m.weight ? '体重 ' + esc(m.weight) + ' kg' : '') + (m.weight && m.waist ? ' · ' : '') + (m.waist ? '腰围 ' + esc(m.waist) + ' cm' : '') + '</span></div>').join('');
    const recent = Object.keys(state.logs).filter(d => state.logs[d] && state.logs[d].status === 'done').sort().reverse().slice(0, 8).map(d => {
      const plan = getDayPlan(d); const log = state.logs[d];
      return '<div class="history-item"><span><b>' + fmtDateCN(d) + '</b> · ' + esc(plan.short || plan.title) + '</span><span>' + esc(FEEL_LABEL[log.feel] || '刚好') + '</span></div>';
    }).join('');
    const weekLabel = planWeekLabel(rawWeek);
    return '<div class="section"><div class="card suggestion-card"><div class="section-head" style="margin-bottom:4px"><div><div class="section-title">本周复盘<small>' + esc(weekLabel) + ' · ' + esc(phase.label) + '</small></div></div><span class="pill pill-soft">每周建议</span></div><p style="font-size:13.5px">' + esc(weekSuggestion(week)) + '</p><p class="small muted" style="margin-top:6px">本周已记录：力量 ' + stats.strength + '/' + stats.strengthTarget + ' · 跑步 ' + stats.runs + '/' + stats.runTarget + ' · 平均 RIR ' + avgRir(stats) + '</p></div></div>' +
      '<div class="section"><div class="stat-grid"><div class="stat-card"><div class="stat-num">' + stats.strength + '<small>/3</small></div><div class="stat-label">本周力量</div></div><div class="stat-card"><div class="stat-num">' + stats.runs + '<small>/2</small></div><div class="stat-label">本周跑步</div></div><div class="stat-card"><div class="stat-num">' + (latestW ? esc(latestW.weight) : '—') + '<small>' + (latestW ? 'kg' : '') + '</small></div><div class="stat-label">最近体重</div></div></div></div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">12 周足迹</div><div class="section-sub">圆点依次代表 3 次力量、2 次跑步</div></div></div><div class="weeks-list">' + weeks.join('') + '</div></div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">体重与腰围</div><div class="section-sub">晨起、同一条件记录更稳</div></div></div><div class="card"><div class="metric-form"><div class="field"><label for="metricDate">日期</label><input id="metricDate" type="date" value="' + date + '"></div><div class="field"><label for="metricWeight">体重 (kg)</label><input id="metricWeight" type="text" inputmode="decimal" placeholder="如 73.0" value="' + (latestW && latestW.date === date ? esc(latestW.weight) : '') + '"></div><div class="field"><label for="metricWaist">腰围 (cm)</label><input id="metricWaist" type="text" inputmode="decimal" placeholder="如 80.0" value="' + (latestWaist && latestWaist.date === date ? esc(latestWaist.waist) : '') + '"></div></div><div class="btn-row" style="margin-top:10px"><button type="button" class="btn btn-primary btn-sm" data-act="save-metric">记录</button><span class="small muted" style="align-self:center">BIA 体脂率只作趋势参考</span></div></div>' +
      '<div class="card chart-card" style="margin-top:10px"><div class="chart-head"><strong>体重趋势</strong><span>' + (latestW ? '最近 ' + esc(latestW.weight) + ' kg' : '暂无') + '</span></div>' + sparkline(metrics, 'weight', '#1f6b54', 'kg') + '</div>' +
      '<div class="card chart-card" style="margin-top:10px"><div class="chart-head"><strong>腰围趋势</strong><span>' + (latestWaist ? '最近 ' + esc(latestWaist.waist) + ' cm' : '暂无') + '</span></div>' + sparkline(metrics, 'waist', '#c26a35', 'cm') + '</div>' +
      (metricHistory ? '<div class="history-list" style="margin-top:10px">' + metricHistory + '</div>' : '') + '</div>' +
      '<div class="section"><div class="section-head"><div><div class="section-title">最近打卡</div><div class="section-sub">力量 / 跑步</div></div></div>' + (recent ? '<div class="history-list">' + recent + '</div>' : '<div class="card card-soft"><p class="small muted">还没有完成记录。完成第一次训练后会显示在这里。</p></div>') + '</div>';
  }

  /* ---------- me ---------- */
  function renderMe() {
    const backups = getBackups();
    const backupHtml = backups.length ? backups.map((b, i) => '<div class="backup-item"><div><strong>' + esc(b.reason || '备份') + '</strong><div class="backup-meta">' + esc(b.time ? new Date(b.time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '') + '</div></div><button type="button" class="btn btn-ghost btn-sm" data-act="restore-backup" data-index="' + i + '">恢复</button></div>').join('') : '<p class="small muted">暂无备份。每天打开会自动备份一次，最多保留 5 份。</p>';
    const rawWeek = getRawWeek(todayYMD());
    return '<div class="section"><div class="card"><div class="section-head" style="margin-bottom:6px"><div><div class="section-title">我的计划</div><div class="section-sub">' + esc(CONTENT.meta.profile) + '</div></div><span class="pill pill-soft">' + esc(planWeekLabel(rawWeek)) + '</span></div><div class="setting-row"><div class="grow"><strong>开始日期</strong><p>决定现在是第几周；修改不会删除打卡记录</p></div></div><div class="field" style="margin-bottom:10px"><input id="startDateInput" type="date" value="' + esc(state.startDate) + '"></div><div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-act="save-start">保存日期</button><button type="button" class="btn btn-ghost btn-sm" data-act="start-today">设为本周一</button></div><p class="small muted" style="margin-top:8px">已确认配置：一对哑铃共 20 kg（每只 10 kg）· 居家 · 瑜伽垫 · 无稳固椅子 · 可购置弹力带。计划默认动作不依赖椅子。</p></div></div>' +
      '<div class="section"><div class="card"><h3>数据与备份</h3><p class="small muted" style="margin-top:4px">数据只保存在本机浏览器；换手机或清缓存前请先导出。</p><div class="btn-row" style="margin-top:10px"><button type="button" class="btn btn-primary btn-sm" data-act="export">导出备份文件</button><button type="button" class="btn btn-secondary btn-sm" data-act="backup">立即备份</button><button type="button" class="btn btn-secondary btn-sm" data-act="import">导入（合并）</button><input id="importFile" type="file" accept="application/json,.json" hidden></div><div style="margin-top:12px">' + backupHtml + '</div><div class="btn-row" style="margin-top:12px"><button type="button" class="btn btn-ghost btn-sm" data-act="check-content">检查内容更新</button><button type="button" class="btn btn-danger btn-sm" data-act="clear">清空本机数据</button></div><p class="small muted" style="margin-top:8px">内容版本：' + esc(CONTENT.version) + '</p></div></div>' +
      '<div class="section"><div class="card card-soft"><h3>安装到手机</h3><ul class="bullet-list" style="margin-top:6px"><li><b>iPhone：</b>Safari 打开本页 → 底部“分享” → “添加到主屏幕” → 添加。</li><li><b>Android：</b>Chrome 打开本页 → 右上角菜单 → “添加到主屏幕 / 安装应用”。</li><li><b>离线：</b>首次打开并联网后会自动缓存页面；之后没网也能打开，内容更新后重新打开生效。</li></ul></div></div>' +
      '<div class="section"><div class="card card-soft"><h3>使用提醒</h3><ul class="bullet-list" style="margin-top:6px"><li>动作出现刺痛、关节痛、撕裂感或肿胀：立即停止该动作；休息 2–3 天仍不缓解请就医。</li><li>肌肉酸胀（延迟性酸痛）常见于训练后 12–24 小时，可轻量活动；不要硬顶。</li><li>每组保留 2–3 次余力（RIR），动作质量优先；加重量一次只加最小档。</li><li>本应用是健身建议，不构成医疗诊断。</li></ul></div></div>';
  }

  /* ---------- render root ---------- */
  function render() {
    if (!CONTENT || !state) return;
    const rawWeek = getRawWeek(todayYMD());
    const week = getCycleWeek(todayYMD());
    const phase = getPhase(rawWeek);
    const pill = $('#weekPill');
    if (pill) pill.textContent = planWeekLabel(rawWeek);
    const sub = $('#brandSub');
    if (sub) sub.textContent = (rawWeek > 12 ? '巩固期' : ('第 ' + week + ' 周')) + ' · ' + phase.label;
    const view = $('#view');
    if (!view) return;
    if (ui.tab === 'today') view.innerHTML = renderToday();
    else if (ui.tab === 'plan') view.innerHTML = renderPlan();
    else if (ui.tab === 'diet') view.innerHTML = renderDiet();
    else if (ui.tab === 'progress') view.innerHTML = renderProgress();
    else view.innerHTML = renderMe();
    $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === ui.tab));
  }
  function renderLoadError() {
    const view = $('#view');
    if (!view) return;
    view.innerHTML = '<div class="card card-warn" style="margin-top:20px"><h3>计划内容没有加载成功</h3><p style="margin-top:6px;font-size:13px">可能是首次打开时断网，或 content.json 暂时不可用。请联网后重试。</p><button type="button" class="btn btn-primary btn-sm" style="margin-top:10px" data-act="retry-load">重新加载</button></div>';
  }
  function switchTab(tab) {
    if (!CONTENT) return;
    ui.tab = tab;
    saveUI();
    render();
    window.scrollTo(0, 0);
  }

  /* ---------- overlay ---------- */
  function showOverlayChrome() {
    const overlay = $('#overlay');
    if (!overlay) return;
    overlay.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');
    document.body.classList.add('overlay-open');
    document.body.style.overflow = 'hidden';
  }
  function openOverlay(type) {
    if (!CONTENT) return;
    const date = todayYMD();
    ensureLog(date);
    if (type === 'workout') {
      const plan = getDayPlan(date);
      if (plan.type !== 'strength') return;
      const phase = getPhase(getRawWeek(date));
      const exs = CONTENT.workouts[plan.key].exercises;
      let idx = 0;
      if (state.logs[date].status !== 'done') {
        for (let i = 0; i < exs.length; i++) {
          if (!isExerciseComplete(state.logs[date], exs[i], recSets(exs[i], phase))) { idx = i; break; }
          idx = exs.length - 1;
        }
      }
      ui.overlay = { type: 'workout', exIndex: idx };
    } else {
      ui.overlay = { type: 'run' };
    }
    saveState();
    saveUI();
    renderOverlay();
    showOverlayChrome();
  }
  function closeOverlay() {
    clearTimeout(saveTimer);
    saveState();
    stopTimer();
    ui.overlay = null;
    saveUI();
    const overlay = $('#overlay');
    if (overlay) {
      overlay.classList.remove('open');
      overlay.setAttribute('aria-hidden', 'true');
      overlay.innerHTML = '';
    }
    document.body.style.overflow = '';
    document.body.classList.remove('overlay-open');
    render();
  }
  function currentWorkoutContext() {
    const date = todayYMD();
    const plan = getDayPlan(date);
    const rawWeek = getRawWeek(date);
    const phase = getPhase(rawWeek);
    const w = CONTENT.workouts[plan.key];
    return { date: date, plan: plan, rawWeek: rawWeek, phase: phase, w: w, exs: w.exercises, idx: ui.overlay ? ui.overlay.exIndex : 0 };
  }
  function renderOverlay() {
    const overlay = $('#overlay');
    if (!overlay || !ui.overlay) return;
    if (ui.overlay.type === 'workout') overlay.innerHTML = renderWorkoutOverlay();
    else overlay.innerHTML = renderRunOverlay();
  }
  function renderWorkoutOverlay() {
    const ctx = currentWorkoutContext();
    const date = ctx.date, w = ctx.w, phase = ctx.phase, exs = ctx.exs;
    const idx = Math.max(0, Math.min(exs.length - 1, ctx.idx));
    const ex = exs[idx];
    const log = ensureLog(date);
    const n = recSets(ex, phase);
    const sets = ensureSets(log, ex, n);
    const doneCount = sets.filter(s => s.done).length;
    const progress = exs.map((e, i) => {
      const complete = isExerciseComplete(log, e, recSets(e, phase));
      return '<button type="button" class="' + (complete ? 'done ' : '') + (i === idx ? 'current' : '') + '" data-act="goto-ex" data-index="' + i + '" aria-label="动作 ' + (i + 1) + '"></button>';
    }).join('');
    const rows = sets.map((s, i) => '<div class="set-row ' + (s.done ? 'done' : '') + '"><input class="set-check" type="checkbox" ' + (s.done ? 'checked' : '') + ' data-set-field="done" data-exid="' + esc(ex.id) + '" data-set="' + i + '" aria-label="第 ' + (i + 1) + ' 组完成"><input class="set-input" type="text" inputmode="decimal" value="' + esc(s.w) + '" placeholder="' + esc(ex.loadHint) + '" data-set-field="w" data-exid="' + esc(ex.id) + '" data-set="' + i + '" aria-label="第 ' + (i + 1) + ' 组重量"><input class="set-input" type="text" inputmode="decimal" value="' + esc(s.r) + '" placeholder="' + esc(ex.reps.split('/')[0]) + '" data-set-field="r" data-exid="' + esc(ex.id) + '" data-set="' + i + '" aria-label="第 ' + (i + 1) + ' 组次数"><input class="set-input" type="text" inputmode="decimal" value="' + esc(s.rir) + '" placeholder="' + esc(phase.rir) + '" data-set-field="rir" data-exid="' + esc(ex.id) + '" data-set="' + i + '" aria-label="第 ' + (i + 1) + ' 组 RIR"></div>').join('');
    const feelButtons = ['easy', 'ok', 'hard'].map(f => '<button type="button" class="feel-btn ' + (log.feel === f ? 'active' : '') + '" data-act="feel" data-feel="' + f + '">' + FEEL_LABEL[f] + '</button>').join('');
    const body = '<div class="ex-progress" aria-hidden="true">' + progress + '</div>' +
      '<div class="ex-head"><div><div class="ex-num">动作 ' + (idx + 1) + ' / ' + exs.length + ' · ' + (ex.main ? '主项' : '辅助') + '</div><h2>' + esc(ex.name) + '</h2></div><span class="pill ' + (ex.tool === '弹力带' ? 'pill-orange' : 'pill-soft') + '">' + esc(ex.tool) + '</span></div>' +
      '<div class="ex-prescription"><div class="pres-chip"><small>组数</small><strong>' + n + ' 组</strong></div><div class="pres-chip"><small>次数</small><strong>' + esc(ex.reps) + '</strong></div><div class="pres-chip"><small>组间休息</small><strong>' + ex.rest + ' 秒</strong></div><div class="pres-chip"><small>目标 RIR</small><strong>' + esc(phase.rir) + '</strong></div></div>' +
      '<p class="ex-hint">重量记录：' + esc(ex.loadLabel) + '；次数：' + esc(ex.reps) + '。RIR = 做完还能标准做几次；前 8 周不要练到力竭。</p>' +
      '<div class="sets"><div class="set-head"><div>完成</div><div>重量</div><div>次数</div><div>RIR</div></div>' + rows + '<div class="set-actions"><span class="set-count" id="setCount">已完成 ' + doneCount + ' / ' + sets.length + ' 组</span><button type="button" class="btn btn-ghost btn-sm" data-act="add-set">+ 加一组</button></div></div>' +
      '<div class="rest-btn-row"><button type="button" class="btn btn-secondary btn-sm" data-act="rest" data-sec="' + ex.rest + '">休息 ' + ex.rest + ' 秒</button><span class="small muted" style="align-self:center">点一下开始倒计时</span></div>' +
      '<div class="cue-box"><h4>动作要点</h4><ul class="cue-list">' + ex.cues.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul></div>' +
      '<div class="alt-box"><b>替代 / 不适时：</b>' + esc(ex.alt) + '</div>' +
      videoLinks(ex) +
      '<div class="feel-box"><span class="small muted">今天练完的感觉</span><div class="feel-row">' + feelButtons + '</div></div>' +
      '<textarea class="note-area" data-note placeholder="备注（疼痛/状态/今天加了重量…）">' + esc(log.note) + '</textarea>';
    const foot = '<button type="button" class="btn btn-ghost" data-act="prev-ex" ' + (idx === 0 ? 'disabled' : '') + '>上一项</button>' + (idx < exs.length - 1 ? '<button type="button" class="btn btn-primary" data-act="next-ex">下一项</button>' : '<button type="button" class="btn btn-primary" data-act="finish-workout">完成训练</button>');
    return '<div class="overlay-inner"><div class="overlay-top"><div class="overlay-title">' + esc(w.name) + ' · 训练模式<small>' + esc(planWeekLabel(ctx.rawWeek)) + ' · ' + esc(phase.label) + ' · ' + esc(w.subtitle) + '</small></div><button type="button" class="overlay-close" data-act="close-overlay" aria-label="关闭">×</button></div><div class="overlay-body">' + (idx === 0 ? warmupBlock(w) : '') + body + '</div><div class="overlay-footer">' + foot + '</div></div>';
  }
  function renderRunOverlay() {
    const date = todayYMD();
    const rawWeek = getRawWeek(date);
    const phase = getPhase(rawWeek);
    const rp = CONTENT.runPlans[phase.id] || CONTENT.runPlans.base;
    const log = ensureLog(date);
    const run = log.run || {};
    const feelButtons = ['easy', 'ok', 'hard'].map(f => '<button type="button" class="feel-btn ' + (log.feel === f ? 'active' : '') + '" data-act="feel" data-feel="' + f + '">' + FEEL_LABEL[f] + '</button>').join('');
    const body = '<div class="card card-warn run-hero"><span class="pill pill-orange">轻松跑 · 有氧</span><div class="run-distance" style="margin-top:8px">' + esc(rp.distance) + '</div><p class="small muted" style="margin-top:4px">' + esc(rp.duration) + ' · ' + esc(rp.intensity) + '</p><p style="margin-top:8px;font-size:13px">' + esc(rp.note) + '</p></div>' +
      '<div class="run-form"><div class="field"><label for="runDist">距离 (km)</label><input id="runDist" type="text" inputmode="decimal" placeholder="如 4.0" value="' + esc(run.distance || '') + '" data-run-field="distance"></div><div class="field"><label for="runDur">时长 (分钟)</label><input id="runDur" type="text" inputmode="decimal" placeholder="如 30" value="' + esc(run.duration || '') + '" data-run-field="duration"></div><div class="field wide"><label>感觉</label><div class="feel-row">' + feelButtons + '</div></div><div class="field wide"><label for="runNote">备注</label><textarea id="runNote" class="note-area" style="margin-top:0" data-note placeholder="路线、配速、腿的感觉…">' + esc(log.note || '') + '</textarea></div></div>' +
      '<div class="alt-box" style="margin-top:10px"><b>受伤/腿很酸时：</b>改为 20 分钟走跑交替或快走；疼痛就不要跑。</div>';
    return '<div class="overlay-inner"><div class="overlay-top"><div class="overlay-title">轻松跑<small>' + esc(planWeekLabel(rawWeek)) + ' · ' + esc(phase.label) + '</small></div><button type="button" class="overlay-close" data-act="close-overlay" aria-label="关闭">×</button></div><div class="overlay-body">' + body + '</div><div class="overlay-footer"><button type="button" class="btn btn-ghost" data-act="close-overlay">先不记</button><button type="button" class="btn btn-primary" data-act="finish-run">完成跑步打卡</button></div></div>';
  }

  /* ---------- overlay events ---------- */
  function onOverlayClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'close-overlay') { closeOverlay(); return; }
    if (!ui.overlay) return;
    const date = todayYMD();
    if (act === 'feel') {
      const log = ensureLog(date);
      log.feel = el.dataset.feel || 'ok';
      saveSoon();
      $$('.feel-btn', $('#overlay')).forEach(b => b.classList.toggle('active', b.dataset.feel === log.feel));
      return;
    }
    if (act === 'rest') { startRest(Number(el.dataset.sec) || 60); return; }
    if (ui.overlay.type !== 'workout') return;
    const ctx = currentWorkoutContext();
    if (act === 'goto-ex') {
      saveState(); ui.overlay.exIndex = Math.max(0, Math.min(ctx.exs.length - 1, Number(el.dataset.index) || 0)); saveUI(); renderOverlay(); return;
    }
    if (act === 'prev-ex') {
      saveState(); ui.overlay.exIndex = Math.max(0, ctx.idx - 1); saveUI(); renderOverlay(); return;
    }
    if (act === 'next-ex') {
      saveState(); ui.overlay.exIndex = Math.min(ctx.exs.length - 1, ctx.idx + 1); saveUI(); renderOverlay(); return;
    }
    if (act === 'add-set') {
      const log = ensureLog(date);
      const sets = ensureSets(log, ctx.exs[ctx.idx], recSets(ctx.exs[ctx.idx], ctx.phase));
      sets.push({ w: '', r: '', rir: '', done: false });
      saveState(); renderOverlay(); toast('已加一组'); return;
    }
    if (act === 'finish-workout') {
      const log = ensureLog(date);
      log.status = 'done';
      log.completedAt = new Date().toISOString();
      clearTimeout(saveTimer); saveState();
      closeOverlay();
      toast('今日训练已完成，做得好！');
    }
  }
  function onOverlayField(e) {
    if (!ui.overlay) return;
    const t = e.target;
    const date = todayYMD();
    if (t.matches('[data-set-field]')) {
      const log = ensureLog(date);
      const exId = t.dataset.exid, setIdx = Number(t.dataset.set), field = t.dataset.setField;
      if (!log.exercises[exId]) return;
      const sets = log.exercises[exId].sets || [];
      if (!sets[setIdx]) return;
      if (field === 'done') {
        sets[setIdx].done = !!t.checked;
        const row = t.closest('.set-row');
        if (row) row.classList.toggle('done', !!t.checked);
        const countEl = $('#setCount');
        if (countEl) countEl.textContent = '已完成 ' + sets.filter(s => s.done).length + ' / ' + sets.length + ' 组';
      } else {
        sets[setIdx][field] = t.value;
      }
      saveSoon();
      return;
    }
    if (t.matches('[data-run-field]')) {
      const log = ensureLog(date);
      log.run[t.dataset.runField] = t.value;
      saveSoon();
      return;
    }
    if (t.matches('[data-note]')) {
      const log = ensureLog(date);
      log.note = t.value;
      saveSoon();
    }
  }
  function finishRun() {
    const date = todayYMD();
    const log = ensureLog(date);
    log.status = 'done';
    log.completedAt = new Date().toISOString();
    clearTimeout(saveTimer); saveState();
    closeOverlay();
    toast('跑步已记录');
  }
  function onOverlayClickRun(e) {
    const el = e.target.closest('[data-act]');
    if (el && el.dataset.act === 'finish-run') finishRun();
  }

  /* ---------- timer ---------- */
  function startRest(sec) {
    stopTimer();
    ui.timer.total = sec; ui.timer.left = sec;
    const bar = $('#restTimer');
    if (!bar) return;
    bar.hidden = false;
    $('#restCount').textContent = clock(sec);
    ui.timer.id = setInterval(() => {
      ui.timer.left -= 1;
      if (ui.timer.left <= 0) {
        stopTimer();
        beep();
        if (navigator.vibrate) { try { navigator.vibrate(200); } catch (e) { /* ignore */ } }
        toast('休息结束，开始下一组');
      } else {
        $('#restCount').textContent = clock(ui.timer.left);
      }
    }, 1000);
  }
  function stopTimer() {
    if (ui.timer.id) { clearInterval(ui.timer.id); ui.timer.id = null; }
    const bar = $('#restTimer');
    if (bar) bar.hidden = true;
  }
  function beep() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      const o = ac.createOscillator(); const g = ac.createGain();
      o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.07;
      o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + 0.18);
      setTimeout(() => { try { ac.close(); } catch (e) { /* ignore */ } }, 500);
    } catch (e) { /* ignore */ }
  }

  /* ---------- view events ---------- */
  function saveMetric() {
    const date = ($('#metricDate') && $('#metricDate').value) || todayYMD();
    const wRaw = $('#metricWeight') ? $('#metricWeight').value.trim() : '';
    const waistRaw = $('#metricWaist') ? $('#metricWaist').value.trim() : '';
    if (wRaw === '' && waistRaw === '') { toast('请至少填体重或腰围'); return; }
    const w = wRaw === '' ? null : Number(wRaw);
    const waist = waistRaw === '' ? null : Number(waistRaw);
    if ((w !== null && (!Number.isFinite(w) || w <= 0)) || (waist !== null && (!Number.isFinite(waist) || waist <= 0))) { toast('请输入有效数字'); return; }
    let rec = state.metrics.find(m => m.date === date);
    if (!rec) { rec = { date: date }; state.metrics.push(rec); }
    if (w !== null) rec.weight = w; if (waist !== null) rec.waist = waist;
    state.metrics.sort((a, b) => a.date.localeCompare(b.date));
    saveState(); render(); toast('已记录 ' + fmtMD(date));
  }
  function exportData() {
    const data = { app: APP, schemaVersion: 1, exportedAt: new Date().toISOString(), state: state };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'jingsu12-backup-' + todayYMD() + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    toast('已导出备份文件');
  }
  function mergeImported(incoming) {
    if (!incoming || typeof incoming !== 'object') throw new Error('文件格式不正确');
    if (incoming.state && typeof incoming.state === 'object') incoming = incoming.state;
    if (!incoming.logs && !incoming.metrics) throw new Error('不是劲塑 12 的备份');
    if (incoming.logs && typeof incoming.logs === 'object') {
      Object.keys(incoming.logs).forEach(d => {
        const nw = normalizeState({ startDate: state.startDate, logs: { [d]: incoming.logs[d] }, metrics: [] }).logs[d];
        state.logs[d] = nw;
      });
    }
    if (Array.isArray(incoming.metrics)) {
      const map = {};
      state.metrics.concat(incoming.metrics).forEach(m => { if (m && m.date) map[m.date] = m; });
      state.metrics = Object.keys(map).sort().map(k => map[k]);
    }
    if (incoming.startDate && /^\d{4}-\d{2}-\d{2}$/.test(incoming.startDate)) state.startDate = incoming.startDate;
  }
  function onImportFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const obj = JSON.parse(String(reader.result || ''));
        backupNow('导入前自动备份');
        mergeImported(obj);
        saveState(); render();
        toast('导入成功（同一天以文件为准）');
      } catch (err) { toast('导入失败：' + (err.message || '格式不正确')); }
      e.target.value = '';
    };
    reader.readAsText(f);
  }
  async function onViewClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'start-workout') { openOverlay('workout'); return; }
    if (act === 'record-run') { openOverlay('run'); return; }
    if (act === 'retry-load') { location.reload(); return; }
    if (act === 'save-metric') { saveMetric(); return; }
    if (act === 'export') { exportData(); return; }
    if (act === 'backup') { backupNow('手动备份'); render(); toast('已备份当前数据'); return; }
    if (act === 'import') { const f = $('#importFile'); if (f) f.click(); return; }
    if (act === 'restore-backup') {
      const arr = getBackups(); const b = arr[Number(el.dataset.index)];
      if (!b || !b.data) { toast('备份不存在'); return; }
      if (!confirm('用这份备份覆盖当前数据吗？（恢复前会自动备份当前状态）')) return;
      backupNow('恢复备份前');
      state = normalizeState(JSON.parse(JSON.stringify(b.data)));
      saveState(); render(); toast('已恢复备份');
      return;
    }
    if (act === 'clear') {
      if (!confirm('确定清空本机所有打卡、体重和围度记录吗？')) return;
      if (!confirm('再次确认：清空后只能从备份恢复。')) return;
      backupNow('清空前自动备份');
      state = freshState(); saveState(); render(); toast('已清空，可在备份中恢复');
      return;
    }
    if (act === 'save-start') {
      const v = $('#startDateInput') ? $('#startDateInput').value : '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { toast('请选择有效日期'); return; }
      state.startDate = v; saveState(); render(); toast('开始日期已更新');
      return;
    }
    if (act === 'start-today') {
      state.startDate = mondayOfWeek(); saveState(); render(); toast('已从本周一开始（历史保留）');
      return;
    }
    if (act === 'check-content') { await refreshContent(); return; }
  }

  /* ---------- SW / cache ---------- */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    const doRegister = () => {
      navigator.serviceWorker.register('./sw.js').then(reg => {
        if (reg.waiting) showUpdate();
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate();
          });
        });
      }).catch(err => console.warn('SW register failed', err));
    };
    if (document.readyState === 'complete') doRegister();
    else window.addEventListener('load', doRegister, { once: true });
  }
  function showUpdate() {
    const bar = $('#updateBar');
    if (bar) bar.hidden = false;
  }
  function warmCache() {
    if (!('caches' in window) || !navigator.onLine) return;
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)).catch(() => { /* ignore */ });
  }

  /* ---------- init ---------- */
  function bindGlobal() {
    const tabbar = $('#tabbar');
    if (tabbar) tabbar.addEventListener('click', e => {
      const b = e.target.closest('[data-tab]');
      if (b) switchTab(b.dataset.tab);
    });
    const view = $('#view');
    if (view) {
      view.addEventListener('click', onViewClick);
      view.addEventListener('change', e => { if (e.target && e.target.id === 'importFile') onImportFile(e); });
    }
    const overlay = $('#overlay');
    if (overlay) {
      overlay.addEventListener('click', e => { onOverlayClick(e); onOverlayClickRun(e); });
      overlay.addEventListener('input', onOverlayField);
      overlay.addEventListener('change', onOverlayField);
    }
    const skip = $('#restSkip');
    if (skip) skip.addEventListener('click', stopTimer);
    const reload = $('#reloadBtn');
    if (reload) reload.addEventListener('click', () => location.reload());
    const vmodal = $('#videoModal');
    if (vmodal) vmodal.addEventListener('click', e => { if (e.target === vmodal) closeVideo(); });
    const vclose = $('#videoClose');
    if (vclose) vclose.addEventListener('click', closeVideo);
    document.addEventListener('click', e => {
      const v = e.target.closest('[data-act="play-video"]');
      if (v) { e.preventDefault(); e.stopPropagation(); openVideo(v.dataset.bvid, v.dataset.title, v.dataset.owner); }
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (isVideoOpen()) closeVideo();
      else if (ui.overlay) closeOverlay();
    });
  }
  async function init() {
    state = loadState();
    bindGlobal();
    const hadCache = !!readCachedContent();
    try { await loadContent(); }
    catch (e) { console.warn(e); renderLoadError(); return; }
    maybeDailyBackup();
    loadUI();
    document.title = CONTENT.meta.title + ' · 男性哑铃塑形计划';
    render();
    // If iOS reloaded the page while a workout/run overlay was open, put the user back where they were.
    if (ui.overlay) {
      const plan = getDayPlan(todayYMD());
      const ok = (ui.overlay.type === 'workout' && plan.type === 'strength') || (ui.overlay.type === 'run' && plan.type === 'run');
      if (ok) {
        ensureLog(todayYMD());
        renderOverlay();
        showOverlayChrome();
      } else {
        ui.overlay = null; saveUI();
      }
    }
    registerSW();
    warmCache();
    if (hadCache) refreshContentSilently();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
