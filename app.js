/* JaeyunWorkout app.js — 화면 렌더 · 이벤트 · 저장 · 맞춤 설계 · 제외 운동 · JSON 백업 · Firebase 동기화
 * 미니앱 '홈트 플랜'(mini-apps/homefit/index.html)의 동작을 그대로 옮기고(자동 시작 없음 · 일러스트 0),
 * PC 사이드바 · 설정 탭(동기화/백업) · 실시간 동기화를 더했다. core.js 다음에 실행된다. */
'use strict';

var state = {
  tab: 'today',
  routines: [],
  customEx: [],
  session: null,
  previewId: null,
  goal: null,
  goalOpen: true,
  excluded: [],
  exclPicker: false,
  exclQ: '',
  exclMuscle: '전체',
  rest: { sec: 60, remain: 60, running: false, next: '' },
  tipOpen: {},
  addPicker: false,
  libMuscle: '전체',
  libEquip: '전체',
  libQ: '',
  libOpen: null,
  libExclOnly: false,
  historyOpen: null,
  builder: null,
  custForm: false,
  body: [],
  schedule: {},
  stretchEnabled: true,
  equipment: defaultEquipment(),
  calOffset: 0,
  calDay: null,
  logEdit: null,
  undoLog: null,
  histEx: null,
  pfMetric: 'sets'
};

/* ☁ 동기화 상태 (JaeyunAI·JaeyunStudy와 같은 구조) */
state.fbSync = {
  mods: null, modsPromise: null, app: null, auth: null, db: null, docRef: null, configKey: '',
  unsubAuth: null, unsubDoc: null, appSeq: 0, connecting: null, signingIn: false,
  user: null, uid: '', email: '', name: '',
  phase: 'login', initialResolved: false, conflict: null, dirty: false, localDirty: false,
  hasMeta: false, localUpdatedAt: 0, localSigAtSync: '',
  pendingWriteAt: 0, lastWrittenAt: 0, pushing: false, pendingPush: false, busy: false,
  cloudChunks: 0, snapSeq: 0, lastSyncAt: 0, lastError: '', permissionError: false,
  uploadTimer: null, liveTimer: null, docBytes: 0, configDraft: '', configMsg: null, applyingRemote: false
};
state.sidebarCollapsed = false;
state.backupMsg = '';
state.coach = { provider: 'openrouter', modelDraft: '', keyDraft: '', inputDraft: '', msgs: [], busy: false, error: '' };

var clockTimer = null;
var toastTimer = null;
var modalCb = null;

/* ---------- 작은 도우미 ---------- */
function el(id) { return document.getElementById(id); }

function vibrate(p) {
  try { if (navigator && typeof navigator.vibrate === 'function') navigator.vibrate(p); } catch (e) {}
}
function beep() {
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    var ctx = new AC();
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = 880;
    g.gain.value = 0.05;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    setTimeout(function () { try { o.stop(); if (ctx.close) ctx.close(); } catch (e) {} }, 180);
  } catch (e) {}
}
function lsKeys() {
  var out = [];
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k) out.push(k);
    }
  } catch (e) {}
  return out;
}

/* ---------- 저장소 ---------- */
function exById(id) {
  for (var i = 0; i < EXERCISES.length; i++) if (EXERCISES[i].id === id) return EXERCISES[i];
  for (var j = 0; j < state.customEx.length; j++) if (state.customEx[j].id === id) return state.customEx[j];
  return null;
}
function allExercises() { return EXERCISES.concat(state.customEx); }
function getPR(id) {
  var raw = localStorage.getItem('hf_pr_' + id);
  if (!raw) return null;
  try { var o = JSON.parse(raw); return o && typeof o.score === 'number' ? o : null; } catch (e) { return null; }
}
function prRecordText(p) {
  if (!p) return '';
  if (p.type === 'time') return p.r + '초';
  if (p.w > 0) return fmtNum(p.w) + 'kg × ' + p.r + '회';
  return p.r + '회';
}
function prTextFor(exId) {
  var p = getPR(exId);
  if (!p) return '';
  var ex = exById(exId);
  if (ex && ex.type === 'time' && !p.type) return p.r + '초';
  return prRecordText(p);
}
function isWeightedEquip(equip) { return equip === '덤벨' || equip === '바벨' || equip === '케틀벨'; }
function defaultWeight(ex) {
  if (!ex || !isWeightedEquip(ex.equip)) return 0;
  var p = getPR(ex.id);
  if (p && p.w > 0) return p.w;
  return equipmentKg(ex.equip, state.equipment);
}
function noEquipTagHTML(equip) {
  if (!equip || equip === '맨몸' || equipmentOwned(equip, state.equipment)) return '';
  return '<span class="tag noequip-tag">기구 없음</span>';
}
function ownNoteHTML(equip) {
  if (!equip || equip === '맨몸') return '';
  if (!equipmentOwned(equip, state.equipment)) return ' · <span class="ownnote noequip-note">기구 없음 — 설정에서 보유로 켜면 도감·자동 설계에 나와요</span>';
  var d = equipDefByEquip(equip);
  if (d && d.kg) return ' · <span class="ownnote">' + esc(equipmentItemText(d, state.equipment[d.key])) + ' 보유</span>';
  return '';
}
function saveActive() {
  if (!state.session) return;
  lsSet('hf_active', JSON.stringify(state.session));
}
function saveRoutines() {
  lsSet('hf_routines', JSON.stringify(state.routines));
}
function saveCustomEx() {
  lsSet('hf_custom_ex', JSON.stringify(state.customEx));
}
function getLogs() {
  var logs = [];
  lsKeys().forEach(function (k) {
    if (k.indexOf('hf_log_') !== 0) return;
    try {
      var o = JSON.parse(localStorage.getItem(k));
      if (o && typeof o.ts === 'number') logs.push(o);
    } catch (e) {}
  });
  logs.sort(function (a, b) { return b.ts - a.ts; });
  return logs;
}
function getPRs() {
  var out = [];
  lsKeys().forEach(function (k) {
    if (k.indexOf('hf_pr_') !== 0) return;
    try {
      var p = JSON.parse(localStorage.getItem(k));
      if (p) { p.exId = k.slice(6); out.push(p); }
    } catch (e) {}
  });
  out.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
  return out;
}

/* ---------- 세션 ---------- */
function findRoutine(id) {
  for (var i = 0; i < state.routines.length; i++) if (state.routines[i].id === id) return state.routines[i];
  return null;
}
function makeEntry(ex, sets, reps) {
  var w = defaultWeight(ex);
  var r = reps != null ? reps : ex.reps;
  var tgt = overloadTarget(ex);
  if (tgt) { r = tgt.r; if (tgt.w > 0) w = tgt.w; }
  var arr = [];
  for (var i = 0; i < sets; i++) arr.push({ w: w, r: r, done: false });
  return { exId: ex.id, name: ex.name, muscle: ex.muscle, equip: ex.equip, type: ex.type, sets: arr };
}
function buildSession(r) {
  var s = { routineId: r.id, routineName: r.name, startedAt: Date.now(), exercises: [], memo: '', pain: [] };
  (r.items || []).forEach(function (it) {
    var ex = exById(it.ex);
    if (!ex || isExcluded(ex.id)) return;
    s.exercises.push(makeEntry(ex, it.sets || 3, it.reps));
  });
  var mus = [];
  s.exercises.forEach(function (en) { if (mus.indexOf(en.muscle) < 0) mus.push(en.muscle); });
  s.warmup = warmupItemsFor(mus);
  s.stretch = stretchItemsFor(mus);
  return s;
}
function elapsedMs() {
  var s = state.session;
  if (!s) return 0;
  var base = s.elapsedMs || 0;
  if (s.paused) return base;
  var from = s.resumedAt != null ? s.resumedAt : (s.startedAt || Date.now());
  return base + Math.max(0, Date.now() - from);
}
function elapsedSec() { return Math.floor(elapsedMs() / 1000); }
function sessionCounts(s) {
  var total = 0, done = 0;
  if (!s) return { total: 0, done: 0 };
  s.exercises.forEach(function (en) {
    total += en.sets.length;
    en.sets.forEach(function (st) { if (st.done) done++; });
  });
  return { total: total, done: done };
}
function hasProgress(s) {
  if (!s) return false;
  for (var i = 0; i < s.exercises.length; i++) {
    for (var j = 0; j < s.exercises[i].sets.length; j++) if (s.exercises[i].sets[j].done) return true;
  }
  return false;
}
function findEntry(exId) {
  if (!state.session) return null;
  for (var i = 0; i < state.session.exercises.length; i++) if (state.session.exercises[i].exId === exId) return state.session.exercises[i];
  return null;
}
function findSet(exId, i) {
  var en = findEntry(exId);
  if (!en) return null;
  return en.sets[i] || null;
}
function resetRest() {
  state.rest.running = false;
  state.rest.remain = state.rest.sec;
  state.rest.next = '';
}
/* 명시적으로 [운동 시작]을 누를 때만 세션을 만든다. 미리보기 단계에서는 아무것도 저장하지 않는다. */
function startSession() {
  if (state.session) return;
  var r = previewRoutine();
  if (!r) { toast('루틴을 먼저 만들어 주세요'); return; }
  var probe = routineTotals(r);
  if (!probe.items.length) {
    toast((probe.excluded || r.planDay) ? '제외한 운동뿐이라 시작할 수 없어요. 도감 탭에서 하나 해제해 보세요' : '이 루틴에 담긴 운동이 없어요');
    return;
  }
  var s = buildSession(r);
  s.startedAt = Date.now();
  s.resumedAt = s.startedAt;
  s.elapsedMs = 0;
  s.paused = false;
  state.session = s;
  state.tipOpen = {};
  state.addPicker = false;
  resetRest();
  saveActive();
  renderToday();
  updateRestUI();
  acquireWakeLock();
  toast(r.name + ' 시작!');
  vibrate(15);
}
function togglePause() {
  var s = state.session;
  if (!s) return;
  if (s.paused) {
    s.resumedAt = Date.now();
    s.paused = false;
  } else {
    s.elapsedMs = elapsedMs();
    s.resumedAt = null;
    s.paused = true;
    resetRest();
  }
  saveActive();
  renderToday();
  updateRestUI();
  toast(s.paused ? '일시정지했어요' : '계속 시작!');
}
function askCancelSession() {
  var s = state.session;
  if (!s) return;
  showModal({
    title: '운동을 취소할까요?',
    body: '<p><b>' + esc(s.routineName) + '</b> 진행 상황이 사라지고 시작 전 미리보기로 돌아가요. 완료한 기록은 남지 않아요.</p>',
    okText: '운동 취소', cancelText: '아니요', danger: true,
    onOk: function () { discardSession(); toast('운동을 취소했어요'); }
  });
}
function discardSession() {
  releaseWakeLock();
  lsRemove('hf_active');
  state.session = null;
  state.tipOpen = {};
  state.addPicker = false;
  resetRest();
  renderToday();
  updateRestUI();
}

/* ---------- 탭 ---------- */
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function setTab(t) {
  if (TABS.indexOf(t) < 0) return;
  state.tab = t;
  document.body.classList.toggle('coach-open', t === 'coach');
  TABS.forEach(function (x) {
    var v = el('view' + cap(x));
    var b = el('tab' + cap(x));
    var sb = el('sbTab' + cap(x));
    if (v) v.hidden = x !== t;
    if (b) {
      b.classList.toggle('on', x === t);
      b.setAttribute('aria-selected', x === t ? 'true' : 'false');
    }
    if (sb) {
      sb.classList.toggle('on', x === t);
      sb.setAttribute('aria-selected', x === t ? 'true' : 'false');
    }
  });
  document.querySelectorAll('.settings-gear').forEach(function (gear) {
    gear.classList.toggle('on', t === 'settings');
    gear.setAttribute('aria-pressed', t === 'settings' ? 'true' : 'false');
  });
  /* 하단 탭바: 루틴·도감은 운동 홈의 하위 화면으로 표시 */
  var pfMap = { routines: 'today', library: 'today' };
  if (pfMap[t]) {
    var pb = el('sbTab' + cap(pfMap[t]));
    if (pb) { pb.classList.add('on'); pb.setAttribute('aria-selected', 'true'); }
    var tb = el('tab' + cap(pfMap[t]));
    if (tb) { tb.classList.add('on'); tb.setAttribute('aria-selected', 'true'); }
  }
  closeDrawer();
  if (t === 'today') renderToday();
  else if (t === 'routines') renderRoutines();
  else if (t === 'library') renderLibrary();
  else if (t === 'analysis') renderAnalysisView();
  else if (t === 'history') renderHistory();
  else if (t === 'coach') renderCoach();
  else if (t === 'settings') renderSettings();
  try { if (typeof window !== 'undefined' && window && typeof window.scrollTo === 'function') window.scrollTo(0, 0); } catch (e) {}
}

/* ---------- 휴식 타이머 ---------- */
function startRest() {
  state.rest.remain = state.rest.sec;
  state.rest.running = true;
  acquireWakeLock();
  updateRestUI();
}
function restPlus() {
  state.rest.remain += 15;
  if (!state.rest.running) state.rest.running = true;
  updateRestUI();
}
function restSkip() {
  state.rest.running = false;
  state.rest.remain = 0;
  updateRestUI();
}
function setRestSec(n) {
  if (REST_OPTS.indexOf(n) < 0) return;
  state.rest.sec = n;
  state.rest.remain = n;
  lsSet('hf_rest_sec', String(n));
  renderToday();
  updateRestUI();
  toast('휴식 ' + n + '초로 설정');
}
function endRest(natural) {
  state.rest.running = false;
  state.rest.remain = 0;
  updateRestUI();
  if (natural) {
    toast('휴식 끝! 다음 세트 시작해요');
    beep();
    vibrate([60, 40, 60]);
    restNotify();
  }
}
function updateRestUI() {
  var bar = el('restBar');
  if (!bar) return;
  el('restTime').textContent = fmtClock(state.rest.running ? state.rest.remain : state.rest.sec);
  el('restNext').textContent = state.rest.running ? (state.rest.next ? '다음 · ' + state.rest.next : '휴식 중') : '휴식 중';
  bar.hidden = !state.rest.running;
  document.body.classList.toggle('rest-open', !!state.rest.running);
}
function nextUnfinishedLabel(exId, i) {
  var s = state.session;
  if (!s) return '';
  var seen = false;
  for (var a = 0; a < s.exercises.length; a++) {
    var en = s.exercises[a];
    for (var b = 0; b < en.sets.length; b++) {
      if (en.exId === exId && b === i) { seen = true; continue; }
      if (seen && !en.sets[b].done) return en.name + ' ' + (b + 1) + '세트';
    }
  }
  return '';
}

/* ---------- 오늘 운동 동작 ---------- */
function toggleSet(exId, i) {
  if (!state.session) return;
  var st = findSet(exId, i);
  if (!st) return;
  st.done = !st.done;
  if (st.done) {
    var en0 = findEntry(exId);
    var partner = en0 ? superPartnerPending(en0, i) : null;
    if (partner) {
      state.rest.running = false;
      toast('슈퍼세트 다음 운동: ' + partner.name + ' (휴식 생략)');
    } else {
      state.rest.next = nextUnfinishedLabel(exId, i);
      if (!state.session.paused) startRest();
    }
    vibrate(15);
  }
  saveActive();
  renderToday();
}
function setWeight(exId, i, v) {
  var st = findSet(exId, i);
  if (!st) return;
  var n = parseFloat(String(v).replace(',', '.'));
  if (isNaN(n) || n < 0) n = 0;
  if (n > 500) n = 500;
  st.w = Math.round(n * 10) / 10;
  saveActive();
}
function setReps(exId, i, v) {
  var st = findSet(exId, i);
  if (!st) return;
  st.r = clampInt(v, 0, 999, 0);
  saveActive();
}
function addSet(exId) {
  var en = findEntry(exId);
  if (!en) return;
  var last = en.sets.length ? en.sets[en.sets.length - 1] : { w: 0, r: 10 };
  en.sets.push({ w: last.w, r: last.r, done: false });
  saveActive();
  renderToday();
}
function removeExFromSession(exId) {
  if (!state.session) return;
  state.session.exercises = state.session.exercises.filter(function (en) { return en.exId !== exId; });
  saveActive();
  renderToday();
}
function addExerciseToSession(exId) {
  if (!state.session) { toast('운동을 먼저 시작하면 추가할 수 있어요'); return; }
  var ex = exById(exId);
  if (!ex) return;
  if (findEntry(exId)) { toast('이미 오늘 운동에 있어요'); return; }
  state.session.exercises.push(makeEntry(ex, 3));
  state.addPicker = false;
  saveActive();
  renderToday();
  toast('오늘 운동에 추가: ' + ex.name);
}
function toggleTip(exId) {
  state.tipOpen[exId] = !state.tipOpen[exId];
  renderToday();
}
/* 루틴 고르기는 미리보기만 바꾼다 — 타이머를 시작하거나 저장하지 않는다. 시작은 [운동 시작] 버튼으로만. */
function applyPreview(id) {
  if (state.session) discardSession();
  state.previewId = id;
  maybeApplyPlanRest(id);
  updateRestUI();
}
function maybeApplyPlanRest(id) {
  var pi = planDayIndexFromId(id);
  if (pi < 0 || !state.goal || !state.goal.plan) return;
  var rs = state.goal.plan.restSec;
  if (REST_OPTS.indexOf(rs) < 0) return;
  state.rest.running = false;
  state.rest.remain = rs;
  if (state.rest.sec !== rs) {
    state.rest.sec = rs;
    lsSet('hf_rest_sec', String(rs));
  }
}
function chooseRoutine(id, goToday) {
  var r = routineByAnyId(id);
  if (!r) return;
  if (state.session) {
    if (state.session.routineId === id) {
      if (goToday) setTab('today'); else toast('이미 이 루틴으로 운동 중이에요');
      return;
    }
    showModal({
      title: '루틴을 바꿀까요?',
      body: hasProgress(state.session)
        ? '<p>지금 <b>' + esc(state.session.routineName) + '</b>에서 체크한 세트가 사라져요.</p>'
        : '<p>진행 중인 운동을 취소하고 <b>' + esc(r.name) + '</b>로 바꿀게요.</p>',
      okText: '바꾸기', danger: true,
      onOk: function () { applyPreview(id); if (goToday) setTab('today'); else { renderToday(); toast(r.name + ' 미리보기'); } }
    });
    return;
  }
  state.previewId = id;
  maybeApplyPlanRest(id);
  if (goToday) setTab('today'); else renderToday();
  updateRestUI();
}
function pickRoutine(id) { chooseRoutine(id, false); }
function startRoutine(id) { chooseRoutine(id, true); }

/* ---------- PR & 완료 ---------- */
function updatePRs(completed, ts) {
  var out = [];
  completed.forEach(function (c) {
    var best = null;
    c.sets.forEach(function (st) {
      var score = c.type === 'time' ? st.r : (st.w > 0 ? st.w * st.r : st.r);
      if (!best || score > best.score) best = { w: st.w, r: st.r, score: score };
    });
    if (!best || !(best.score > 0)) return;
    var old = getPR(c.exId);
    if (!old || best.score > old.score) {
      var rec = { w: best.w, r: best.r, score: best.score, ts: ts, name: c.name, type: c.type, equip: c.equip };
      lsSet('hf_pr_' + c.exId, JSON.stringify(rec));
      out.push({ exId: c.exId, name: c.name, type: c.type, w: best.w, r: best.r, score: best.score });
    }
  });
  return out;
}
function finishWorkout() {
  var s = state.session;
  if (!s) return;
  var dur = elapsedSec();
  var completed = [];
  var doneCount = 0, vol = 0;
  s.exercises.forEach(function (en) {
    var ds = en.sets.filter(function (st) { return st.done; });
    if (!ds.length) return;
    doneCount += ds.length;
    ds.forEach(function (st) { vol += (st.w || 0) * (st.r || 0); });
    var co = {
      exId: en.exId, name: en.name, muscle: en.muscle, equip: en.equip, type: en.type,
      sets: ds.map(function (st) { return { w: st.w || 0, r: st.r || 0 }; })
    };
    if (en.rpe != null) co.rpe = en.rpe;
    if (en.fail) co.fail = true;
    completed.push(co);
  });
  if (!doneCount) { toast('완료한 세트가 없어요. 세트를 먼저 체크해 보세요'); return; }
  var ts = Date.now();
  var newPrs = updatePRs(completed, ts);
  var log = { ts: ts, routineId: s.routineId, routine: s.routineName, dur: dur, sets: doneCount, vol: vol, ex: completed };
  if (s.memo && String(s.memo).trim()) log.memo = String(s.memo).trim().slice(0, 500);
  if (Array.isArray(s.pain) && s.pain.length) log.pain = s.pain.slice();
  if (state.stretchEnabled !== false && Array.isArray(s.warmup) && s.warmup.length && s.warmup.every(function (it) { return it.done; })) log.warmup = true;
  releaseWakeLock();
  lsSet('hf_log_' + ts, JSON.stringify(log));
  lsRemove('hf_active');
  var keepId = s.routineId;
  state.previewId = routineByAnyId(keepId) ? keepId : (state.routines[0] ? state.routines[0].id : null);
  state.session = null;
  resetRest();
  state.tipOpen = {};
  state.addPicker = false;
  renderAll();
  showSummaryModal(log, newPrs);
}
function showSummaryModal(log, newPrs) {
  var body = '<div class="mstat">'
    + '<div><b>' + fmtClock(log.dur) + '</b><span>총 시간</span></div>'
    + '<div><b>' + log.sets + '세트</b><span>완료 세트</span></div>'
    + '<div><b>' + comma(log.vol) + 'kg</b><span>총 볼륨</span></div>'
    + '</div>';
  if (newPrs.length) {
    body += '<p class="sumline">신기록 ' + newPrs.length + '개!</p><ul class="prnew">';
    newPrs.forEach(function (p) {
      body += '<li><span>' + esc(p.name) + '</span><b>' + prRecordText(p) + '</b></li>';
    });
    body += '</ul>';
  } else {
    body += '<p class="sumline quiet">신기록은 없어요. 체크한 세트는 기록에 저장됐어요.</p>';
  }
  showModal({ title: '운동 완료!', body: body, okText: '확인', single: true });
}


function saveGoal() {
  lsSet('hf_goal', JSON.stringify(state.goal));
}
function goalChanged() {
  state.goal.plan = null;
  saveGoal();
  renderGoal();
}
function runGoalGenerate() {
  var plan = generatePlan(state.goal);
  state.goal.plan = plan;
  saveGoal();
  renderGoal();
  toast('맞춤 루틴 ' + plan.days + '일을 설계했어요');
  vibrate(15);
  try { el('goalResult').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
}
function routineByAnyId(id) {
  var r = findRoutine(id);
  if (r) return r;
  var pi = planDayIndexFromId(id);
  if (pi >= 0 && state.goal && state.goal.plan) return planDayRoutine(state.goal.plan, pi);
  return null;
}
function planDayLogCountThisWeek() {
  var mondayTs = weekStart(new Date()).getTime();
  var n = 0;
  getLogs().forEach(function (l) {
    if (l.ts >= mondayTs && String(l.routineId || '').indexOf('gp_') === 0) n++;
  });
  return n;
}
function nextPlanDay(plan) {
  if (!plan || !plan.dayList || !plan.dayList.length) return 0;
  return planDayLogCountThisWeek() % plan.dayList.length;
}
function selectPlanDay(i) {
  var plan = state.goal && state.goal.plan;
  if (!plan) return;
  var n = plan.dayList.length;
  var idx = (i == null || isNaN(i) || i < 0 || i >= n) ? nextPlanDay(plan) : i;
  var id = planDayIdFor(idx);
  chooseRoutine(id, true);
  if (!state.session && state.previewId === id) toast(plan.dayList[idx].name + ' — 운동 시작을 누르면 돼요');
}
function previewRoutine() {
  var r = state.previewId ? routineByAnyId(state.previewId) : null;
  if (!r) {
    r = state.routines.length ? state.routines[0] : null;
    state.previewId = r ? r.id : null;
  }
  return r;
}

/* ---------- 루틴 빌더 ---------- */
function openBuilder(id) {
  if (id) {
    var r = findRoutine(id);
    if (!r) return;
    state.builder = { id: r.id, name: r.name, items: r.items.map(function (it) { return { ex: it.ex, sets: it.sets || 3, reps: it.reps != null ? it.reps : null }; }) };
  } else {
    state.builder = { id: null, name: '', items: [] };
  }
  setTab('routines');
  el('routineForm').hidden = false;
  el('rName').value = state.builder.name;
  el('routineFormTitle').textContent = state.builder.id ? '루틴 편집' : '새 루틴';
  renderBuilder();
  try { el('routineForm').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
}
function closeBuilder() {
  state.builder = null;
  el('routineForm').hidden = true;
}
function builderItem(exId) {
  if (!state.builder) return null;
  for (var i = 0; i < state.builder.items.length; i++) if (state.builder.items[i].ex === exId) return state.builder.items[i];
  return null;
}
function toggleBuilderEx(exId) {
  if (!state.builder) return;
  var it = builderItem(exId);
  if (it) state.builder.items = state.builder.items.filter(function (x) { return x.ex !== exId; });
  else {
    var ex = exById(exId);
    if (!ex) return;
    state.builder.items.push({ ex: exId, sets: 3, reps: ex.reps });
  }
  renderBuilder();
}
function renderBuilder() {
  var b = state.builder;
  if (!b) return;
  var sel = {};
  b.items.forEach(function (it) { sel[it.ex] = 1; });
  var ph = '';
  allExercises().forEach(function (ex) {
    var on = !!sel[ex.id];
    if (!on && !exerciseAvailable(ex)) return;
    ph += '<button class="chip pickchip' + (on ? ' on' : '') + '" type="button" data-act="pickEx" data-ex="' + esc(ex.id) + '" aria-pressed="' + on + '"><span class="pickwrap"><span>' + (on ? icon('check', 13) : '') + esc(ex.name) + (exerciseAvailable(ex) ? '' : ' <span class="q">· 기구 없음</span>') + '</span></span></button>';
  });
  el('rPick').innerHTML = ph;
  var ih = '';
  b.items.forEach(function (it) {
    var ex = exById(it.ex);
    if (!ex) return;
    var isTime = ex.type === 'time';
    ih += '<div class="ritem">';
    ih += '<div class="ritem-name"><span class="pickwrap"><b>' + esc(ex.name) + '</b></span><span class="quiet">' + esc(ex.muscle) + ' · ' + esc(ex.equip) + '</span></div>';
    ih += '<div class="ritem-fields">';
    ih += '<label class="fld"><span>세트</span><input class="num" type="number" inputmode="numeric" min="1" max="10" data-field="bSets" data-ex="' + esc(ex.id) + '" value="' + it.sets + '"></label>';
    ih += '<label class="fld"><span>' + (isTime ? '초' : '회') + '</span><input class="num" type="number" inputmode="numeric" min="1" max="999" data-field="bReps" data-ex="' + esc(ex.id) + '" value="' + (it.reps != null ? it.reps : ex.reps) + '"></label>';
    ih += '<button class="mini quietbtn" type="button" data-act="bRemove" data-ex="' + esc(ex.id) + '">빼기</button>';
    ih += '</div></div>';
  });
  el('rItems').innerHTML = ih || '<p class="empty">위에서 운동을 탭해 담아 주세요.</p>';
  el('rItemCount').textContent = b.items.length ? b.items.length + '종목' : '';
}
function saveBuilder() {
  var b = state.builder;
  if (!b) return;
  var name = (el('rName').value || '').trim();
  if (!name) name = (b.name || '').trim();
  if (!name) { toast('루틴 이름을 적어 주세요'); return; }
  if (!b.items.length) { toast('운동을 하나 이상 담아 주세요'); return; }
  var items = b.items.map(function (it) {
    var o = { ex: it.ex, sets: clampInt(it.sets, 1, 10, 3) };
    if (it.reps != null) o.reps = clampInt(it.reps, 1, 999, 10);
    return o;
  });
  if (b.id) {
    var r = findRoutine(b.id);
    if (!r) return;
    r.name = name;
    r.items = items;
    if (state.session && state.session.routineId === b.id) {
      state.session.routineName = name;
      saveActive();
    }
    toast('루틴을 저장했어요');
  } else {
    state.routines.push({ id: 'r_' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36), name: name, items: items, custom: true });
    toast('새 루틴을 만들었어요');
  }
  saveRoutines();
  closeBuilder();
  renderRoutines();
  renderToday();
}
function askDeleteRoutine(id) {
  var r = findRoutine(id);
  if (!r) return;
  showModal({
    title: '루틴을 삭제할까요?',
    body: '<p><b>' + esc(r.name) + '</b> 루틴을 지워요. 이미 저장된 운동 기록은 그대로 남아요.</p>',
    okText: '삭제', danger: true,
    onOk: function () { deleteRoutine(id); }
  });
}
function deleteRoutine(id) {
  state.routines = state.routines.filter(function (r) { return r.id !== id; });
  saveRoutines();
  renderRoutines();
  renderToday();
  toast('루틴을 삭제했어요');
}

/* ---------- 도감 ---------- */
function libMatch(ex) {
  if (!exerciseAvailable(ex)) return false;
  if (state.libExclOnly && !isExcluded(ex.id)) return false;
  if (state.libMuscle !== '전체' && ex.muscle !== state.libMuscle) return false;
  if (state.libEquip !== '전체' && ex.equip !== state.libEquip) return false;
  var q = String(state.libQ || '').trim().toLowerCase();
  if (q) {
    var hay = (ex.name + ' ' + ex.muscle + ' ' + (ex.also || '') + ' ' + ex.equip + ' ' + ex.tip).toLowerCase();
    var parts = q.split(/\s+/);
    for (var i = 0; i < parts.length; i++) if (hay.indexOf(parts[i]) < 0) return false;
  }
  return true;
}
function openCustForm() {
  state.custForm = !state.custForm;
  el('custForm').hidden = !state.custForm;
}
function saveCustomExercise() {
  var name = String(el('cName').value || '').trim();
  if (!name) { toast('운동 이름을 적어 주세요'); return; }
  var muscle = el('cMuscle').value;
  if (MUSCLES.indexOf(muscle) < 1) muscle = '전신';
  var equip = el('cEquip').value;
  if (EQUIPS.indexOf(equip) < 1) equip = '맨몸';
  var type = el('cType').value === 'time' ? 'time' : 'reps';
  var reps = clampInt(el('cReps').value, 1, 999, type === 'time' ? 30 : 12);
  var tip = String(el('cTip').value || '').trim();
  if (!tip) tip = '천천히, 자세를 우선으로 진행하세요. 숨을 참지 말고 일정한 리듬을 유지합니다.';
  var ex = {
    id: 'cu_' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36),
    name: name, muscle: muscle, equip: equip, type: type, reps: reps, tip: tip, custom: true
  };
  state.customEx.push(ex);
  saveCustomEx();
  el('cName').value = '';
  el('cTip').value = '';
  state.custForm = false;
  el('custForm').hidden = true;
  state.libOpen = ex.id;
  state.libMuscle = '전체';
  state.libEquip = '전체';
  state.libQ = '';
  if (el('libSearch')) el('libSearch').value = '';
  renderLibrary();
  renderToday();
  toast('운동을 추가했어요: ' + name);
  return ex;
}
function askDeleteCustomEx(id) {
  var ex = exById(id);
  if (!ex || !ex.custom) return;
  showModal({
    title: '운동을 삭제할까요?',
    body: '<p><b>' + esc(ex.name) + '</b>을(를) 도감에서 지워요. 루틴과 진행 중인 운동에서도 빠져요.</p>',
    okText: '삭제', danger: true,
    onOk: function () { deleteCustomEx(id); }
  });
}
function deleteCustomEx(id) {
  state.customEx = state.customEx.filter(function (e) { return e.id !== id; });
  saveCustomEx();
  lsRemove('hf_pr_' + id);
  if (state.excluded.indexOf(id) >= 0) {
    state.excluded = state.excluded.filter(function (x) { return x !== id; });
    saveExcluded();
  }
  var changed = false;
  state.routines.forEach(function (r) {
    var before = r.items.length;
    r.items = r.items.filter(function (it) { return it.ex !== id; });
    if (r.items.length !== before) changed = true;
  });
  if (changed) saveRoutines();
  if (state.session) {
    var b = state.session.exercises.length;
    state.session.exercises = state.session.exercises.filter(function (en) { return en.exId !== id; });
    if (state.session.exercises.length !== b) saveActive();
  }
  if (state.libOpen === id) state.libOpen = null;
  renderAll();
  toast('운동을 삭제했어요');
}
function toggleLibOpen(id) {
  state.libOpen = state.libOpen === id ? null : id;
  renderLibList();
}

/* ---------- 기록 ---------- */
function summarizeSets(en) {
  var sets = en.sets || [];
  if (!sets.length) return '';
  var same = sets.every(function (s) { return s.w === sets[0].w && s.r === sets[0].r; });
  if (en.type === 'time') {
    if (same) return sets[0].r + '초 × ' + sets.length + '세트';
    return sets.map(function (s) { return s.r + '초'; }).join(' · ');
  }
  if (isWeightedEquip(en.equip) && sets[0].w > 0) {
    if (same) return fmtNum(sets[0].w) + 'kg × ' + sets[0].r + '회 × ' + sets.length + '세트';
    return sets.map(function (s) { return fmtNum(s.w) + 'kg×' + s.r; }).join(' · ');
  }
  if (same) return sets[0].r + '회 × ' + sets.length + '세트';
  return sets.map(function (s) { return s.r + '회'; }).join(' · ');
}
function toggleLog(id) {
  var n = Number(id);
  state.historyOpen = state.historyOpen === n ? null : n;
  renderHistory();
}
function askDeleteLog(id) {
  showModal({
    title: '이 기록을 삭제할까요?',
    body: '<p>삭제 직후 토스트에서 되돌릴 수 있어요.</p>',
    okText: '삭제', danger: true,
    onOk: function () { deleteLog(id); }
  });
}
function deleteLog(id) {
  var raw = localStorage.getItem('hf_log_' + id);
  try { state.undoLog = raw ? JSON.parse(raw) : null; } catch (e) { state.undoLog = null; }
  lsRemove('hf_log_' + id);
  if (state.historyOpen === Number(id)) state.historyOpen = null;
  if (state.logEdit === Number(id)) state.logEdit = null;
  renderHistory();
  renderToday();
  toastUndo('기록을 삭제했어요');
}

/* ---------- 모달 / 토스트 ---------- */
function showModal(opt) {
  el('modalTitle').textContent = opt.title || '';
  el('modalBody').innerHTML = opt.body || '';
  var cancel = el('modalCancel');
  cancel.hidden = !!opt.single;
  cancel.textContent = opt.cancelText || '취소';
  var ok = el('modalOk');
  ok.textContent = opt.okText || '확인';
  ok.className = 'btn ' + (opt.danger ? 'danger' : 'primary');
  modalCb = opt.onOk || null;
  el('modalBack').hidden = false;
}
function closeModal() {
  el('modalBack').hidden = true;
  modalCb = null;
}
function modalOk() {
  var cb = modalCb;
  closeModal();
  if (cb) cb();
}
function toast(msg) {
  var t = el('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1800);
}

/* ---------- 제외 운동 ---------- */
function isExcluded(id) { return state.excluded.indexOf(id) >= 0; }
function saveExcluded() { lsSet('hf_excluded', JSON.stringify(state.excluded)); }
function exclMatch(ex) {
  if (!exerciseAvailable(ex)) return false;
  if (state.exclMuscle !== '전체' && ex.muscle !== state.exclMuscle) return false;
  var q = String(state.exclQ || '').trim().toLowerCase();
  if (!q) return true;
  var hay = (ex.name + ' ' + ex.muscle + ' ' + (ex.also || '') + ' ' + ex.equip + ' ' + (ex.tip || '')).toLowerCase();
  var parts = q.split(/\s+/);
  for (var i = 0; i < parts.length; i++) if (hay.indexOf(parts[i]) < 0) return false;
  return true;
}
function rebuildPlanForExcluded() {
  if (!state.goal || !state.goal.plan) return false;
  state.goal.plan = generatePlan(state.goal);
  saveGoal();
  return true;
}
function toggleExcluded(id) {
  var ex = exById(id);
  if (!ex) return;
  var idx = state.excluded.indexOf(id);
  if (idx >= 0) {
    state.excluded.splice(idx, 1);
    if (!state.excluded.length) state.libExclOnly = false;
    saveExcluded();
    var re = rebuildPlanForExcluded();
    renderAll();
    toast('제외 해제: ' + ex.name + (re ? ' · 맞춤 루틴 다시 짰어요' : ''));
    vibrate(10);
    return;
  }
  if (state.session && findEntry(id)) {
    var en = findEntry(id);
    var doneN = 0;
    en.sets.forEach(function (st) { if (st.done) doneN++; });
    if (doneN > 0) {
      showModal({
        title: '진행 중인 운동을 제외할까요?',
        body: '<p><b>' + esc(ex.name) + '</b>에서 체크한 ' + doneN + '세트가 사라지고, 오늘 운동과 앞으로의 루틴에서 빠져요.</p>',
        okText: '제외하기', danger: true,
        onOk: function () { applyExclude(id, ex); }
      });
      return;
    }
  }
  applyExclude(id, ex);
}
function applyExclude(id, ex) {
  if (state.excluded.indexOf(id) < 0) state.excluded.push(id);
  saveExcluded();
  var inSession = false;
  if (state.session && findEntry(id)) {
    inSession = true;
    state.session.exercises = state.session.exercises.filter(function (en) { return en.exId !== id; });
    saveActive();
  }
  if (state.tipOpen[id]) delete state.tipOpen[id];
  var re = rebuildPlanForExcluded();
  renderAll();
  var msg = '제외: ' + ex.name;
  if (re) msg += ' · 맞춤 루틴 다시 짰어요';
  else if (inSession) msg += ' · 오늘 운동에서 뺐어요';
  else msg += ' · 미리보기와 루틴에서 빠졌어요';
  toast(msg);
  vibrate(12);
}
function clearExcluded() {
  if (!state.excluded.length) return;
  state.excluded = [];
  state.libExclOnly = false;
  state.logEdit = null;
  state.histEx = null;
  state.undoLog = null;
  saveExcluded();
  var re = rebuildPlanForExcluded();
  renderAll();
  toast('제외 운동을 모두 해제했어요' + (re ? ' · 맞춤 루틴 다시 짰어요' : ''));
  vibrate(10);
}
function exclPickerToggle() {
  state.exclPicker = !state.exclPicker;
  renderExcluded();
}
function gotoLibraryExcl() {
  setTab('library');
  try { el('exclPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
  vibrate(8);
}
function exclSetMuscle(v) {
  state.exclMuscle = MUSCLES.indexOf(v) >= 0 ? v : '전체';
  renderExcluded();
}
function renderExcluded() {
  var list = state.excluded.filter(function (id) { return !!exById(id); });
  var cnt = list.length;
  var chips = '';
  list.forEach(function (id) {
    var ex = exById(id);
    chips += '<button class="chip sm exclchip" type="button" data-act="exclToggle" data-ex="' + esc(id) + '" aria-label="' + esc(ex.name) + ' 제외 해제"><span>' + esc(ex.name) + '</span>' + icon('x', 12) + '</button>';
  });
  var mh = '';
  MUSCLES.forEach(function (m) {
    var on = state.exclMuscle === m;
    mh += '<button class="chip sm' + (on ? ' on' : '') + '" type="button" data-act="exclMuscle" data-v="' + esc(m) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(m) + '</button>';
  });
  var pool = allExercises().filter(exclMatch);
  var ph = '';
  pool.forEach(function (ex) {
    var on = isExcluded(ex.id);
    ph += '<button class="chip sm pickchip' + (on ? ' on' : '') + '" type="button" data-act="exclToggle" data-ex="' + esc(ex.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '"><span class="pickwrap"><span>' + (on ? icon('check', 13) : '+ ') + esc(ex.name) + ' <span class="q">· ' + esc(ex.muscle) + '</span></span></span></button>';
  });
  var hint = '탭해서 제외하거나 다시 넣을 수 있어요 · 보기 ' + pool.length + '개';
  var jEl = el('exclJump');
  if (jEl) {
    jEl.hidden = !cnt;
    jEl.innerHTML = cnt ? '<span class="excljump-in">' + icon('ban', 14) + ' 제외 <b>' + cnt + '</b>개 · 도감에서 관리</span>' + icon('arrowR', 14) : '';
  }
  ['excl', 'goalExcl'].forEach(function (p) {
    var cEl = el(p + 'Chips');
    if (cEl) { cEl.innerHTML = chips; cEl.hidden = !cnt; }
    var cntEl = el(p + 'Count');
    if (cntEl) {
      cntEl.textContent = cnt ? '제외 ' + cnt + '개' : '0개';
      cntEl.classList.toggle('zero', !cnt);
    }
    var noneEl = el(p + 'None');
    if (noneEl) noneEl.hidden = cnt > 0;
    var btnEl = el(p + 'PickBtn');
    if (btnEl) {
      btnEl.setAttribute('aria-expanded', state.exclPicker ? 'true' : 'false');
      btnEl.textContent = state.exclPicker ? '닫기' : '+ 제외할 운동 고르기';
    }
    var clrEl = el(p + 'ClearBtn');
    if (clrEl) clrEl.disabled = !cnt;
    var pickEl = el(p + 'Picker');
    if (pickEl) pickEl.hidden = !state.exclPicker;
    var inpEl = el(p + 'Search');
    if (inpEl && inpEl.value !== state.exclQ) inpEl.value = state.exclQ;
    var mEl = el(p + 'MuscleChips');
    if (mEl) mEl.innerHTML = mh;
    var lEl = el(p + 'PickList');
    if (lEl) lEl.innerHTML = ph || '<p class="excl-none">조건에 맞는 운동이 없어요. 검색어나 부위를 바꿔 보세요.</p>';
    var hEl = el(p + 'PickHint');
    if (hEl) hEl.textContent = hint;
  });
}

/* ---------- 렌더 ---------- */
function setRowHTML(en, st, i, isTime) {
  var h = '<li class="setrow' + (st.done ? ' done' : '') + '">';
  h += '<span class="setno">' + (i + 1) + '</span>';
  if (isWeightedEquip(en.equip)) {
    h += '<label class="fld"><input class="num" type="number" inputmode="decimal" step="0.5" min="0" max="500" data-field="w" data-ex="' + esc(en.exId) + '" data-i="' + i + '" value="' + fmtNum(st.w) + '" aria-label="' + esc(en.name) + ' ' + (i + 1) + '세트 무게 kg"><span class="unit">kg</span></label>';
  } else {
    h += '<span class="fld bw" aria-hidden="true">—</span>';
  }
  h += '<label class="fld"><input class="num" type="number" inputmode="numeric" step="1" min="0" max="999" data-field="r" data-ex="' + esc(en.exId) + '" data-i="' + i + '" value="' + st.r + '" aria-label="' + esc(en.name) + ' ' + (i + 1) + '세트 ' + (isTime ? '초' : '횟수') + '"><span class="unit">' + (isTime ? '초' : '회') + '</span></label>';
  h += '<button class="chk' + (st.done ? ' on' : '') + '" type="button" data-act="toggleSet" data-ex="' + esc(en.exId) + '" data-i="' + i + '" aria-pressed="' + (st.done ? 'true' : 'false') + '" aria-label="' + esc(en.name) + ' ' + (i + 1) + '세트 완료">' + icon('check', 20) + '</button>';
  h += '</li>';
  return h;
}
function exerciseCardHTML(en) {
  var ex = exById(en.exId);
  var isTime = en.type === 'time';
  var done = 0;
  en.sets.forEach(function (s) { if (s.done) done++; });
  var h = '<article class="excard' + (done && done === en.sets.length ? ' full' : '') + (en.super ? ' super' : '') + '" data-ex="' + esc(en.exId) + '">';
  h += '<div class="exhead"><div class="exname-wrap">';
  h += '<i class="mdot" style="background:' + muscleColor(en.muscle) + '" aria-hidden="true"></i>';
  h += '<h3 class="exname">' + esc(en.name) + '</h3>';
  if (en.super) h += '<span class="tag super-tag">슈퍼세트</span>';
  h += equipTag(en.equip);
  h += noEquipTagHTML(en.equip);
  h += '</div>';
  if (ex) {
    var on = !!state.tipOpen[en.exId];
    h += '<button class="tipbtn' + (on ? ' on' : '') + '" type="button" data-act="tip" data-ex="' + esc(en.exId) + '" aria-expanded="' + (on ? 'true' : 'false') + '" aria-label="' + esc(en.name) + ' 자세 팁"><span>?</span></button>';
  }
  h += '</div>';
  h += '<div class="exmeta"><b>' + esc(en.muscle) + (ex && ex.also ? ' · ' + esc(ex.also) : '') + '</b> · ' + done + '/' + en.sets.length + '세트' + ownNoteHTML(en.equip) + '</div>';
  if (ex && state.tipOpen[en.exId]) h += artTipHTML(ex);
  var tgt = ex ? overloadTarget(ex) : null;
  if (tgt) h += '<p class="overload">' + esc(tgt.text) + '</p>';
  h += '<ol class="sets">';
  en.sets.forEach(function (st, i) { h += setRowHTML(en, st, i, isTime); });
  h += '</ol>';
  h += rpeRowHTML(en);
  h += '<div class="exfoot"><div class="exfoot-row">';
  h += '<button class="mini" type="button" data-act="addSet" data-ex="' + esc(en.exId) + '">+ 세트 추가</button>';
  h += '<button class="mini quietbtn iconbtn" type="button" data-act="moveUp" data-ex="' + esc(en.exId) + '" aria-label="위로 이동">' + icon('up', 16) + '</button>';
  h += '<button class="mini quietbtn iconbtn" type="button" data-act="moveDown" data-ex="' + esc(en.exId) + '" aria-label="아래로 이동">' + icon('down', 16) + '</button>';
  h += '<button class="mini quietbtn superbtn' + (en.super ? ' on' : '') + '" type="button" data-act="superToggle" data-ex="' + esc(en.exId) + '" aria-label="' + (en.super ? '슈퍼세트 풀기' : '다음 운동과 슈퍼세트') + '" title="' + (en.super ? '슈퍼세트 풀기' : '다음 운동과 슈퍼세트로 묶기') + '"><span class="btn-full">' + (en.super ? '슈퍼세트 풀기' : '다음과 슈퍼세트') + '</span><span class="btn-short" aria-hidden="true">' + (en.super ? '풀기' : '슈퍼세트') + '</span></button>';
  h += '</div><div class="exfoot-row">';
  h += '<button class="mini quietbtn" type="button" data-act="exclToggle" data-ex="' + esc(en.exId) + '" title="앞으로 모든 루틴에서 제외해요">영구 제외</button>';
  h += '<button class="mini quietbtn" type="button" data-act="removeEx" data-ex="' + esc(en.exId) + '" title="오늘 운동에서만 빼요">오늘만 빼기</button>';
  h += '</div></div></article>';
  return h;
}
function nowStatusText(s) {
  var c = sessionCounts(s);
  return c.done + '/' + c.total + ' 세트 · ' + fmtClock(elapsedSec()) + (s.paused ? ' · 일시정지' : '');
}
function updateTodayStatus() {
  var s = state.session;
  if (!s) return;
  var c = sessionCounts(s);
  var st = el('todayStatus');
  if (st) st.textContent = nowStatusText(s);
  var pf = el('progFill');
  if (pf) pf.style.width = c.total ? Math.round(c.done / c.total * 100) + '%' : '0%';
}
function routineTotals(r) {
  var all = ((r && r.items) || []).filter(function (it) { return exById(it.ex); });
  var items = all.filter(function (it) { return !isExcluded(it.ex); });
  var sets = 0;
  items.forEach(function (it) { sets += it.sets || 3; });
  return { items: items, sets: sets, excluded: all.length - items.length };
}
function idleStatusText(r) {
  var t = routineTotals(r);
  return '0/' + t.sets + ' 세트 · 00:00';
}
function previewCardHTML(it) {
  var ex = exById(it.ex);
  if (!ex) return '';
  var isTime = ex.type === 'time';
  var sets = it.sets || 3;
  var r = it.reps != null ? it.reps : ex.reps;
  var on = !!state.tipOpen[ex.id];
  var h = '<article class="excard prev" data-ex="' + esc(ex.id) + '">';
  h += '<div class="exhead"><div class="exname-wrap">';
  h += '<i class="mdot" style="background:' + muscleColor(ex.muscle) + '" aria-hidden="true"></i>';
  h += '<h3 class="exname">' + esc(ex.name) + '</h3>';
  h += equipTag(ex.equip);
  h += noEquipTagHTML(ex.equip);
  h += '</div>';
  h += '<button class="tipbtn' + (on ? ' on' : '') + '" type="button" data-act="tip" data-ex="' + esc(ex.id) + '" aria-expanded="' + (on ? 'true' : 'false') + '" aria-label="' + esc(ex.name) + ' 자세 팁"><span>?</span></button>';
  h += '</div>';
  h += '<div class="exmeta"><b>' + esc(ex.muscle) + (ex.also ? ' · ' + esc(ex.also) : '') + '</b> · ' + sets + '세트 × ' + r + (isTime ? '초' : '회') + ownNoteHTML(ex.equip) + '</div>';
  if (on) h += artTipHTML(ex);
  var ptgt = overloadTarget(ex);
  if (ptgt) h += '<p class="overload">' + esc(ptgt.text) + '</p>';
  h += '<div class="exfoot"><div class="exfoot-row"><button class="mini quietbtn" type="button" data-act="exclToggle" data-ex="' + esc(ex.id) + '" title="앞으로 모든 루틴에서 제외해요">영구 제외</button></div></div>';
  h += '</article>';
  return h;
}
function renderToday() {
  renderEquipNotes();
  renderPfHome();
  renderRecovery();
  renderTodayBanner();
  renderWarmupBox();
  renderMemoBox();
  var rcHtml = '';
  REST_OPTS.forEach(function (n) {
    var on = state.rest.sec === n;
    rcHtml += '<button class="chip sm' + (on ? ' on' : '') + '" type="button" data-act="restSec" data-sec="' + n + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + n + '초</button>';
  });
  el('restChips').innerHTML = rcHtml;

  var s = state.session;
  if (!s) { renderTodayPreview(); return; }
  el('startBtn').hidden = true;
  el('startHint').hidden = true;
  el('sessionCtl').hidden = false;
  el('addWrap').hidden = false;
  el('finishBtn').hidden = false;
  el('finishBtn').disabled = false;
  var pb = el('pauseBtn');
  if (pb) {
    pb.textContent = s.paused ? '계속' : '일시정지';
    pb.setAttribute('aria-pressed', s.paused ? 'true' : 'false');
  }
  var c = sessionCounts(s);
  el('todayTitle').textContent = s.routineName;
  el('todayMeta').textContent = s.exercises.length + '종목 · ' + c.total + '세트 · 약 ' + estMinutesFromSets(c.total) + '분';
  el('todayStatus').textContent = nowStatusText(s);
  el('progFill').style.width = c.total ? Math.round(c.done / c.total * 100) + '%' : '0%';

  var found = false;
  var chips = '';
  state.routines.forEach(function (r) {
    var on = r.id === s.routineId;
    if (on) found = true;
    chips += '<button class="chip' + (on ? ' on' : '') + '" type="button" data-act="pickRoutine" data-id="' + esc(r.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(r.name) + '</button>';
  });
  if (!found) chips += '<button class="chip on" type="button" data-act="pickRoutine" data-id="' + esc(s.routineId) + '" aria-pressed="true">' + esc(s.routineName) + '</button>';
  el('routineChips').innerHTML = chips;

  var html = '';
  s.exercises.forEach(function (en) { html += exerciseCardHTML(en); });
  el('exList').innerHTML = html || '<p class="empty">운동이 없어요. 아래에서 운동을 추가해 보세요.</p>';

  var picker = el('addPicker');
  if (state.addPicker) {
    picker.hidden = false;
    var have = {};
    s.exercises.forEach(function (en) { have[en.exId] = 1; });
    var list = allExercises().filter(function (ex) { return !have[ex.id] && !isExcluded(ex.id) && exerciseAvailable(ex); });
    var ph = '';
    list.forEach(function (ex) {
      ph += '<button class="chip pickchip" type="button" data-act="addEx" data-ex="' + esc(ex.id) + '"><span class="pickwrap"><span>' + esc(ex.name) + ' <span class="q">· ' + esc(ex.muscle) + '</span></span></span></button>';
    });
    picker.innerHTML = ph || '<p class="empty">추가할 수 있는 운동이 없어요.</p>';
  } else {
    picker.hidden = true;
    picker.innerHTML = '';
  }
  el('finishBtn').textContent = c.done ? '운동 완료 (' + c.done + '/' + c.total + ' 세트)' : '운동 완료';
  updateRestUI();
}
function renderTodayPreview() {
  var r = previewRoutine();
  el('sessionCtl').hidden = true;
  el('addWrap').hidden = true;
  el('addPicker').hidden = true;
  el('addPicker').innerHTML = '';
  el('finishBtn').hidden = true;
  el('finishBtn').disabled = true;
  el('finishBtn').textContent = '운동 완료';
  el('startHint').hidden = !r;
  var t = routineTotals(r);
  if (!r) {
    el('todayTitle').textContent = '오늘 운동';
    el('todayMeta').textContent = '루틴을 먼저 만들어 주세요';
    el('todayStatus').textContent = '0/0 세트 · 00:00';
    el('progFill').style.width = '0%';
    el('routineChips').innerHTML = '';
    el('exList').innerHTML = '<p class="empty">루틴 탭에서 루틴을 만들면 여기에 운동이 나와요.</p>';
    el('startBtn').hidden = false;
    el('startBtn').disabled = true;
    updateRestUI();
    return;
  }
  el('startBtn').hidden = false;
  el('startBtn').disabled = !t.items.length;
  el('todayTitle').textContent = r.name;
  el('todayMeta').textContent = t.items.length + '종목 · ' + t.sets + '세트 · 약 ' + estMinutesFromSets(t.sets) + '분' + (t.excluded ? ' · 제외 ' + t.excluded + '개' : '') + ' · 시작 전';
  el('todayStatus').textContent = idleStatusText(r);
  el('progFill').style.width = '0%';
  var chips = '';
  state.routines.forEach(function (x) {
    var on = x.id === r.id;
    chips += '<button class="chip' + (on ? ' on' : '') + '" type="button" data-act="pickRoutine" data-id="' + esc(x.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(x.name) + '</button>';
  });
  if (!findRoutine(r.id)) chips += '<button class="chip on" type="button" data-act="pickRoutine" data-id="' + esc(r.id) + '" aria-pressed="true">' + esc(r.name) + '</button>';
  el('routineChips').innerHTML = chips;
  var html = '';
  t.items.forEach(function (it) { html += previewCardHTML(it); });
  var emptyMsg = (t.excluded || r.planDay) ? '제외한 운동뿐이라 이 미리보기에 남은 운동이 없어요. 도감 탭에서 해제하거나 다른 루틴을 골라 주세요.' : '이 루틴에 담긴 운동이 없어요. 루틴 탭에서 편집해 보세요.';
  el('exList').innerHTML = html || '<p class="empty">' + emptyMsg + '</p>';
  updateRestUI();
}

/* ---------- 맞춤 설계 렌더 ---------- */
function goalHeadSummary() {
  var g = state.goal;
  var bits = [];
  if (g.build.length) bits.push('키우기 ' + g.build.length);
  if (g.cut.length) bits.push('빼기 ' + g.cut.length);
  bits.push('주 ' + g.days + '일');
  bits.push(g.mins + '분');
  bits.push(g.level);
  if (state.excluded.length) bits.push('제외 ' + state.excluded.length + '개');
  return bits.join(' · ');
}
function planSummaryHTML(plan) {
  var maxMin = 0;
  plan.dayList.forEach(function (d) { if (d.estMin > maxMin) maxMin = d.estMin; });
  var next = nextPlanDay(plan);
  for (var k = 0; k < plan.dayList.length; k++) {
    var cand = (next + k) % plan.dayList.length;
    if (plan.dayList[cand].items && plan.dayList[cand].items.length) { next = cand; break; }
  }
  var bLabels = plan.build.map(subLabel).join(' · ') || '선택 없음';
  var cLabels = plan.cut.map(cutLabel).join(' · ') || '선택 없음';
  var h = '<div class="planhead">';
  h += '<div class="plan-title">추천 ' + plan.days + '일 루틴</div>';
  h += '<div class="planmeta">주 ' + plan.days + '일 · 1회 약 ' + maxMin + '분 · 권장 휴식 <b>' + plan.restSec + '초</b> · 강도 <b>' + esc(plan.level) + '</b></div>';
  h += '<div class="planmeta">키우기 <b>' + esc(bLabels) + '</b><br>빼기 <b>' + esc(cLabels) + '</b></div>';
  if (state.excluded.length) h += '<div class="planmeta">' + icon('ban', 13) + ' 제외한 운동 <b>' + state.excluded.length + '개</b> — 설계에서 빠졌어요</div>';
  h += '<button class="btn primary wide" type="button" data-act="selectPlan" data-day="' + next + '">' + (next + 1) + '일차를 오늘 운동으로 불러오기</button>';
  h += '</div>';
  plan.dayList.forEach(function (d, i) {
    var mainN = 0, finN = 0;
    d.items.forEach(function (it) { if (it.role === 'finish') finN++; else mainN++; });
    var fl = (d.focus || []).map(subLabel).join(' · ');
    h += '<div class="pday">';
    h += '<div class="pday-head"><b>' + esc(d.name) + '</b><span class="tag">' + (d.items.length ? '약 ' + d.estMin + '분' : '남은 운동 없음') + '</span></div>';
    h += '<div class="pday-focus' + (fl ? '' : ' none') + '">' + (fl ? '집중 부위 · ' + esc(fl) : '균형 루틴 · 고른 키우기 부위 없음') + '</div>';
    if (!d.items.length) {
      h += '<div class="pday-empty">제외한 운동뿐이라 이 날짜에 설계할 운동이 없어요. 도감 탭에서 하나 이상 해제하거나 조건을 바꿔 다시 설계해 주세요.</div>';
      h += '</div>';
      return;
    }
    h += '<div class="pday-meta">' + (finN ? '본운동 ' + mainN + '종목 + 마무리 ' + finN + '종목' : mainN + '종목') + ' · ' + d.totalSets + '세트 · 휴식 ' + plan.restSec + '초</div>';
    h += '<div class="rlist-mini">';
    d.items.forEach(function (it) {
      var ex = exById(it.ex);
      if (!ex) return;
      h += '<span class="' + it.role + '">' + esc(ex.name) + ' ' + it.sets + '×' + it.reps + (ex.type === 'time' ? '초' : '') + '</span>';
    });
    h += '</div>';
    h += '<div class="pday-foot"><button class="btn small" type="button" data-act="selectPlan" data-day="' + i + '">' + (i + 1) + '일차 불러오기</button></div>';
    h += '</div>';
  });
  return h;
}
function renderGoal() {
  var g = state.goal;
  if (!g) return;
  var body = el('goalBody'), tog = el('goalToggle');
  if (body) body.hidden = !state.goalOpen;
  if (tog) tog.setAttribute('aria-expanded', state.goalOpen ? 'true' : 'false');
  if (el('goalSummary')) el('goalSummary').textContent = goalHeadSummary();
  if (el('goalBuildCount')) el('goalBuildCount').textContent = g.build.length ? g.build.length + '곳 선택' : '여러 개 선택 가능';
  if (el('goalCutCount')) el('goalCutCount').textContent = g.cut.length ? g.cut.length + '곳 선택' : '';
  var gh = '';
  SUB_GROUPS.forEach(function (grp) {
    var n = 0;
    var chips = '';
    grp.items.forEach(function (it) {
      var on = g.build.indexOf(it.id) >= 0;
      if (on) n++;
      chips += '<button class="chip sm' + (on ? ' on' : '') + '" type="button" data-act="goalBuild" data-v="' + it.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + (on ? icon('check', 13) : '') + esc(it.label) + '</button>';
    });
    gh += '<div class="goal-group"><div class="goal-glabel"><b>' + esc(grp.region) + '</b>' + (n ? '<span class="goal-gcount">' + n + '/' + grp.items.length + '</span>' : '') + '</div><div class="chiprow">' + chips + '</div></div>';
  });
  if (el('goalBuildGroups')) el('goalBuildGroups').innerHTML = gh;
  var ch = '';
  CUT_AREAS.forEach(function (a) {
    var on = g.cut.indexOf(a.id) >= 0;
    ch += '<button class="chip sm' + (on ? ' on' : '') + '" type="button" data-act="goalCut" data-v="' + a.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + (on ? icon('check', 13) : '') + esc(a.label) + '</button>';
  });
  if (el('goalCutChips')) el('goalCutChips').innerHTML = ch;
  var dh = '';
  GOAL_DAYS.forEach(function (n) {
    var on = g.days === n;
    dh += '<button class="chip sm' + (on ? ' on' : '') + '" type="button" data-act="goalDays" data-v="' + n + '" aria-pressed="' + (on ? 'true' : 'false') + '">주 ' + n + '일</button>';
  });
  if (el('goalDaysChips')) el('goalDaysChips').innerHTML = dh;
  var mh = '';
  GOAL_MINS.forEach(function (n) {
    var on = g.mins === n;
    mh += '<button class="chip sm' + (on ? ' on' : '') + '" type="button" data-act="goalMins" data-v="' + n + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + n + '분</button>';
  });
  if (el('goalMinsChips')) el('goalMinsChips').innerHTML = mh;
  var lh = '';
  GOAL_LEVELS.forEach(function (v) {
    var on = g.level === v;
    lh += '<button class="chip sm' + (on ? ' on' : '') + '" type="button" data-act="goalLevel" data-v="' + esc(v) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(v) + '</button>';
  });
  if (el('goalLevelChips')) el('goalLevelChips').innerHTML = lh;
  if (el('goalResult')) el('goalResult').innerHTML = g.plan ? planSummaryHTML(g.plan) : '';
}

function estMinutesFromSets(totalSets) {
  if (!totalSets) return 0;
  return Math.max(5, Math.round(totalSets * 68 / 60));
}
function routineCardHTML(r, activeId) {
  var all = (r.items || []).filter(function (it) { return exById(it.ex); });
  var items = all.filter(function (it) { return !isExcluded(it.ex); });
  var excN = all.length - items.length;
  var totalSets = 0, mus = [], mini = '';
  all.forEach(function (it) {
    var ex = exById(it.ex);
    var sets = it.sets || 3;
    var reps = it.reps != null ? it.reps : ex.reps;
    var tail = sets + '×' + reps + (ex.type === 'time' ? '초' : '');
    if (isExcluded(ex.id)) {
      mini += '<span class="excluded">제외 · ' + esc(ex.name) + ' ' + tail + '</span>';
      return;
    }
    if (!exerciseAvailable(ex)) {
      totalSets += sets;
      if (mus.indexOf(ex.muscle) < 0) mus.push(ex.muscle);
      mini += '<span class="noequip">기구 없음 · ' + esc(ex.name) + ' ' + tail + '</span>';
      return;
    }
    totalSets += sets;
    if (mus.indexOf(ex.muscle) < 0) mus.push(ex.muscle);
    mini += '<span>' + esc(ex.name) + ' ' + tail + '</span>';
  });
  var h = '<article class="rcard' + (r.id === activeId ? ' on' : '') + '">';
  h += '<div class="rname-row"><h3 class="rname">' + esc(r.name) + '</h3><span class="tag">' + (r.builtin ? '기본' : '내 루틴') + '</span></div>';
  h += '<div class="rmeta">' + esc(mus.join(' · ')) + (mus.length ? ' · ' : '') + items.length + '종목 · ' + totalSets + '세트 · 약 ' + estMinutesFromSets(totalSets) + '분' + (excN ? ' · 제외 ' + excN + '개' : '') + '</div>';
  h += '<div class="rlist-mini">' + mini + '</div>';
  h += '<div class="rfoot">';
  h += '<button class="btn primary" type="button" data-act="startRoutine" data-id="' + esc(r.id) + '">오늘 운동에 올리기</button>';
  h += '<button class="btn small" type="button" data-act="editRoutine" data-id="' + esc(r.id) + '">편집</button>';
  h += '<button class="btn small danger-ghost" type="button" data-act="askDeleteRoutine" data-id="' + esc(r.id) + '">삭제</button>';
  h += '</div></article>';
  return h;
}
function renderRoutines() {
  renderGoal();
  renderSchedule();
  var activeId = state.session ? state.session.routineId : state.previewId;
  var html = '';
  state.routines.forEach(function (r) { html += routineCardHTML(r, activeId); });
  el('routineList').innerHTML = html || '<p class="empty">루틴이 없어요. + 새 루틴으로 만들어 보세요.</p>';
  if (state.builder) renderBuilder();
}
function renderLibList() {
  var all = allExercises().filter(function (ex) { return exerciseAvailable(ex); });
  var list = all.filter(libMatch);
  el('libCount').textContent = '보유 기구 운동 ' + all.length + '개 · 보기 ' + list.length + '개';
  var h = '';
  list.forEach(function (ex) {
    var open = state.libOpen === ex.id;
    var excNow = isExcluded(ex.id);
    h += '<article class="libcard' + (excNow ? ' excluded' : '') + '">';
    h += '<div class="librow">';
    h += '<button class="libhead" type="button" data-act="expandEx" data-ex="' + esc(ex.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '">';
      h += '<i class="mdot" style="background:' + muscleColor(ex.muscle) + '" aria-hidden="true"></i>';
    h += '<span class="libname">' + esc(ex.name) + '</span>';
    h += equipTag(ex.equip);
    if (excNow) h += '<span class="tag exc-tag">제외됨</span>';
    if (ex.custom) h += '<span class="tag">직접 추가</span>';
    h += '</button>';
    h += '<button class="libtog' + (excNow ? ' on' : '') + '" type="button" data-act="exclToggle" data-ex="' + esc(ex.id) + '" aria-pressed="' + (excNow ? 'true' : 'false') + '" aria-label="' + esc(ex.name) + (excNow ? ' 영구 제외 해제' : ' 영구 제외') + '" title="앞으로 모든 루틴에서 제외해요">' + (excNow ? '제외 해제' : '영구 제외') + '</button>';
    h += '</div>';
    if (open) {
      var pr = getPR(ex.id);
      h += '<div class="libbody">';
      h += '<div class="libmeta">부위 <b>' + esc(ex.muscle) + (ex.also ? ' · ' + esc(ex.also) : '') + '</b> · 장비 <b>' + esc(ex.equip) + '</b> · 기본 <b>' + (ex.type === 'time' ? ex.reps + '초' : ex.reps + '회') + '</b>' + (excNow ? ' · <b>지금 제외 중</b>' : '') + '</div>';
      h += artTipHTML(ex);
      h += '<div class="libpr">' + (pr ? '최고 기록 <b>' + esc(prTextFor(ex.id)) + '</b>' : '아직 기록 없음') + '</div>';
      if (state.histEx === ex.id) h += exHistoryHTML(ex.id);
      h += '<div class="libactions">';
      h += '<button class="btn small ghost" type="button" data-act="exHist" data-ex="' + esc(ex.id) + '">' + (state.histEx === ex.id ? '히스토리 닫기' : icon('chart', 14) + '히스토리') + '</button>';
      h += '<button class="btn small primary" type="button" data-act="addToToday" data-ex="' + esc(ex.id) + '">+ 오늘 운동에 추가</button>';
      if (ex.custom) h += '<button class="btn small danger-ghost" type="button" data-act="askDeleteCustomEx" data-ex="' + esc(ex.id) + '">삭제</button>';
      h += '</div></div>';
    }
    h += '</article>';
  });
  el('libList').innerHTML = h || '<p class="empty">조건에 맞는 운동이 없어요. 검색어나 필터를 바꿔 보세요.</p>';
}
function renderLibrary() {
  var mh = '';
  MUSCLES.forEach(function (m) {
    var on = state.libMuscle === m;
    mh += '<button class="chip' + (on ? ' on' : '') + '" type="button" data-act="libMuscle" data-v="' + esc(m) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(m) + '</button>';
  });
  el('libMuscleChips').innerHTML = mh;
  var eh = '';
  var equipChips = ownedEquips(state.equipment);
  if (equipChips.indexOf(state.libEquip) < 0) state.libEquip = '전체';
  equipChips.forEach(function (q) {
    var on = state.libEquip === q;
    eh += '<button class="chip' + (on ? ' on' : '') + '" type="button" data-act="libEquip" data-v="' + esc(q) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(q) + '</button>';
  });
  el('libEquipChips').innerHTML = eh;
  var eob = el('libExclOnlyBtn');
  if (eob) {
    eob.classList.toggle('on', !!state.libExclOnly);
    eob.setAttribute('aria-pressed', state.libExclOnly ? 'true' : 'false');
    eob.innerHTML = state.libExclOnly ? icon('check', 13) + '제외됨만' : '제외됨만';
  }
  el('custForm').hidden = !state.custForm;
  renderLibList();
}
function renderHistory() {
  var logs = getLogs();
  var now = new Date();
  var monday = weekStart(now);
  var mondayTs = monday.getTime();
  var weekLogs = logs.filter(function (l) { return l.ts >= mondayTs && l.ts < mondayTs + 7 * 86400000; });
  var totalSets = 0, totalVol = 0;
  logs.forEach(function (l) { totalSets += l.sets || 0; totalVol += l.vol || 0; });
  el('statWeek').textContent = weekLogs.length + '회';
  el('statSets').textContent = comma(totalSets);
  el('statVol').textContent = comma(totalVol) + 'kg';
  var pfDays = {};
  logs.forEach(function (l) { pfDays[dateKey(new Date(l.ts))] = 1; });
  var pfDayCount = Object.keys(pfDays).length;
  var pfTd = el('pfTotalDays');
  if (pfTd) pfTd.textContent = '총 ' + pfDayCount + '일 운동 완료';
  var pfLv = el('pfLevel');
  if (pfLv) pfLv.textContent = '화이트 ' + (1 + Math.floor(pfDayCount / 30));
  var pfWt = el('pfWeightText');
  if (pfWt) {
    var pfBody = (state.body || []);
    var pfLatest = pfBody[pfBody.length - 1];
    pfWt.innerHTML = pfLatest ? ('최근 몸무게<br>' + pfLatest.kg + 'kg') : '오늘 몸무게를<br>입력하세요!';
  }

  var sun = new Date(mondayTs + 6 * 86400000);
  el('weekRange').textContent = (monday.getMonth() + 1) + '/' + monday.getDate() + ' – ' + (sun.getMonth() + 1) + '/' + sun.getDate();

  var dayNames = ['월', '화', '수', '목', '금', '토', '일'];
  var counts = {};
  logs.forEach(function (l) {
    var k = dateKey(new Date(l.ts));
    counts[k] = (counts[k] || 0) + 1;
  });
  var todayK = dateKey(now);
  var wh = '';
  for (var d = 0; d < 7; d++) {
    var dt = new Date(mondayTs + d * 86400000);
    var k2 = dateKey(dt);
    var cnt = counts[k2] || 0;
    var isToday = k2 === todayK;
    wh += '<div class="wd' + (isToday ? ' today' : '') + '"><i class="wdot' + (cnt ? ' on' : '') + '"></i><span>' + dayNames[d] + '</span>' + (cnt > 1 ? '<em class="wcnt">' + cnt + '</em>' : '') + '</div>';
  }
  el('weekStrip').innerHTML = wh;
  renderAnalysis(logs);
  renderCalendar(logs);
  renderBody();

  var prs = getPRs().slice(0, 8);
  var ph = '';
  prs.forEach(function (p) {
    var ex = exById(p.exId);
    var nm = ex ? ex.name : (p.name || p.exId);
    ph += '<button class="prrow prbtn" type="button" data-act="exHistGoto" data-ex="' + esc(p.exId) + '"><span class="prname">' + esc(nm) + ' ' + icon('chart', 13) + '</span><span class="prrec">' + esc(prRecordText(p)) + '</span></button>';
  });
  el('prList').innerHTML = ph || '<p class="empty">최고 기록은 운동을 완료하면 자동으로 쌓여요.</p>';

  var hh = '';
  logs.forEach(function (l) {
    var open = state.historyOpen === l.ts;
    hh += '<article class="logitem">';
    hh += '<button class="loghead" type="button" data-act="toggleLog" data-id="' + l.ts + '" aria-expanded="' + (open ? 'true' : 'false') + '">';
    hh += '<span class="logtop"><b>' + esc(l.routine || '운동') + '</b><span class="logdate">' + fmtDate(l.ts) + '</span></span>';
    hh += '<span class="logmeta">' + fmtMinute(l.dur) + ' · ' + (l.sets || 0) + '세트 · ' + comma(l.vol || 0) + 'kg</span>';
    hh += '</button>';
    if (open) {
      var editing = state.logEdit === l.ts;
      hh += '<div class="logbody">';
      if (l.memo || (l.pain && l.pain.length) || l.warmup) {
        hh += '<p class="logmemo">' + (l.warmup ? '🔥 워밍업 완료 ' : '')
          + (l.pain && l.pain.length ? '🤕 통증: ' + esc(l.pain.join(' · ')) + ' ' : '')
          + (l.memo ? '📝 ' + esc(l.memo) : '') + '</p>';
      }
      if (editing) {
        (l.ex || []).forEach(function (en, ei) {
          hh += '<div class="logedit-ex"><b>' + esc(en.name) + '</b>';
          en.sets.forEach(function (st, si) {
            hh += '<span class="logedit-set">' + (si + 1) + '세트 '
              + (isWeightedEquip(en.equip) ? '<input class="num" type="number" inputmode="decimal" step="0.5" min="0" max="500" data-field="logW" data-ts="' + l.ts + '" data-ei="' + ei + '" data-si="' + si + '" value="' + fmtNum(st.w) + '" aria-label="무게 kg">kg × ' : '')
              + '<input class="num" type="number" inputmode="numeric" min="0" max="999" data-field="logR" data-ts="' + l.ts + '" data-ei="' + ei + '" data-si="' + si + '" value="' + st.r + '" aria-label="' + (en.type === 'time' ? '초' : '횟수') + '">' + (en.type === 'time' ? '초' : '회') + '</span>';
          });
          hh += '</div>';
        });
        hh += '<textarea class="text memoinput" rows="2" data-field="logMemo" data-ts="' + l.ts + '" placeholder="메모">' + esc(l.memo || '') + '</textarea>';
        hh += '<div class="logactions"><button class="mini primary-mini" type="button" data-act="logEditSave" data-id="' + l.ts + '">수정 저장</button>'
          + '<button class="mini quietbtn" type="button" data-act="logEdit" data-id="' + l.ts + '">취소</button></div>';
      } else {
        hh += '<ul class="logex">';
        (l.ex || []).forEach(function (en) {
          hh += '<li><span>' + esc(en.name) + '</span><span class="quiet">' + esc(summarizeSets(en))
            + (en.rpe != null ? ' · RPE ' + en.rpe : '') + (en.fail ? ' · 실패' : '') + '</span></li>';
        });
        hh += '</ul><div class="logactions"><button class="mini" type="button" data-act="logEdit" data-id="' + l.ts + '">기록 수정</button>'
          + '<button class="mini danger-ghost" type="button" data-act="askDeleteLog" data-id="' + l.ts + '">이 기록 삭제</button></div>';
      }
      hh += '</div>';
    }
    hh += '</article>';
  });
  el('histList').innerHTML = hh || '<p class="empty">아직 기록이 없어요. 첫 운동을 완료하면 여기에 쌓여요.</p>';
}
function renderAll() {
  renderToday();
  renderRoutines();
  renderLibrary();
  renderHistory();
  renderAnalysisView();
  renderExcluded();
  updateRestUI();
}

/* ============================================================ 근육 회복 · 분석 그래프
 * 기존 logs 파생 계산(JWStats)만으로 표시한다. 새 저장 키 없음. */
function recoveryStatusText(r) {
  if (r.status === 'none') return '기록 없음';
  var d = new Date(r.lastTs);
  var when = (d.getMonth() + 1) + '/' + d.getDate() + ' · ' + r.sets + '세트';
  if (r.status === 'ready') return '회복 완료 · ' + when;
  return '회복 중 · 약 ' + r.remainHours + '시간 남음 · ' + when;
}
function renderRecovery() {
  var box = el('recoveryBody');
  if (!box) return;
  var rows = JWStats.recovery(getLogs(), Date.now());
  var ready = rows.filter(function (r) { return r.status === 'ready'; }).length;
  var recovering = rows.filter(function (r) { return r.status === 'recovering'; }).length;
  var sum = el('recoverySummary');
  if (sum) sum.textContent = recovering ? ('회복 완료 ' + ready + '부위 · 회복 중 ' + recovering + '부위') : (ready ? '전부 회복 완료' : '');
  if (!rows.some(function (r) { return r.status !== 'none'; })) {
    box.innerHTML = '<p class="empty">아직 운동 기록이 없어요. 운동을 완료하면 부위별 회복 상태가 여기에 표시돼요.</p>';
    return;
  }
  var h = '';
  rows.forEach(function (r) {
    h += '<div class="recrow">'
      + '<span class="mdot" style="background:' + muscleColor(r.muscle) + '"></span>'
      + '<span class="recname">' + esc(r.muscle) + '</span>'
      + '<span class="recbar"><i style="width:' + r.pct + '%;background:' + muscleColor(r.muscle) + '"></i></span>'
      + '<span class="recpct">' + (r.status === 'none' ? '—' : r.pct + '%') + '</span>'
      + '<span class="recmeta">' + esc(recoveryStatusText(r)) + '</span>'
      + '</div>';
  });
  box.innerHTML = h;
}
function renderAnalysis(logs) {
  logs = logs || getLogs();
  var streakEl = el('streakText');
  if (streakEl) {
    var streak = JWStats.streakDays(logs, Date.now());
    streakEl.textContent = streak > 0 ? ('🔥 ' + streak + '일 연속 운동 중') : '연속 기록 없음';
  }
  var chart = el('weeklyChart');
  if (chart) {
    var weeks = JWStats.weeklyVolume(logs, Date.now(), 8);
    var max = 0;
    weeks.forEach(function (w) { if (w.vol > max) max = w.vol; });
    if (!max && !weeks.some(function (w) { return w.count > 0; })) {
      chart.innerHTML = '<p class="empty">아직 기록이 없어요. 운동을 완료하면 주간 볼륨 그래프가 그려져요.</p>';
    } else {
      var h = '<div class="barchart" role="img" aria-label="최근 8주 주간 볼륨 그래프">';
      weeks.forEach(function (w) {
        var pct = max ? Math.max(2, Math.round(w.vol / max * 100)) : 2;
        h += '<div class="barcol' + (w.current ? ' cur' : '') + '" title="' + w.label + ' 주 · ' + comma(w.vol) + 'kg · ' + w.sets + '세트 · ' + w.count + '회">'
          + '<span class="barval">' + (w.vol ? comma(w.vol) : '') + '</span>'
          + '<span class="barwrap"><i style="height:' + pct + '%"></i></span>'
          + '<span class="barlabel">' + w.label + '</span></div>';
      });
      h += '</div><p class="hint">막대 위 숫자는 그 주 총 볼륨(kg)예요. 맨 오른쪽이 이번 주예요.</p>';
      chart.innerHTML = h;
    }
  }
  var dist = el('muscleDist');
  if (dist) {
    var since = Date.now() - 28 * 86400000;
    var d = JWStats.muscleDistribution(logs, since);
    if (!d.total) {
      dist.innerHTML = '<p class="empty">최근 4주 기록이 없어요.</p>';
    } else {
      var dh = '';
      d.rows.forEach(function (r) {
        dh += '<div class="recrow">'
          + '<span class="mdot" style="background:' + muscleColor(r.muscle) + '"></span>'
          + '<span class="recname">' + esc(r.muscle) + '</span>'
          + '<span class="recbar"><i style="width:' + r.pct + '%;background:' + muscleColor(r.muscle) + '"></i></span>'
          + '<span class="recpct">' + r.pct + '%</span>'
          + '<span class="recmeta">' + r.sets + '세트</span>'
          + '</div>';
      });
      dist.innerHTML = dh;
    }
  }
}


/* ============================================================ 플랜핏 스타일 홈 · 분석 (v24)
 * 기존 logs·루틴 파생 계산만으로 표시한다. 새 저장 키 없음. 커뮤니티·광고·프리미엄 없음. */
function pfKcalFromSets(sets) { return Math.round((Number(sets) || 0) * 15.5); }
function renderPfHome() {
  var musBox = el('pfMuscles'), statBox = el('pfStats');
  if (!musBox || !statBox) return;
  var muscles = [], exCount = 0, setCount = 0;
  if (state.session) {
    state.session.exercises.forEach(function (en) {
      exCount++; setCount += (en.sets || []).length;
      if (en.muscle && muscles.indexOf(en.muscle) < 0) muscles.push(en.muscle);
    });
  } else {
    var r = previewRoutine();
    var t = routineTotals(r);
    exCount = t.items.length; setCount = t.sets;
    t.items.forEach(function (it) {
      var ex = exById(it.ex);
      if (ex && muscles.indexOf(ex.muscle) < 0) muscles.push(ex.muscle);
    });
  }
  var planLabel = el('pfPlanLabel');
  if (planLabel) planLabel.textContent = state.session ? '운동 중' : '오늘 플랜';
  musBox.innerHTML = muscles.length ? muscles.map(function (m) {
    return '<span class="pf-muscle"><i style="background:' + muscleColor(m) + '"></i>' + esc(m) + '</span>';
  }).join('') : '<span class="quiet">루틴을 만들면 오늘 부위가 여기에 나와요.</span>';
  var mins = estMinutesFromSets(setCount);
  statBox.innerHTML =
    '<div class="pf-stat"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11"/></svg><span>' + exCount + '개의 운동</span></div>'
    + '<div class="pf-stat"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/></svg><span>' + setCount + '세트 · 약 ' + mins + '분</span></div>'
    + '<div class="pf-stat"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c1 3-2 4.5-2 7a4 4 0 0 0 8 0c0-1.5-.5-2.5-1.5-4C15 7.5 14 8 13.5 8 14.5 6 13.5 4 12 3Z"/><path d="M6.5 13.5A6 6 0 1 0 17.5 13.5"/></svg><span>약 ' + pfKcalFromSets(setCount) + ' kcal</span></div>';
}
function pfRadarSVG(rows, maxVal, suffix) {
  /* rows: [{label, value}] 6~7축 레이더. 값은 maxVal 기준 0~1로 정규화 */
  var n = rows.length, cx = 110, cy = 100, R = 68;
  function pt(i, frac) {
    var ang = -Math.PI / 2 + i * 2 * Math.PI / n;
    return (cx + R * frac * Math.cos(ang)).toFixed(1) + ',' + (cy + R * frac * Math.sin(ang)).toFixed(1);
  }
  var h = '<svg class="pf-radar" viewBox="0 0 220 200" role="img" aria-label="부위별 레이더 그래프">';
  [1, 0.66, 0.33].forEach(function (f) {
    h += '<polygon points="' + rows.map(function (_, i) { return pt(i, f); }).join(' ') + '" fill="none" stroke="#1e2633" stroke-width="1"/>';
  });
  rows.forEach(function (_, i) {
    var p = pt(i, 1).split(',');
    h += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0] + '" y2="' + p[1] + '" stroke="#1e2633" stroke-width="1"/>';
  });
  h += '<polygon points="' + rows.map(function (r, i) {
    return pt(i, maxVal ? Math.max(0.04, Math.min(1, r.value / maxVal)) : 0.04);
  }).join(' ') + '" fill="rgba(167,139,250,.28)" stroke="#a78bfa" stroke-width="2" stroke-linejoin="round"/>';
  rows.forEach(function (r, i) {
    var ang = -Math.PI / 2 + i * 2 * Math.PI / n;
    var lx = cx + (R + 16) * Math.cos(ang), ly = cy + (R + 13) * Math.sin(ang);
    h += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle" class="pf-radar-label">' + esc(r.label) + '</text>'
      + '<text x="' + lx.toFixed(1) + '" y="' + (ly + 12).toFixed(1) + '" text-anchor="middle" class="pf-radar-val">' + esc(String(r.value)) + suffix + '</text>';
  });
  return h + '</svg>';
}
function renderAnalysisView() {
  var logs = getLogs();
  renderAnalysis(logs);
  /* 최근 7일 */
  var metric = state.pfMetric || 'sets';
  document.querySelectorAll('.pf-segbtn').forEach(function (b) {
    var on = b.getAttribute('data-v') === metric;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  var today = new Date(); today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  var days = [];
  for (var d = 6; d >= 0; d--) {
    var dt = new Date(today.getTime() - d * 86400000);
    days.push({ key: dateKey(dt), label: (dt.getMonth() + 1) + '/' + dt.getDate(), vol: 0, sets: 0, mins: 0, count: 0 });
  }
  var byKey = {};
  days.forEach(function (x) { byKey[x.key] = x; });
  logs.forEach(function (l) {
    var x = byKey[dateKey(new Date(l.ts))];
    if (!x) return;
    x.vol += l.vol || 0; x.sets += l.sets || 0; x.mins += Math.round((l.dur || 0) / 60); x.count++;
  });
  var range = el('pf7Range');
  if (range) range.textContent = days[0].label + ' – ' + days[6].label;
  var chart = el('pf7Chart');
  if (chart) {
    if (!days.some(function (x) { return x.count > 0; })) {
      chart.innerHTML = '<p class="empty">최근 7일 내 기록이 없습니다.<br>운동 후 성장을 확인하세요!</p>';
    } else {
      var vals = days.map(function (x) { return metric === 'vol' ? x.vol : metric === 'mins' ? x.mins : pfKcalFromSets(x.sets); });
      var max = Math.max.apply(null, vals.concat([1]));
      var unit = metric === 'vol' ? 'kg' : metric === 'mins' ? '분' : 'kcal';
      var h = '<div class="pf7chart" role="img" aria-label="최근 7일 ' + unit + ' 그래프">';
      days.forEach(function (x, i) {
        var pct = vals[i] ? Math.max(4, Math.round(vals[i] / max * 100)) : 2;
        h += '<div class="barcol' + (i === 6 ? ' cur' : '') + '" title="' + x.label + ' · ' + comma(vals[i]) + unit + ' · ' + x.sets + '세트">'
          + '<span class="barval">' + (vals[i] ? comma(vals[i]) : '') + '</span>'
          + '<span class="barwrap pf7wrap"><i style="height:' + pct + '%"></i></span>'
          + '<span class="barlabel">' + x.label + '</span></div>';
      });
      chart.innerHTML = h + '</div><p class="hint">막대 위 숫자는 그날 ' + (metric === 'sets' ? '추정 칼로리(kcal, 세트 기준)' : unit) + '예요.</p>';
    }
  }
  /* 근육 피로도 = 회복률의 반대 */
  var fat = el('pfFatigue');
  if (fat) {
    var rows = JWStats.recovery(logs, Date.now());
    if (!rows.some(function (r) { return r.status !== 'none'; })) {
      fat.innerHTML = '<p class="empty">아직 운동 기록이 없어요. 운동을 완료하면 부위별 피로도가 여기에 표시돼요.</p>';
    } else {
      var fh = '<div class="pf-bodyrow">';
      rows.forEach(function (r) {
        var fatigue = r.status === 'none' ? 0 : 100 - r.pct;
        fh += '<span class="pf-muscle pf-fatigue"><i style="background:' + muscleColor(r.muscle) + ';opacity:' + (r.status === 'none' ? '0.25' : String(0.35 + fatigue / 160)) + '"></i>'
          + esc(r.muscle) + '<em>' + (r.status === 'none' ? '기록 없음' : '피로도 ' + fatigue + '%') + '</em></span>';
      });
      fh += '</div>';
      rows.filter(function (r) { return r.status === 'recovering'; }).forEach(function (r) {
        fh += '<div class="recrow"><span class="mdot" style="background:' + muscleColor(r.muscle) + '"></span>'
          + '<span class="recname">' + esc(r.muscle) + '</span>'
          + '<span class="recbar"><i style="width:' + (100 - r.pct) + '%;background:' + muscleColor(r.muscle) + '"></i></span>'
          + '<span class="recpct">' + (100 - r.pct) + '%</span>'
          + '<span class="recmeta">회복까지 약 ' + r.remainHours + '시간</span></div>';
      });
      fat.innerHTML = fh + '<p class="hint">피로도는 마지막 운동 세트 수와 지난 시간으로 추정한 값이에요. 0%에 가까울수록 회복된 상태예요.</p>';
    }
  }
  /* 강점·취약점 + 균형: 최근 4주 부위별 세트 */
  var dist = JWStats.muscleDistribution(logs, Date.now() - 28 * 86400000);
  var perMuscle = {};
  dist.rows.forEach(function (r) { perMuscle[r.muscle] = r.sets; });
  var radarRows = JWStats.MUSCLE_LIST.map(function (m) { return { label: m, value: perMuscle[m] || 0 }; });
  var radarMax = Math.max.apply(null, radarRows.map(function (r) { return r.value; }).concat([1]));
  var radar = el('pfRadar');
  if (radar) {
    if (!dist.total) radar.innerHTML = '<p class="empty">최근 4주 기록이 없어요. 운동을 쌓으면 부위별 강점·취약점이 그려져요.</p>';
    else {
      var sorted = radarRows.slice().sort(function (x, y) { return y.value - x.value; });
      radar.innerHTML = pfRadarSVG(radarRows, radarMax, '세트')
        + '<p class="hint">최근 4주 기준 · 가장 많이 한 부위는 <b>' + esc(sorted[0].label) + '</b>(' + sorted[0].value + '세트), '
        + '가장 적은 부위는 <b>' + esc(sorted[sorted.length - 1].label) + '</b>(' + sorted[sorted.length - 1].value + '세트)예요.</p>';
    }
  }
  var bal = el('pfBalance');
  if (bal) {
    if (!dist.total) bal.innerHTML = '<p class="empty">최근 4주 기록이 없어요.</p>';
    else {
      var pctRows = JWStats.MUSCLE_LIST.map(function (m) {
        return { label: m, value: Math.round((perMuscle[m] || 0) / dist.total * 100) };
      });
      var pctMax = Math.max.apply(null, pctRows.map(function (r) { return r.value; }).concat([1]));
      var missing = pctRows.filter(function (r) { return r.value === 0; }).map(function (r) { return r.label; });
      bal.innerHTML = pfRadarSVG(pctRows, pctMax, '%')
        + '<p class="hint">' + (missing.length
          ? '최근 4주 동안 <b>' + esc(missing.join(' · ')) + '</b> 부위는 한 번도 안 했어요. 다음 루틴에 넣어 보세요.'
          : '모든 부위를 골고루 하고 있어요. 지금 균형을 유지해 보세요.') + '</p>';
    }
  }
  /* 이번 주 vs 지난주 부위별 세트 */
  var cmp = el('pfWeekCmp');
  if (cmp) {
    var monday = weekStart(new Date()).getTime();
    function setsIn(from, to) {
      var per = {};
      logs.forEach(function (l) {
        if (l.ts < from || l.ts >= to) return;
        (l.ex || []).forEach(function (en) {
          if (JWStats.MUSCLE_LIST.indexOf(en.muscle) < 0) return;
          per[en.muscle] = (per[en.muscle] || 0) + (en.sets || []).length;
        });
      });
      return per;
    }
    var cur = setsIn(monday, monday + 7 * 86400000);
    var prev = setsIn(monday - 7 * 86400000, monday);
    var anyCmp = JWStats.MUSCLE_LIST.some(function (m) { return cur[m] || prev[m]; });
    if (!anyCmp) cmp.innerHTML = '<p class="empty">이번 주와 지난주 기록이 없어요.</p>';
    else {
      var cmax = 1;
      JWStats.MUSCLE_LIST.forEach(function (m) { cmax = Math.max(cmax, cur[m] || 0, prev[m] || 0); });
      var ch = '<div class="pf-cmpchart" role="img" aria-label="이번 주와 지난주 부위별 세트 비교">';
      JWStats.MUSCLE_LIST.forEach(function (m) {
        ch += '<div class="pf-cmpcol"><span class="pf-cmpbars">'
          + '<i class="prev" style="height:' + Math.max(2, Math.round((prev[m] || 0) / cmax * 100)) + '%" title="지난주 ' + (prev[m] || 0) + '세트"></i>'
          + '<i class="cur" style="height:' + Math.max(2, Math.round((cur[m] || 0) / cmax * 100)) + '%" title="이번 주 ' + (cur[m] || 0) + '세트"></i></span>'
          + '<span class="barlabel">' + esc(m) + '</span>'
          + '<span class="pf-cmpval">' + (prev[m] || 0) + '→' + (cur[m] || 0) + '</span></div>';
      });
      cmp.innerHTML = ch + '</div><p class="hint"><span class="pf-legend prev"></span>지난주 <span class="pf-legend cur"></span>이번 주 · 숫자는 부위별 세트 수예요.</p>';
    }
  }
}

/* ============================================================ AI 코치 (BYOK)
 * 키·모델·대화는 jw_coach_* 키로 이 브라우저에만 저장한다.
 * 동기화(jwSnapshot/JWSync.collectData)와 백업(JWBackup.build)은 명시된 필드만 담으므로
 * 코치 키·대화는 절대 포함되지 않는다. hf_ 접두사가 아니라 동기화 업로드도 일으키지 않는다. */
var COACH_PROVIDERS = {
  openrouter: { label: 'OpenRouter', defModel: 'openai/gpt-4o-mini' },
  gemini: { label: 'Gemini (Google)', defModel: 'gemini-2.5-flash' },
  openai: { label: 'OpenAI', defModel: 'gpt-4o-mini' }
};
function coachProvider() {
  var p = state.coach.provider;
  return COACH_PROVIDERS[p] ? p : 'openrouter';
}
function coachKeyOf(p) { return rawGet('jw_coach_key_' + p) || ''; }
function coachModelOf(p) {
  var m = rawGet('jw_coach_model_' + p);
  return (m && String(m).trim()) ? String(m).trim() : COACH_PROVIDERS[p].defModel;
}
function loadCoachState() {
  var p = rawGet('jw_coach_provider');
  state.coach.provider = COACH_PROVIDERS[p] ? p : 'openrouter';
  state.coach.modelDraft = coachModelOf(state.coach.provider);
  state.coach.keyDraft = '';
  state.coach.inputDraft = '';
  state.coach.busy = false;
  state.coach.error = '';
  state.coach.streamText = '';
  state.coach.canRetry = false;
  state.coach.msgs = [];
  try {
    var arr = JSON.parse(rawGet('jw_coach_msgs') || '[]');
    if (Array.isArray(arr)) {
      state.coach.msgs = arr.filter(function (m) {
        return m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text;
      }).slice(-40);
    }
  } catch (e) {}
}
function saveCoachMsgs() {
  rawSet('jw_coach_msgs', JSON.stringify(state.coach.msgs.slice(-40)));
}
function renderCoach() {
  var p = coachProvider();
  var sel = el('coachProvider');
  if (sel && sel.value !== p) sel.value = p;
  var modelEl = el('coachModel');
  if (modelEl && document.activeElement !== modelEl) modelEl.value = state.coach.modelDraft || coachModelOf(p);
  var keyState = el('coachKeyState');
  if (keyState) {
    keyState.textContent = coachKeyOf(p)
      ? (COACH_PROVIDERS[p].label + ' 키가 이 브라우저에 저장돼 있어요. 바꾸려면 새 키를 붙여넣고 키 저장을 누르세요.')
      : (COACH_PROVIDERS[p].label + ' 키가 아직 없어요. 키를 붙여넣고 키 저장을 눌러 주세요.');
  }
  var box = el('coachMsgs');
  if (box) {
    if (!state.coach.msgs.length && !state.coach.busy) {
      box.innerHTML = '<p class="empty">아직 대화가 없어요. 아래 입력창에 직접 물어보세요.<br>예: “오늘 뭐 할까?”, “기록 분석해줘”</p>';
    } else {
      var h = '';
      state.coach.msgs.forEach(function (m) {
        h += '<div class="coach-msg ' + m.role + '"><span class="coach-who">' + (m.role === 'user' ? '나' : '🤖 코치') + '</span><div class="coach-text">' + esc(m.text) + '</div></div>';
      });
      if (state.coach.busy) {
        h += '<div class="coach-msg assistant"><span class="coach-who">🤖 코치</span><div class="coach-text' + (state.coach.streamText ? '' : ' quiet') + '">'
          + (state.coach.streamText ? esc(state.coach.streamText) : '기록을 보고 생각 중…') + '</div></div>';
      }
      box.innerHTML = h;
      box.scrollTop = box.scrollHeight;
    }
  }
  var err = el('coachError');
  if (err) {
    err.hidden = !state.coach.error;
    err.innerHTML = state.coach.error
      ? esc(state.coach.error) + (state.coach.canRetry && !state.coach.busy
          ? ' <button class="btn small ghost coach-retry" type="button" data-act="coach-retry">다시 시도</button>' : '')
      : '';
  }
  var send = el('coachSendBtn');
  if (send) send.disabled = !!state.coach.busy;
  var input = el('coachInput');
  if (input && document.activeElement !== input && input.value !== state.coach.inputDraft) input.value = state.coach.inputDraft || '';
}
function coachSaveKey() {
  var p = coachProvider();
  var v = String(state.coach.keyDraft || '').trim();
  if (!v) { state.coach.error = '저장할 API 키를 먼저 붙여넣어 주세요.'; renderCoach(); return; }
  rawSet('jw_coach_key_' + p, v);
  state.coach.keyDraft = '';
  var keyEl = el('coachKey');
  if (keyEl) keyEl.value = '';
  state.coach.error = '';
  renderCoach();
  toast(COACH_PROVIDERS[p].label + ' 키를 이 브라우저에 저장했어요');
}
function coachDeleteKey() {
  var p = coachProvider();
  rawDel('jw_coach_key_' + p);
  state.coach.keyDraft = '';
  var keyEl = el('coachKey');
  if (keyEl) keyEl.value = '';
  state.coach.error = '';
  renderCoach();
  toast(COACH_PROVIDERS[p].label + ' 키를 삭제했어요');
}
function coachClearMsgs() {
  state.coach.msgs = [];
  state.coach.error = '';
  saveCoachMsgs();
  renderCoach();
  toast('코치 대화를 지웠어요');
}
function coachContextText() {
  var logs = getLogs();
  var lines = [];
  lines.push('[사용자 환경] 보유 기구: ' + equipmentSummaryText(state.equipment) + '. 홈트 위주. 보유하지 않은 기구 운동은 추천하지 마세요.');
  lines.push('[스트레칭] ' + (state.stretchEnabled === false ? '사용자가 스트레칭을 꺼 뒀어요. 워밍업·마무리 스트레칭을 권하지 마세요.' : '워밍업·마무리 스트레칭을 해요.'));
  var excl = state.excluded.map(function (id) { var ex = exById(id); return ex ? ex.name : id; });
  lines.push('[제외 운동] ' + (excl.length ? excl.join(', ') : '없음') + ' (이 운동들은 추천하지 마세요)');
  if (state.goal) {
    lines.push('[맞춤 설계] 주 ' + state.goal.days + '일 · 1회 ' + state.goal.mins + '분 · 강도 ' + state.goal.level);
  }
  var routineNames = state.routines.map(function (r) { return r.name; });
  if (routineNames.length) lines.push('[보유 루틴] ' + routineNames.join(', '));
  var rec = JWStats.recovery(logs, Date.now());
  lines.push('[부위별 회복 상태] ' + rec.map(function (r) {
    return r.muscle + ' ' + (r.status === 'none' ? '기록 없음' : r.pct + '%(' + (r.status === 'ready' ? '회복 완료' : '약 ' + r.remainHours + '시간 남음') + ')');
  }).join(' · '));
  var weeks = JWStats.weeklyVolume(logs, Date.now(), 4);
  lines.push('[최근 4주 볼륨] ' + weeks.map(function (w) { return w.label + '주 ' + comma(w.vol) + 'kg/' + w.count + '회'; }).join(' · '));
  var streak = JWStats.streakDays(logs, Date.now());
  lines.push('[연속 운동일] ' + streak + '일');
  if (logs.length) {
    lines.push('[최근 운동 기록]');
    logs.slice(0, 5).forEach(function (l) {
      var exText = (l.ex || []).map(function (en) { return en.name + ' ' + summarizeSets(en); }).join(', ');
      var extra = '';
      var rpes = (l.ex || []).filter(function (en) { return en.rpe != null; }).map(function (en) { return en.name + ' RPE' + en.rpe + (en.fail ? '(실패)' : ''); });
      if (rpes.length) extra += ' · ' + rpes.join(', ');
      if (l.pain && l.pain.length) extra += ' · 통증: ' + l.pain.join('·');
      if (l.memo) extra += ' · 메모: ' + l.memo;
      lines.push('- ' + fmtDate(l.ts) + ' ' + (l.routine || '운동') + ' · ' + (l.sets || 0) + '세트 · ' + comma(l.vol || 0) + 'kg · ' + exText + extra);
    });
  } else {
    lines.push('[최근 운동 기록] 아직 기록 없음');
  }
  var bodyList = state.body || [];
  if (bodyList.length) {
    var bl = bodyList[bodyList.length - 1];
    lines.push('[체중] 최근 ' + bl.kg + 'kg (' + bl.date + ')' + (bl.fat != null ? ' · 체지방 ' + bl.fat + '%' : ''));
  }
  var warn = fatigueWarnings();
  if (warn.length) lines.push('[피로 경고] ' + warn.join(' / '));
  var prs = getPRs().slice(0, 5);
  if (prs.length) {
    lines.push('[최고 기록] ' + prs.map(function (p) {
      var ex = exById(p.exId);
      return (ex ? ex.name : (p.name || p.exId)) + ' ' + prRecordText(p);
    }).join(' · '));
  }
  return lines.join('\n');
}
function coachSystemPrompt() {
  return '당신은 홈트레이닝 코치입니다. 한국어로 짧고 구체적으로 답하세요. '
    + '사용자의 보유 기구(' + equipmentSummaryText(state.equipment) + ') 안에서만 운동을 추천하고, 제외 운동은 추천하지 마세요. '
    + '부위별 회복 상태를 고려해 오늘 할 부위를 제안하고, 세트·횟수·휴식 시간을 구체적으로 제시하세요. '
    + '통증이 있으면 운동을 중단하고 전문가 상담을 권하세요. 의학적 진단은 하지 마세요.\n\n'
    + coachContextText();
}
function coachErrText(status, providerLabel, serverMsg) {
  var base;
  if (status === 401 || status === 403) base = providerLabel + ' API 키가 올바르지 않거나 권한이 없어요. 키를 다시 확인해 주세요.';
  else if (status === 404) base = '모델을 찾을 수 없어요. 모델 이름을 확인해 주세요.';
  else if (status === 429) base = '요청 한도를 넘었어요. 잠시 후 다시 시도하거나 제공사 요금제·잔액을 확인해 주세요.';
  else if (status >= 500) base = providerLabel + ' 서버 오류예요. 잠시 후 다시 시도해 주세요.';
  else base = providerLabel + ' 요청이 실패했어요 (HTTP ' + status + ').';
  return serverMsg ? base + ' (' + String(serverMsg).slice(0, 200) + ')' : base;
}
function coachDeltaText(provider, data) {
  if (!data) return '';
  if (provider === 'gemini') {
    var cand = data.candidates && data.candidates[0];
    var parts = cand && cand.content && cand.content.parts;
    if (Array.isArray(parts)) return parts.map(function (pt) { return pt.text || ''; }).join('');
    return '';
  }
  var ch = data.choices && data.choices[0];
  var d = ch && (ch.delta || ch.message);
  if (!d) return '';
  if (typeof d.content === 'string') return d.content;
  if (Array.isArray(d.content)) return d.content.map(function (pt) { return (pt && pt.text) || ''; }).join('');
  return '';
}
function coachFetch(provider, key, model, system, msgs, onDelta) {
  var label = COACH_PROVIDERS[provider].label;
  var url, opts;
  if (provider === 'gemini') {
    url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse';
    opts = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: msgs.map(function (m) {
          return { role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] };
        })
      })
    };
  } else {
    url = provider === 'openai'
      ? 'https://api.openai.com/v1/chat/completions'
      : 'https://openrouter.ai/api/v1/chat/completions';
    var headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key };
    if (provider === 'openrouter') {
      try { headers['HTTP-Referer'] = location.href; } catch (e) {}
      headers['X-Title'] = 'JaeyunWorkout';
    }
    opts = {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({
        model: model,
        stream: true,
        messages: [{ role: 'system', content: system }].concat(msgs.map(function (m) {
          return { role: m.role, content: m.text };
        }))
      })
    };
  }
  /* 고정 60초가 아니라 "아무 조각도 안 오는 시간" 기준 120초.
   * 스트리밍으로 조각이 계속 오면 긴 답도 끊기지 않는다. */
  var ctrl = null, timer = null;
  function armTimer() {
    if (!ctrl) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 120000);
  }
  try {
    if (typeof AbortController !== 'undefined') {
      ctrl = new AbortController();
      opts.signal = ctrl.signal;
      armTimer();
    }
  } catch (e) {}
  var out = '';
  function handleLine(line) {
    line = String(line || '').trim();
    if (line.indexOf('data:') !== 0) return;
    var payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    var data = null;
    try { data = JSON.parse(payload); } catch (e) { return; }
    if (data && data.error) {
      var em = data.error.message || data.error;
      var err = new Error(coachErrText(data.error.code || 500, label, typeof em === 'string' ? em : ''));
      err.coachKnown = true;
      throw err;
    }
    if (provider === 'gemini' && data && data.promptFeedback && data.promptFeedback.blockReason && !out) {
      var berr = new Error('안전 필터에 걸려 답을 받지 못했어요. 질문을 바꿔 보세요.');
      berr.coachKnown = true;
      throw berr;
    }
    var piece = coachDeltaText(provider, data);
    if (piece) {
      out += piece;
      if (onDelta) onDelta(out);
    }
  }
  return fetch(url, opts).then(function (res) {
    if (!res.ok) {
      return res.text().then(function (text) {
        var data = null;
        try { data = JSON.parse(text); } catch (e) {}
        var serverMsg = data && data.error && (data.error.message || data.error);
        var err = new Error(coachErrText(res.status, label, typeof serverMsg === 'string' ? serverMsg : ''));
        err.coachKnown = true;
        throw err;
      });
    }
    if (!res.body || typeof res.body.getReader !== 'function') {
      /* 스트리밍을 못 읽는 환경: 전체를 받아 SSE/JSON 어느 쪽이든 파싱 */
      return res.text().then(function (text) {
        armTimer();
        if (/^\s*data:/m.test(text)) {
          text.split(/\r?\n/).forEach(handleLine);
        } else {
          var data = null;
          try { data = JSON.parse(text); } catch (e) {}
          out = coachDeltaText(provider, data) || out;
          if (out && onDelta) onDelta(out);
        }
      });
    }
    var reader = res.body.getReader();
    var decoder = new TextDecoder();
    var buf = '';
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) {
          buf += decoder.decode();
          if (buf) buf.split(/\r?\n/).forEach(handleLine);
          return;
        }
        armTimer();
        buf += decoder.decode(r.value, { stream: true });
        var lines = buf.split(/\r?\n/);
        buf = lines.pop();
        lines.forEach(handleLine);
        return pump();
      });
    }
    return pump();
  }).then(function () {
    if (timer) clearTimeout(timer);
    var trimmed = String(out || '').trim();
    if (!trimmed) {
      var err = new Error(label + '에서 빈 답이 왔어요. 모델 이름을 확인하거나 다시 시도해 주세요.');
      err.coachKnown = true;
      throw err;
    }
    return trimmed;
  }, function (err) {
    if (timer) clearTimeout(timer);
    if (err && err.name === 'AbortError') {
      var aerr = new Error('응답이 너무 오래 걸려 중단했어요.');
      aerr.coachKnown = true;
      throw aerr;
    }
    if (err && err.coachKnown) throw err;
    throw new Error('네트워크 오류로 ' + label + '에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
  });
}
function coachSend(textOverride, isRetry) {
  if (state.coach.busy) return;
  var text = String(textOverride != null ? textOverride : (state.coach.inputDraft || '')).trim();
  if (!text) { state.coach.error = '질문을 입력해 주세요.'; renderCoach(); return; }
  var p = coachProvider();
  var key = coachKeyOf(p);
  if (!key) {
    state.coach.inputDraft = text;
    state.coach.error = COACH_PROVIDERS[p].label + ' API 키가 없어요. 설정 → AI 코치에서 키를 붙여넣고 키 저장을 먼저 눌러 주세요. 질문은 입력칸에 남겨 뒀어요.';
    renderCoach();
    return;
  }
  var model = String(state.coach.modelDraft || '').trim() || coachModelOf(p);
  rawSet('jw_coach_model_' + p, model);
  state.coach.error = '';
  state.coach.canRetry = false;
  state.coach.streamText = '';
  if (isRetry) {
    /* 중단된 부분 응답은 지우고 같은 질문으로 다시 받는다 */
    var last = state.coach.msgs[state.coach.msgs.length - 1];
    if (last && last.role === 'assistant' && last.partial) state.coach.msgs.pop();
  } else {
    state.coach.inputDraft = '';
    var input = el('coachInput');
    if (input) input.value = '';
    state.coach.msgs.push({ role: 'user', text: text });
    state.coach.msgs = state.coach.msgs.slice(-40);
  }
  saveCoachMsgs();
  state.coach.busy = true;
  renderCoach();
  var history = state.coach.msgs.slice(-12);
  var lastRender = 0;
  coachFetch(p, key, model, coachSystemPrompt(), history, function (partial) {
    state.coach.streamText = partial;
    var now = Date.now();
    if (now - lastRender > 80) { lastRender = now; renderCoach(); }
  }).then(function (out) {
    state.coach.busy = false;
    state.coach.streamText = '';
    state.coach.msgs.push({ role: 'assistant', text: out });
    state.coach.msgs = state.coach.msgs.slice(-40);
    saveCoachMsgs();
    renderCoach();
  }, function (err) {
    state.coach.busy = false;
    var partial = String(state.coach.streamText || '').trim();
    state.coach.streamText = '';
    if (partial) {
      state.coach.msgs.push({ role: 'assistant', text: partial, partial: true });
      state.coach.msgs = state.coach.msgs.slice(-40);
      saveCoachMsgs();
    }
    state.coach.canRetry = true;
    state.coach.error = String((err && err.message) || '코치 응답을 받지 못했어요.')
      + (partial ? ' 받은 부분은 위에 남겨 뒀어요.' : '');
    renderCoach();
  });
}
function coachRetry() {
  if (state.coach.busy) return;
  for (var i = state.coach.msgs.length - 1; i >= 0; i--) {
    if (state.coach.msgs[i].role === 'user') { coachSend(state.coach.msgs[i].text, true); return; }
  }
}

/* ---------- 이벤트 ---------- */
function onDocClick(e) {
  var node = e.target;
  if (node && node.closest && node.closest('a.ytbtn')) return;
  var actEl = null;
  while (node) {
    if (node.getAttribute && node.getAttribute('data-act')) { actEl = node; break; }
    node = node.parentNode;
  }
  if (!actEl) return;
  var act = actEl.getAttribute('data-act');
  var exId = actEl.getAttribute('data-ex');
  var i = parseInt(actEl.getAttribute('data-i'), 10);
  switch (act) {
    case 'tab': setTab(actEl.getAttribute('data-tab')); break;
    case 'pfMetric': state.pfMetric = actEl.getAttribute('data-v') || 'sets'; renderAnalysisView(); break;
    case 'pfGotoBody':
      try { el('bodyPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
      setTimeout(function () { var bi = el('bodyKg'); if (bi) bi.focus(); }, 350);
      break;
    case 'pickRoutine': pickRoutine(actEl.getAttribute('data-id')); break;
    case 'toggleSet': toggleSet(exId, i); break;
    case 'tip': toggleTip(exId); break;
    case 'addSet': addSet(exId); break;
    case 'removeEx': removeExFromSession(exId); break;
    case 'togglePicker': state.addPicker = !state.addPicker; renderToday(); break;
    case 'addEx': addExerciseToSession(exId); break;
    case 'finish': finishWorkout(); break;
    case 'restPlus': restPlus(); break;
    case 'restSkip': restSkip(); break;
    case 'restSec': setRestSec(parseInt(actEl.getAttribute('data-sec'), 10)); break;
    case 'startRoutine': startRoutine(actEl.getAttribute('data-id')); break;
    case 'editRoutine': openBuilder(actEl.getAttribute('data-id')); break;
    case 'askDeleteRoutine': askDeleteRoutine(actEl.getAttribute('data-id')); break;
    case 'newRoutine': openBuilder(null); break;
    case 'cancelRoutine': closeBuilder(); break;
    case 'saveRoutine': saveBuilder(); break;
    case 'pickEx': toggleBuilderEx(exId); break;
    case 'bRemove': toggleBuilderEx(exId); break;
    case 'toggleCustForm': openCustForm(); break;
    case 'saveCustomEx': saveCustomExercise(); break;
    case 'expandEx': toggleLibOpen(exId); break;
    case 'addToToday': addExerciseToSession(exId); break;
    case 'askDeleteCustomEx': askDeleteCustomEx(exId); break;
    case 'toggleLog': toggleLog(actEl.getAttribute('data-id')); break;
    case 'askDeleteLog': askDeleteLog(actEl.getAttribute('data-id')); break;
    case 'libMuscle': state.libMuscle = actEl.getAttribute('data-v'); state.libOpen = null; renderLibrary(); break;
    case 'libEquip': state.libEquip = actEl.getAttribute('data-v'); state.libOpen = null; renderLibrary(); break;
    case 'libExclOnly': state.libExclOnly = !state.libExclOnly; state.libOpen = null; renderLibrary(); break;
    case 'gotoLibraryExcl': gotoLibraryExcl(); break;
    case 'startSession': startSession(); break;
    case 'togglePause': togglePause(); break;
    case 'askCancelSession': askCancelSession(); break;
    case 'toggleGoal': state.goalOpen = !state.goalOpen; renderGoal(); break;
    case 'openDesigner':
      state.goalOpen = true;
      setTab('routines');
      try { el('goalPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
      break;
    case 'goalBuild': goalToggleArr(state.goal.build, actEl.getAttribute('data-v')); goalChanged(); break;
    case 'goalCut': goalToggleArr(state.goal.cut, actEl.getAttribute('data-v')); goalChanged(); break;
    case 'goalDays': state.goal.days = parseInt(actEl.getAttribute('data-v'), 10) || 3; goalChanged(); break;
    case 'goalMins': state.goal.mins = parseInt(actEl.getAttribute('data-v'), 10) || 40; goalChanged(); break;
    case 'goalLevel': state.goal.level = actEl.getAttribute('data-v'); goalChanged(); break;
    case 'goalGenerate': runGoalGenerate(); break;
    case 'selectPlan': selectPlanDay(parseInt(actEl.getAttribute('data-day'), 10)); break;
    case 'exclToggle': toggleExcluded(exId); break;
    case 'exclClear': clearExcluded(); break;
    case 'exclPickerToggle': exclPickerToggle(); break;
    case 'exclMuscle': exclSetMuscle(actEl.getAttribute('data-v')); break;
    case 'sidebar-toggle': toggleSidebar(); break;
    case 'drawer-open': openDrawer(); break;
    case 'drawer-close': closeDrawer(); break;
    case 'sidebar-collapse-toggle': setSidebarCollapseEnabled(!isSidebarCollapseEnabled()); break;
    case 'sync-sign-in': fbSyncSignIn(); break;
    case 'sync-sign-out': fbSyncSignOut(); break;
    case 'sync-now': fbSyncManualSync(); break;
    case 'sync-conflict-pull': fbSyncConflictChoose('pull'); break;
    case 'sync-conflict-push': fbSyncConflictChoose('push'); break;
    case 'sync-conflict-merge': fbSyncConflictChoose('merge'); break;
    case 'sync-config-save': fbSyncSaveConfig(); break;
    case 'sync-config-reset': fbSyncResetConfig(); break;
    case 'sync-rules-copy': fbSyncCopyRules(); break;
    case 'backup-export': exportBackup(); break;
    case 'coach-save-key': coachSaveKey(); break;
    case 'coach-delete-key': coachDeleteKey(); break;
    case 'coach-clear': coachClearMsgs(); break;
    case 'coach-send': coachSend(); break;
    case 'coach-retry': coachRetry(); break;
    case 'rpeSet': rpeSet(exId, parseInt(actEl.getAttribute('data-v'), 10)); break;
    case 'failToggle': failToggle(exId); break;
    case 'moveUp': moveEx(exId, -1); break;
    case 'moveDown': moveEx(exId, 1); break;
    case 'superToggle': superToggle(exId); break;
    case 'chkToggle': chkToggle(actEl.getAttribute('data-kind'), i); break;
    case 'painToggle': painToggle(actEl.getAttribute('data-v')); break;
    case 'exHist': state.histEx = state.histEx === exId ? null : exId; renderLibList(); break;
    case 'exHistGoto': if (!exerciseAvailable(exById(exId))) { toast('기구 없음 상태라 도감에서 숨겨져 있어요. 설정에서 보유로 켜 주세요'); break; } state.histEx = exId; state.libOpen = exId; state.libMuscle = '전체'; state.libEquip = '전체'; state.libQ = ''; setTab('library'); break;
    case 'bodyAdd': bodyAdd(); break;
    case 'bodyDelete': bodyDelete(actEl.getAttribute('data-v')); break;
    case 'calPrev': state.calOffset = (state.calOffset || 0) - 1; renderHistory(); break;
    case 'calNext': state.calOffset = Math.min(0, (state.calOffset || 0) + 1); renderHistory(); break;
    case 'calToday': state.calOffset = 0; renderHistory(); break;
    case 'calDay': state.calDay = actEl.getAttribute('data-v'); renderHistory(); break;
    case 'undoDelete': undoDeleteLog(); break;
    case 'logEdit': logEditToggle(actEl.getAttribute('data-id')); break;
    case 'logEditSave': logEditSave(parseInt(actEl.getAttribute('data-id'), 10)); break;
    case 'notify-toggle': notifyToggle(); break;
    case 'stretch-toggle': setStretchEnabled(state.stretchEnabled === false); break;
    case 'equip-toggle': toggleEquipmentOwned(actEl.getAttribute('data-equip')); break;
    case 'wakelock-toggle': wakeToggle(); break;
  }
}
function onDocInput(e) {
  var t = e.target;
  if (!t || !t.getAttribute) return;
  var f = t.getAttribute('data-field');
  if (!f) return;
  var exId = t.getAttribute('data-ex');
  var v = t.value;
  if (f === 'w') setWeight(exId, parseInt(t.getAttribute('data-i'), 10), v);
  else if (f === 'r') setReps(exId, parseInt(t.getAttribute('data-i'), 10), v);
  else if (f === 'libQ') { state.libQ = String(v || ''); renderLibList(); }
  else if (f === 'exclQ') { state.exclQ = String(v || ''); renderExcluded(); }
  else if (f === 'rName') { if (state.builder) state.builder.name = String(v || ''); }
  else if (f === 'bSets') { var it = builderItem(exId); if (it) it.sets = clampInt(v, 1, 10, 3); }
  else if (f === 'bReps') { var it2 = builderItem(exId); if (it2) it2.reps = clampInt(v, 1, 999, 10); }
  else if (f === 'coachProvider') {
    if (COACH_PROVIDERS[v]) {
      state.coach.provider = v;
      rawSet('jw_coach_provider', v);
      state.coach.modelDraft = coachModelOf(v);
      state.coach.keyDraft = '';
      var ck = el('coachKey'); if (ck) ck.value = '';
      state.coach.error = '';
      renderCoach();
    }
  }
  else if (f === 'coachModel') state.coach.modelDraft = String(v || '');
  else if (f === 'coachKey') state.coach.keyDraft = String(v || '');
  else if (f === 'coachInput') state.coach.inputDraft = String(v || '');
  else if (f === 'sessionMemo') { if (state.session) { state.session.memo = String(v || '').slice(0, 500); saveActive(); } }
  else if (f === 'schedDay') schedSet(parseInt(t.getAttribute('data-day'), 10), String(v || ''));
  else if (f === 'equipKg') setEquipmentField(t.getAttribute('data-equip'), 'kg', v);
  else if (f === 'equipCount') setEquipmentField(t.getAttribute('data-equip'), 'count', v);
}
function bindEvents() {
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });
  window.addEventListener('resize', function () { if (window.innerWidth >= 900) closeDrawer(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) acquireWakeLock(); });
  document.addEventListener('input', onDocInput);
  document.addEventListener('change', onDocInput);
  el('modalCancel').addEventListener('click', function () { closeModal(); });
  el('modalOk').addEventListener('click', function () { modalOk(); });
  el('modalBack').addEventListener('click', function (e) { if (e.target === el('modalBack')) closeModal(); });
  if (el('syncConfigInput')) el('syncConfigInput').addEventListener('input', function () { state.fbSync.configDraft = String(el('syncConfigInput').value || ''); });
  if (el('backupImportInput')) el('backupImportInput').addEventListener('change', onBackupFileChosen);
  if (el('coachInput')) el('coachInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); coachSend(); }
  });
}
function onTick() {
  var s = state.session;
  if (s && !s.paused) updateTodayStatus();
  if (state.rest.running && !(s && s.paused)) {
    state.rest.remain -= 1;
    if (state.rest.remain <= 0) endRest(true);
    else updateRestUI();
  }
}
function startClock() {
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = setInterval(onTick, 1000);
}

/* ---------- 시작 ---------- */
function loadSaved() {
  /* 휴식 시간: 저장값 → 없으면 미니앱에서 쓰던 값(DEFAULT_SEED.restSec = 45초)로 시작 */
  var rsRaw = localStorage.getItem('hf_rest_sec');
  var rs = rsRaw === null ? NaN : parseInt(rsRaw, 10);
  if (REST_OPTS.indexOf(rs) < 0) rs = (rsRaw === null && REST_OPTS.indexOf(DEFAULT_SEED.restSec) >= 0) ? DEFAULT_SEED.restSec : 60;
  state.rest.sec = rs;
  state.rest.remain = state.rest.sec;

  try {
    var ce = JSON.parse(localStorage.getItem('hf_custom_ex') || 'null');
    if (Array.isArray(ce)) state.customEx = ce;
  } catch (e) {}

  state.excluded = [];
  var xlRaw = localStorage.getItem('hf_excluded');
  try {
    var xl = JSON.parse(xlRaw === null ? JSON.stringify(DEFAULT_SEED.excluded) : xlRaw);
    if (Array.isArray(xl)) xl.forEach(function (id) {
      if (typeof id === 'string' && exById(id) && state.excluded.indexOf(id) < 0) state.excluded.push(id);
    });
  } catch (e) {}

  var rr = null;
  try { rr = JSON.parse(localStorage.getItem('hf_routines') || 'null'); } catch (e) {}
  if (Array.isArray(rr)) state.routines = rr;
  else state.routines = clone(DEFAULT_ROUTINES);

  var ac = null;
  try { ac = JSON.parse(localStorage.getItem('hf_active') || 'null'); } catch (e) {}
  if (ac && Array.isArray(ac.exercises) && ac.exercises.length) {
    state.session = ac;
    if (!state.session.startedAt) state.session.startedAt = Date.now();
    if (typeof state.session.elapsedMs !== 'number') state.session.elapsedMs = 0;
    if (typeof state.session.paused !== 'boolean') state.session.paused = false;
    if (state.session.paused) state.session.resumedAt = null;
    else if (state.session.resumedAt == null) state.session.resumedAt = state.session.startedAt;
  } else state.session = null;

  /* 맞춤 설계: 저장값 → 없으면 미니앱에 저장돼 있던 설계(4일 플랜)로 시작 */
  var goRaw = localStorage.getItem('hf_goal');
  state.goal = defaultGoalState();
  try {
    if (goRaw === null) state.goal = sanitizeGoal(clone(DEFAULT_SEED.goal));
    else { var go = JSON.parse(goRaw); if (go && typeof go === 'object') state.goal = sanitizeGoal(go); }
  } catch (e) {}

  state.body = [];
  try {
    var bd = JSON.parse(localStorage.getItem('hf_body') || 'null');
    if (Array.isArray(bd)) state.body = bd.filter(function (b) { return b && typeof b.date === 'string' && isFinite(Number(b.kg)); });
  } catch (e) {}
  state.schedule = {};
  try {
    var sc = JSON.parse(localStorage.getItem('hf_schedule') || 'null');
    if (sc && typeof sc === 'object') state.schedule = sc;
  } catch (e) {}

  state.stretchEnabled = localStorage.getItem('hf_stretch_enabled') !== '0';
  state.equipment = defaultEquipment();
  try {
    var eqRaw = JSON.parse(localStorage.getItem('hf_equipment') || 'null');
    if (eqRaw && typeof eqRaw === 'object') state.equipment = sanitizeEquipment(eqRaw);
  } catch (e) {}
  if (ownedEquips(state.equipment).indexOf(state.libEquip) < 0) state.libEquip = '전체';

  state.previewId = null;
  if (state.session) {
    var sr = routineByAnyId(state.session.routineId);
    if (sr) state.previewId = sr.id;
  }
  if (!state.previewId) {
    var schedToday = (state.schedule || {})[String(new Date().getDay())] || '';
    if (schedToday && routineByAnyId(schedToday)) state.previewId = schedToday;
  }
  if (!state.previewId) state.previewId = state.routines.length ? state.routines[0].id : null;
}
function init() {
  loadSaved();
  loadCoachState();
  bindEvents();
  applySidebar();
  renderAll();
  renderCoach();
  setTab('today');
  startClock();
  fbSyncInit();
  registerServiceWorker();
}

/* ============================================================ 저장 래퍼 · 동기화 알림
 * homefit의 localStorage 쓰기는 전부 lsSet/lsRemove를 거친다 → hf_* 키가 바뀌면 동기화가 1.2초 디바운스 업로드. */
function lsGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function lsSet(key, val) {
  try { localStorage.setItem(key, String(val)); } catch (e) {}
  notifyLocalWrite(key);
}
function lsRemove(key) {
  try { localStorage.removeItem(key); } catch (e) {}
  notifyLocalWrite(key);
}
function notifyLocalWrite(key) {
  if (state.fbSync && state.fbSync.applyingRemote) return;
  if (typeof key === 'string' && key.indexOf('hf_') === 0) fbSyncOnLocalWrite();
}

/* ============================================================ 사이드바 접기/펼치기 (PC ≥900px)
 * jaeyunstudy/jaeyunai와 같은 방식: body.sidebar-collapsed + localStorage.jw_sidebar_collapsed. 모바일(<900px)에서는 끄면 서랍 대신 상단 탭바(body.sidebar-collapse-off). */
function isSidebarCollapsed() { return lsGet('jw_sidebar_collapsed') === '1'; }
function isSidebarCollapseEnabled() { return lsGet('jw_sidebar_collapse_enabled') !== '0'; }
function applySidebar() {
  var enabled = isSidebarCollapseEnabled();
  var collapsed = enabled && isSidebarCollapsed();
  try {
    if (document.body && document.body.classList) {
      document.body.classList.toggle('sidebar-collapsed', collapsed);
      document.body.classList.toggle('sidebar-collapse-off', !enabled);
      if (!enabled) document.body.classList.remove('drawer-open');
    }
  } catch (e) {}
  var open = el('sidebarOpenBtn');
  if (open) open.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  var close = el('sidebarCloseBtn');
  if (close) close.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  state.sidebarCollapsed = collapsed;
}
function toggleSidebar() {
  if (!isSidebarCollapseEnabled()) return;
  var next = !isSidebarCollapsed();
  try { localStorage.setItem('jw_sidebar_collapsed', next ? '1' : '0'); } catch (e) {}
  applySidebar();
}
/* ---------- 모바일 메뉴 서랍 (JaeyunAI 방식: 왼쪽 오버레이 + 딤) ---------- */
function openDrawer() {
  if (!isSidebarCollapseEnabled()) return;
  document.body.classList.add('drawer-open');
  var b = el('drawerOpenBtn');
  if (b) b.setAttribute('aria-expanded', 'true');
}
function closeDrawer() {
  if (!document.body || !document.body.classList) return;
  document.body.classList.remove('drawer-open');
  var b = el('drawerOpenBtn');
  if (b) b.setAttribute('aria-expanded', 'false');
}
function setSidebarCollapseEnabled(enabled) {
  try { localStorage.setItem('jw_sidebar_collapse_enabled', enabled ? '1' : '0'); } catch (e) {}
  applySidebar();
  renderSettings();
  toast(enabled ? '사이드바 접기를 켰어요' : '사이드바 접기를 껐어요');
}

/* ============================================================ 스냅샷 · 로컬 반영
 * 스냅샷 = 동기화·백업이 주고받는 한 덩어리: routines, customEx, excluded, goal, restSec, active, logs[], prs[] */
function jwSnapshot() {
  return {
    routines: state.routines,
    customEx: state.customEx,
    excluded: state.excluded,
    goal: state.goal,
    restSec: state.rest.sec,
    active: state.session ? state.session : null,
    logs: getLogs(),
    prs: getPRs(),
    body: state.body || [],
    schedule: state.schedule || {},
    stretchEnabled: state.stretchEnabled !== false,
    equipment: sanitizeEquipment(state.equipment)
  };
}
function resetTransientUI() {
  state.tipOpen = {};
  state.addPicker = false;
  state.libOpen = null;
  state.builder = null;
  state.custForm = false;
  state.exclPicker = false;
  state.historyOpen = null;
  state.libExclOnly = false;
  var rf = el('routineForm'); if (rf) rf.hidden = true;
  var cf = el('custForm'); if (cf) cf.hidden = true;
}
function writeLocalSnapshot(snap) {
  lsKeys().forEach(function (k) {
    if (k.indexOf('hf_log_') === 0 || k.indexOf('hf_pr_') === 0) localStorage.removeItem(k);
  });
  localStorage.setItem('hf_routines', JSON.stringify(snap.routines || []));
  localStorage.setItem('hf_custom_ex', JSON.stringify(snap.customEx || []));
  localStorage.setItem('hf_excluded', JSON.stringify(snap.excluded || []));
  localStorage.setItem('hf_goal', JSON.stringify(snap.goal || defaultGoalState()));
  localStorage.setItem('hf_rest_sec', String(Number(snap.restSec) || 60));
  if (snap.active) localStorage.setItem('hf_active', JSON.stringify(snap.active));
  else localStorage.removeItem('hf_active');
  (snap.logs || []).forEach(function (l) { localStorage.setItem('hf_log_' + l.ts, JSON.stringify(l)); });
  (snap.prs || []).forEach(function (p) {
    var rec = clone(p); delete rec.exId;
    localStorage.setItem('hf_pr_' + p.exId, JSON.stringify(rec));
  });
  localStorage.setItem('hf_body', JSON.stringify(snap.body || []));
  localStorage.setItem('hf_schedule', JSON.stringify(snap.schedule || {}));
  localStorage.setItem('hf_stretch_enabled', snap.stretchEnabled === false ? '0' : '1');
  localStorage.setItem('hf_equipment', JSON.stringify(sanitizeEquipment(snap.equipment)));
}
function applyLocalSnapshot(snap) {
  writeLocalSnapshot(snap);
  resetTransientUI();
  loadSaved();
  resetRest();
  state.rest.running = false;
  renderAll();
  if (state.tab === 'settings') renderSettings();
}

/* ============================================================ JSON 백업 / 복원 UI */
function renderSettings() {
  fbSyncRender();
  var sw = el('sidebarCollapseToggle');
  if (sw) {
    var on = isSidebarCollapseEnabled();
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  var nt = el('notifyToggle');
  if (nt) { var non = notifyEnabled(); nt.classList.toggle('on', non); nt.setAttribute('aria-checked', non ? 'true' : 'false'); }
  var wt = el('wakeToggle');
  if (wt) { var won = wakeEnabled(); wt.classList.toggle('on', won); wt.setAttribute('aria-checked', won ? 'true' : 'false'); }
  var st = el('stretchToggle');
  if (st) { var son = state.stretchEnabled !== false; st.classList.toggle('on', son); st.setAttribute('aria-checked', son ? 'true' : 'false'); }
  renderEquipmentSettings();
  renderEquipNotes();
  var m = el('backupMsg');
  if (m) m.textContent = state.backupMsg || '';
}

/* ---------- 운동 설정: 스트레칭 토글 · 보유 기구 (hf_ 키 = 동기화·백업 포함) ---------- */
function setStretchEnabled(on) {
  state.stretchEnabled = !!on;
  lsSet('hf_stretch_enabled', state.stretchEnabled ? '1' : '0');
  renderWarmupBox();
  renderSettings();
  toast(state.stretchEnabled ? '스트레칭을 켰어요' : '스트레칭을 껐어요 · 오늘 운동에서 숨겨요');
}
function saveEquipment() { lsSet('hf_equipment', JSON.stringify(sanitizeEquipment(state.equipment))); }
function rebuildPlanForEquipment() {
  if (!state.goal || !state.goal.plan) return false;
  state.goal.plan = generatePlan(state.goal);
  saveGoal();
  return true;
}
function toggleEquipmentOwned(key) {
  var d = equipDefByKey(key);
  if (!d) return;
  state.equipment = sanitizeEquipment(state.equipment);
  state.equipment[key].owned = !state.equipment[key].owned;
  var on = state.equipment[key].owned;
  saveEquipment();
  if (ownedEquips(state.equipment).indexOf(state.libEquip) < 0) state.libEquip = '전체';
  var re = rebuildPlanForEquipment();
  renderAll();
  renderSettings();
  var n = EXERCISES.filter(function (ex) { return ex.equip === d.equip; }).length;
  toast(on
    ? d.equip + ' 보유로 켰어요 · 도감에 ' + d.equip + ' 운동 ' + n + '종이 보여요' + (re ? ' · 맞춤 루틴 다시 짰어요' : '')
    : d.equip + ' 보유를 껐어요 · 도감·자동 설계에서 빠져요' + (re ? ' · 맞춤 루틴 다시 짰어요' : ''));
  vibrate(10);
}
function setEquipmentField(key, field, value) {
  var d = equipDefByKey(key);
  if (!d) return;
  state.equipment = sanitizeEquipment(state.equipment);
  if (field === 'kg' && d.kg) {
    var kg = parseFloat(value);
    if (!isFinite(kg) || kg <= 0 || kg > 500) return;
    state.equipment[key].kg = Math.round(kg * 10) / 10;
  } else if (field === 'count' && d.count) {
    if (String(value).trim() === '') return;
    state.equipment[key].count = clampInt(value, 1, 20, d.defCount);
  } else return;
  saveEquipment();
  renderEquipNotes();
  renderToday();
  renderLibrary();
}
function renderEquipmentSettings() {
  var box = el('equipmentSettings');
  if (!box) return;
  state.equipment = sanitizeEquipment(state.equipment);
  var h = '';
  EQUIP_DEFS.forEach(function (d) {
    var item = state.equipment[d.key];
    var on = !!item.owned;
    var n = EXERCISES.filter(function (ex) { return ex.equip === d.equip; }).length;
    h += '<div class="equip-row">';
    h += '<div class="setting-head"><span class="setting-label">' + esc(d.equip) + '</span>'
      + '<button type="button" class="switch' + (on ? ' on' : '') + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" data-act="equip-toggle" data-equip="' + d.key + '" aria-label="' + esc(d.equip) + ' 보유"><span class="switch-knob" aria-hidden="true"></span></button></div>';
    h += '<div class="equip-fields">';
    if (d.kg) {
      h += '<label class="equip-field"><span>무게</span><input class="equip-num" type="number" inputmode="decimal" step="0.5" min="0.5" max="500" data-field="equipKg" data-equip="' + d.key + '" value="' + fmtNum(item.kg) + '" aria-label="' + esc(d.equip) + ' 무게 kg"><span class="unit">kg</span></label>';
    }
    if (d.count) {
      h += '<label class="equip-field"><span>개수</span><input class="equip-num" type="number" inputmode="numeric" step="1" min="1" max="20" data-field="equipCount" data-equip="' + d.key + '" value="' + item.count + '" aria-label="' + esc(d.equip) + ' 개수"><span class="unit">개</span></label>';
    }
    h += '<span class="hint equip-state">' + (on ? '보유 중 · 운동 ' + n + '종 표시' : '없음 · 운동 ' + n + '종 숨김') + '</span>';
    h += '</div></div>';
  });
  box.innerHTML = h;
}
function renderEquipNotes() {
  var summary = equipmentSummaryText(state.equipment);
  var note = el('equipNote');
  if (note) note.textContent = '보유 기구 · ' + summary + ' — 설정 탭에서 바꿀 수 있어요.';
  var brand = el('brandEquipSub');
  if (brand) {
    var eq = sanitizeEquipment(state.equipment);
    var parts = [];
    EQUIP_DEFS.forEach(function (d) { if (eq[d.key].owned) parts.push(equipmentItemText(d, eq[d.key])); });
    brand.textContent = parts.length ? parts.join(' · ') : '맨몸 홈트';
  }
  var pfEq = el('pfEquipVal');
  if (pfEq) pfEq.textContent = summary || '내 장비';
  var info = el('appInfoEquip');
  if (info) {
    var visible = allExercises().filter(function (ex) { return exerciseAvailable(ex); }).length;
    info.textContent = '· 보유 기구: ' + summary + ' — 도감에는 보유 기구 운동 ' + visible + '종이 보여요. 없는 기구 운동은 숨겨지고 자동 설계에서도 빠져요.';
  }
}
function exportBackup() {
  try {
    var text = JWBackup.backupText(jwSnapshot());
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var d = new Date();
    var name = 'jaeyunworkout-backup-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + '.json';
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1500);
    state.backupMsg = 'JSON 백업 파일을 내보냈어요 (' + name + ')';
    toast('백업 파일을 내보냈어요');
  } catch (e) {
    state.backupMsg = '백업을 내보내지 못했어요. 이 브라우저에서 다시 시도해 주세요.';
    toast('백업 내보내기 실패');
  }
  renderSettings();
  return true;
}
function onBackupFileChosen(e) {
  var input = e && e.target;
  var f = input && input.files && input.files[0];
  if (!f) return;
  try {
    var reader = new FileReader();
    reader.onload = function () { onBackupText(String(reader.result || '')); try { input.value = ''; } catch (e) {} };
    reader.onerror = function () { state.backupMsg = '파일을 읽지 못했어요.'; renderSettings(); };
    reader.readAsText(f);
  } catch (e) { state.backupMsg = '파일을 읽지 못했어요.'; renderSettings(); }
}
function onBackupText(text) {
  var res = JWBackup.parse(text);
  if (!res.ok) {
    state.backupMsg = res.error;
    toast('백업 파일을 읽지 못했어요');
    renderSettings();
    return false;
  }
  var s = res.snapshot;
  showModal({
    title: '백업을 가져올까요?',
    body: '<p>이 브라우저의 운동 데이터가 백업 내용으로 바뀌어요.</p><p class="quiet">운동 기록 ' + s.logs.length + '개 · 최고 기록 ' + s.prs.length + '개 · 루틴 ' + s.routines.length + '개 · 제외 운동 ' + s.excluded.length + '개</p>',
    okText: '가져오기', danger: true,
    onOk: function () { applyBackupSnapshot(s); }
  });
  return true;
}
function applyBackupSnapshot(snap) {
  state.fbSync.applyingRemote = true;
  try { applyLocalSnapshot(snap); } finally { state.fbSync.applyingRemote = false; }
  state.backupMsg = '백업에서 불러왔어요 · 운동 기록 ' + snap.logs.length + '개 · 최고 기록 ' + snap.prs.length + '개';
  notifyLocalWrite('hf_backup');
  renderSettings();
  toast('백업에서 불러왔어요');
}

/* ============================================================ ☁ Firebase 실시간 동기화 (브라우저)
 *  - 격리 경로: users/{uid}/jaeyunworkout/state + users/{uid}/jaeyunworkout_chunks/c_0..
 *  - Google 로그인(signInWithPopup + 리다이렉트 fallback) · onSnapshot 실시간 수신
 *  - 로컬 쓰기 1.2초 디바운스 업로드 · 자기 업로드 메아리(echo) 무시 · 첫 충돌 3지 선택(받기/올리기/병합) */
var SYNC = JWSync;

function rawGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function rawSet(key, val) { try { localStorage.setItem(key, String(val)); return true; } catch (e) { return false; } }
function rawDel(key) { try { localStorage.removeItem(key); } catch (e) {} }

function fbSyncReadMeta() {
  var raw = rawGet(SYNC.STORE.META);
  if (!raw) return null;
  try { var m = JSON.parse(raw); return (m && typeof m === 'object') ? m : null; } catch (e) { return null; }
}
function fbSyncSaveMeta(uid, updatedAt, sig) {
  rawSet(SYNC.STORE.META, JSON.stringify({ uid: String(uid || ''), updatedAt: Number(updatedAt) || 0, sig: String(sig || '') }));
}
function fbSyncGetStoredConfig() {
  var raw = rawGet(SYNC.STORE.CONFIG);
  if (!raw) return null;
  try {
    var obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return null;
    var req = ['apiKey', 'authDomain', 'projectId', 'appId'];
    for (var i = 0; i < req.length; i++) if (!obj[req[i]] || typeof obj[req[i]] !== 'string') return null;
    return obj;
  } catch (e) { return null; }
}
function fbSyncGetConfig() { return fbSyncGetStoredConfig() || SYNC.defaultConfig(); }
function fbSyncHhmm(ms) {
  var d = new Date(Number(ms) || Date.now());
  var h = d.getHours(), m = d.getMinutes();
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}
function fbSyncWhenText(ms) {
  var d = new Date(Number(ms) || 0);
  if (!ms || isNaN(d.getTime())) return '';
  return d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate() + ' ' + fbSyncHhmm(ms);
}
function fbSyncFmtBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + 'B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + 'KB';
  return (n / (1024 * 1024)).toFixed(1) + 'MB';
}
function fbSyncSetError(err) {
  var S = state.fbSync;
  S.lastError = SYNC.errText(err);
  S.permissionError = SYNC.isPermissionError(err);
  S.phase = 'error';
  fbSyncRender();
}
function fbSyncCollectData() { return SYNC.collectData(jwSnapshot()); }
function fbSyncLocalSig() { return SYNC.hash(JSON.stringify(fbSyncCollectData())); }
/* 이 기기에 실제로 남긴 흔적(hf_* 키)이 있는지 — 첫 방문 시드(메모리 기본값)만 있는 상태는 '데이터 없음'으로 본다 */
function fbSyncLocalHasData() {
  var keys = lsKeys();
  for (var i = 0; i < keys.length; i++) if (keys[i].indexOf('hf_') === 0) return true;
  var st = SYNC.snapshotStats(jwSnapshot());
  return st.logs > 0 || st.prs > 0 || st.customEx > 0 || st.active;
}

/* ----- Firebase SDK 지연 로드 (테스트에서는 window.__jwSyncSdkLoader로 대체 가능) ----- */
function fbSyncLoadSdk() {
  var S = state.fbSync;
  if (S.mods) return Promise.resolve(S.mods);
  if (S.modsPromise) return S.modsPromise;
  var custom = null;
  try { if (typeof window !== 'undefined' && window && typeof window.__jwSyncSdkLoader === 'function') custom = window.__jwSyncSdkLoader; } catch (e0) { /* noop */ }
  var p;
  if (custom) {
    try { p = Promise.resolve(custom()); } catch (e1) { p = Promise.reject(e1); }
  } else {
    var imp = null;
    try { imp = new Function('u', 'return import(u)'); } catch (e2) { imp = null; }
    if (!imp) return Promise.reject(new Error('이 브라우저는 동적 모듈 불러오기를 지원하지 않아요. 최신 Chrome·Edge·Safari·Firefox에서 열어 주세요.'));
    try {
      p = Promise.all([
        imp(SYNC.FB_SDK_BASE + 'firebase-app.js'),
        imp(SYNC.FB_SDK_BASE + 'firebase-auth.js'),
        imp(SYNC.FB_SDK_BASE + 'firebase-firestore.js')
      ]).then(function (arr) { return { app: arr[0], auth: arr[1], fs: arr[2] }; });
    } catch (e3) { p = Promise.reject(e3); }
  }
  S.modsPromise = p.then(function (mods) {
    if (!mods || !mods.app || !mods.auth || !mods.fs) throw new Error('Firebase SDK 모듈을 확인하지 못했어요.');
    S.mods = mods;
    return mods;
  }, function () {
    S.modsPromise = null;
    throw new Error('Firebase SDK를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
  });
  return S.modsPromise;
}
function fbSyncDocRef(fs, db, uid) { return fs.doc.apply(fs, [db].concat(SYNC.metaDocPath(uid))); }
function fbSyncChunkRef(fs, db, uid, i) { return fs.doc.apply(fs, [db].concat(SYNC.chunkDocPath(uid, i))); }

function fbSyncDetachSnapshot() {
  var S = state.fbSync;
  if (S.unsubDoc) { try { S.unsubDoc(); } catch (e) { /* noop */ } S.unsubDoc = null; }
  S.docRef = null;
}
function fbSyncTeardownFirebase(signOutOld) {
  var S = state.fbSync;
  fbSyncDetachSnapshot();
  if (S.unsubAuth) { try { S.unsubAuth(); } catch (e1) { /* noop */ } S.unsubAuth = null; }
  if (signOutOld && S.auth && S.mods && S.mods.auth && typeof S.mods.auth.signOut === 'function') {
    try { var p1 = S.mods.auth.signOut(S.auth); if (p1 && typeof p1.then === 'function') p1.then(function () {}, function () {}); } catch (e2) { /* noop */ }
  }
  if (S.app && S.mods && S.mods.app && typeof S.mods.app.deleteApp === 'function') {
    try { var p2 = S.mods.app.deleteApp(S.app); if (p2 && typeof p2.then === 'function') p2.then(function () {}, function () {}); } catch (e3) { /* noop */ }
  }
  if (S.uploadTimer !== null) { clearTimeout(S.uploadTimer); S.uploadTimer = null; }
  if (S.liveTimer !== null) { clearTimeout(S.liveTimer); S.liveTimer = null; }
  S.app = null; S.auth = null; S.db = null; S.docRef = null; S.configKey = '';
  S.user = null; S.uid = ''; S.email = ''; S.name = '';
  S.initialResolved = false; S.conflict = null; S.dirty = false; S.localDirty = false;
  S.hasMeta = false; S.localUpdatedAt = 0; S.localSigAtSync = '';
  S.pendingWriteAt = 0; S.lastWrittenAt = 0; S.pushing = false; S.pendingPush = false; S.busy = false;
  S.cloudChunks = 0; S.snapSeq = (S.snapSeq || 0) + 1;
}
function fbSyncEnsure() {
  var S = state.fbSync;
  var cfg = fbSyncGetConfig();
  if (!cfg) return Promise.reject(new Error('사용할 Firebase 설정이 없어요. 설정 코드를 붙여넣고 저장해 주세요.'));
  var cfgKey = JSON.stringify(cfg);
  if (S.app && S.auth && S.db && S.configKey === cfgKey) return Promise.resolve(S);
  return fbSyncLoadSdk().then(function (mods) {
    if (S.app && S.auth && S.db && S.configKey === cfgKey) return S;
    fbSyncTeardownFirebase(false);
    S.appSeq = (S.appSeq || 0) + 1;
    var app = mods.app.initializeApp(cfg, 'jaeyunworkout-sync-' + Date.now().toString(36) + '-' + S.appSeq);
    var auth = mods.auth.getAuth(app);
    var db = mods.fs.getFirestore(app);
    S.app = app; S.auth = auth; S.db = db; S.configKey = cfgKey;
    if (S.phase === 'error') { S.phase = 'login'; S.lastError = ''; S.permissionError = false; }
    if (typeof mods.auth.onAuthStateChanged === 'function') {
      S.unsubAuth = mods.auth.onAuthStateChanged(auth, function (user) { fbSyncOnAuthUser(user); });
    }
    if (typeof mods.auth.getRedirectResult === 'function') {
      try {
        mods.auth.getRedirectResult(auth).then(function () {}, function (err) {
          var code = String((err && err.code) || '');
          if (err && !/no-auth-event|argument-error/i.test(code)) fbSyncSetError(err);
        });
      } catch (e4) { /* noop */ }
    }
    return S;
  });
}
function fbSyncAutoConnect() {
  var S = state.fbSync;
  if (!fbSyncGetConfig()) return Promise.resolve(null);
  if (S.connecting) return S.connecting;
  S.connecting = fbSyncEnsure().then(function (s2) {
    S.connecting = null;
    return s2;
  }, function (err) {
    S.connecting = null;
    S.lastError = SYNC.errText(err);
    S.permissionError = SYNC.isPermissionError(err);
    S.phase = 'error';
    fbSyncRender();
    return null;
  });
  return S.connecting;
}

/* ----- Google 로그인 / 로그아웃 ----- */
function fbSyncSignIn() {
  var S = state.fbSync;
  if (!fbSyncGetConfig()) {
    S.configMsg = { text: '먼저 Firebase 설정 코드를 붙여넣고 설정 저장을 눌러 주세요.', kind: 'err' };
    fbSyncRender();
    return;
  }
  if (S.signingIn) return;
  S.signingIn = true;
  S.lastError = '';
  S.permissionError = false;
  fbSyncRender();
  fbSyncAutoConnect().then(function (s2) {
    if (!s2 || !S.mods || !S.auth) { S.signingIn = false; fbSyncRender(); return null; }
    var auth = S.mods.auth;
    var provider;
    try { provider = new auth.GoogleAuthProvider(); } catch (e) { provider = {}; }
    if (provider && typeof provider.setCustomParameters === 'function') {
      try { provider.setCustomParameters({ 'prompt': 'select_account' }); } catch (e2) { /* noop */ }
    }
    var p;
    try { p = auth.signInWithPopup(S.auth, provider); } catch (e3) { p = Promise.reject(e3); }
    return Promise.resolve(p).then(function () {
      return 'popup';
    }, function (err) {
      var code = String((err && (err.code || err.message)) || '');
      if (/popup-blocked|operation-not-supported/i.test(code)) {
        return Promise.resolve(auth.signInWithRedirect(S.auth, provider)).then(function () { return 'redirect'; });
      }
      if (/popup-closed-by-user|cancelled-popup-request/i.test(code)) {
        var cancelErr = new Error('로그인 팝업이 닫혔어요. 다시 Google 로그인을 눌러 주세요.');
        cancelErr.cancel = true;
        throw cancelErr;
      }
      throw new Error(SYNC.errText(err));
    });
  }).then(function (mode) {
    S.signingIn = false;
    if (mode === 'redirect') {
      S.configMsg = { text: '팝업이 차단되어 로그인 페이지로 이동해요… 로그인 후 이 화면으로 돌아오면 자동으로 이어져요.', kind: 'info' };
    } else if (mode === 'popup') {
      S.configMsg = { text: 'Google 로그인 창에서 계정을 고르면 실시간 동기화가 시작돼요.', kind: 'info' };
    }
    fbSyncRender();
  }, function (err) {
    S.signingIn = false;
    if (err && err.cancel) {
      S.phase = fbSyncGetConfig() ? 'login' : 'unlinked';
      S.configMsg = { text: String(err.message || '로그인을 취소했어요.'), kind: 'err' };
      fbSyncRender();
      return;
    }
    fbSyncSetError(err);
  });
}
function fbSyncSignOut() {
  var S = state.fbSync;
  if (!S.uid || !S.auth || !S.mods) return;
  S.busy = true;
  fbSyncRender();
  var p;
  try { p = S.mods.auth.signOut(S.auth); } catch (e) { p = Promise.reject(e); }
  Promise.resolve(p).then(function () {
    S.busy = false;
    fbSyncRender();
    toast('로그아웃했어요. 이 기기의 운동 데이터는 그대로 남아요');
  }, function (err) {
    S.busy = false;
    fbSyncSetError(err);
  });
}

/* ----- 인증 상태 / 실시간 스냅샷 ----- */
function fbSyncOnAuthUser(user) {
  var S = state.fbSync;
  if (!user || !user.uid) {
    fbSyncDetachSnapshot();
    S.user = null; S.uid = ''; S.email = ''; S.name = '';
    S.initialResolved = false; S.conflict = null; S.dirty = false; S.localDirty = false;
    S.snapSeq = (S.snapSeq || 0) + 1;
    if (S.uploadTimer !== null) { clearTimeout(S.uploadTimer); S.uploadTimer = null; }
    if (S.phase !== 'error') S.phase = fbSyncGetConfig() ? 'login' : 'unlinked';
    fbSyncRender();
    return;
  }
  var prevUid = S.uid;
  S.uid = String(user.uid);
  S.email = String(user.email || '');
  S.name = String(user.displayName || '');
  S.user = { uid: S.uid, email: S.email, name: S.name };
  if (prevUid !== S.uid || !S.unsubDoc) fbSyncAttachSnapshot();
  else fbSyncRender();
}
function fbSyncAttachSnapshot() {
  var S = state.fbSync;
  fbSyncDetachSnapshot();
  if (!S.mods || !S.db || !S.uid) return;
  var meta = fbSyncReadMeta();
  S.hasMeta = !!(meta && String(meta.uid || '') === String(S.uid) && typeof meta.updatedAt === 'number');
  S.localUpdatedAt = S.hasMeta ? (Number(meta.updatedAt) || 0) : 0;
  S.localSigAtSync = S.hasMeta ? String(meta.sig || '') : '';
  S.localDirty = S.hasMeta ? (fbSyncLocalSig() !== S.localSigAtSync) : fbSyncLocalHasData();
  S.dirty = S.localDirty;
  S.initialResolved = false;
  S.conflict = null;
  S.lastWrittenAt = 0;
  S.pendingWriteAt = 0;
  S.cloudChunks = 0;
  S.snapSeq = (S.snapSeq || 0) + 1;
  S.phase = 'live';
  fbSyncRender();
  var fs = S.mods.fs;
  try {
    S.docRef = fbSyncDocRef(fs, S.db, S.uid);
    S.unsubDoc = fs.onSnapshot(S.docRef, function (snap) { fbSyncHandleSnapshot(snap); }, function (err) { fbSyncSetError(err); });
  } catch (e) {
    fbSyncSetError(e);
    return;
  }
  if (S.signingIn) toast('Google 로그인 완료 · 실시간 동기화를 시작했어요');
}
function fbSyncSnapExists(snap) {
  if (!snap) return false;
  if (typeof snap.exists === 'function') { try { return !!snap.exists(); } catch (e) { return false; } }
  return !!snap.exists;
}
function fbSyncSnapData(snap) {
  if (!snap) return null;
  if (typeof snap.data === 'function') { try { return snap.data(); } catch (e) { return null; } }
  return snap.data || null;
}
function fbSyncCloudValid(cloud) {
  if (!cloud || typeof cloud !== 'object') return false;
  var t = Number(cloud.updatedAt);
  if (!isFinite(t) || t <= 0) return false;
  if (cloud.chunked === true || Number(cloud.schema) >= 3) {
    if (cloud.data) return false;
    var n = Number(cloud.chunkCount);
    return isFinite(n) && n === Math.floor(n) && n >= 1 && n <= SYNC.CHUNK_MAX;
  }
  if (!cloud.data || typeof cloud.data !== 'object' || Object.prototype.toString.call(cloud.data) === '[object Array]') return false;
  return true;
}
function fbSyncFetchCloudData(cloud) {
  if (!cloud || typeof cloud !== 'object') return Promise.resolve({ ok: false, error: 'bad-cloud' });
  if (!SYNC.isChunkManifest(cloud)) return Promise.resolve(SYNC.reassembleChunks(cloud, null));
  var S = state.fbSync;
  var fs = S.mods && S.mods.fs;
  if (!fs || typeof fs.getDoc !== 'function' || typeof fs.doc !== 'function') return Promise.resolve({ ok: false, error: 'no-getdoc' });
  var n = Number(cloud.chunkCount) || 0;
  if (!isFinite(n) || n < 1 || n > SYNC.CHUNK_MAX || n !== Math.floor(n)) return Promise.resolve({ ok: false, error: 'bad-chunk-count' });
  var ps = [];
  for (var i = 0; i < n; i++) {
    (function (idx) {
      try { ps.push(Promise.resolve(fs.getDoc(fbSyncChunkRef(fs, S.db, S.uid, idx)))); }
      catch (e) { ps.push(Promise.reject(e)); }
    })(i);
  }
  return Promise.all(ps).then(function (snaps) {
    var docs = [];
    for (var k = 0; k < n; k++) {
      var sn = snaps[k];
      if (!fbSyncSnapExists(sn)) { docs.push(null); continue; }
      var cd = fbSyncSnapData(sn);
      docs.push(cd && typeof cd === 'object' ? { exists: true, index: cd.index, count: cd.count, data: cd.data } : null);
    }
    return SYNC.reassembleChunks(cloud, docs);
  }).then(null, function (err) { return { ok: false, error: 'fetch-failed', err: err }; });
}
function fbSyncWriteChunks(fs, db, uid, chunks, updatedAt) {
  var chain = Promise.resolve();
  for (var i = 0; i < chunks.length; i++) {
    (function (idx, piece) {
      chain = chain.then(function () {
        return fs.setDoc(fbSyncChunkRef(fs, db, uid, idx), { index: idx, count: chunks.length, data: piece, bytes: SYNC.utf8Bytes(piece), updatedAt: updatedAt });
      });
    })(i, chunks[i]);
  }
  return chain;
}
function fbSyncDeleteTailChunks(uid, fromIdx, oldCount) {
  var S = state.fbSync;
  var fs = S.mods && S.mods.fs;
  if (!fs || typeof fs.doc !== 'function' || typeof fs.deleteDoc !== 'function') return Promise.resolve(0);
  var ps = [];
  for (var i = fromIdx; i < oldCount; i++) {
    (function (idx) {
      try {
        ps.push(Promise.resolve(fs.deleteDoc(fbSyncChunkRef(fs, S.db, uid, idx))).then(function () { return true; }, function () { return false; }));
      } catch (e) { /* noop */ }
    })(i);
  }
  if (!ps.length) return Promise.resolve(0);
  return Promise.all(ps).then(function (rs) { var c = 0; for (var j = 0; j < rs.length; j++) if (rs[j]) c++; return c; });
}
function fbSyncMarkSynced() {
  var S = state.fbSync;
  S.phase = 'synced';
  S.lastSyncAt = Date.now();
  if (S.liveTimer !== null) clearTimeout(S.liveTimer);
  S.liveTimer = setTimeout(function () {
    S.liveTimer = null;
    if (state.fbSync.phase === 'synced') { state.fbSync.phase = 'live'; fbSyncRender(); }
  }, 20000);
}

/* 원격 스냅샷을 로컬에 반영 (applyingRemote 가드로 에코 업로드 차단) */
function fbSyncApplyRemote(data) {
  var S = state.fbSync;
  var snap = SYNC.parseSnapshot(data);
  if (!snap) return false;
  S.applyingRemote = true;
  try { applyLocalSnapshot(snap); } finally { S.applyingRemote = false; }
  return true;
}
/* 병합하기: 기록·최고 기록·루틴·제외 운동을 합쳐 로컬에 반영하고 곧바로 업로드 */
function fbSyncMergeCloud(data) {
  var S = state.fbSync;
  var remoteSnap = SYNC.parseSnapshot(data);
  if (!remoteSnap) return false;
  var merged = SYNC.mergeSnapshots(jwSnapshot(), remoteSnap);
  S.applyingRemote = true;
  try { applyLocalSnapshot(merged); } finally { S.applyingRemote = false; }
  return true;
}

function fbSyncResolveInitial(cloud, valid, t) {
  var S = state.fbSync;
  var cloudSnap = valid ? SYNC.parseSnapshot(cloud.data) : null;
  var cs = valid && cloudSnap ? SYNC.snapshotStats(cloudSnap) : { logs: 0, prs: 0, routines: 0, excluded: 0, hasData: false };
  var ls = SYNC.snapshotStats(jwSnapshot());
  var decision = SYNC.decideInitial({
    hasMeta: S.hasMeta, localDirty: S.localDirty, localUpdatedAt: S.localUpdatedAt,
    cloudValid: !!valid, cloudHasData: !!cs.hasData, cloudUpdatedAt: t,
    localHasData: fbSyncLocalHasData()
  });
  if (decision === 'push') {
    S.initialResolved = true;
    if (S.uploadTimer !== null) { clearTimeout(S.uploadTimer); S.uploadTimer = null; }
    fbSyncPushNow({ auto: true, initial: true });
    return;
  }
  if (decision === 'idle') {
    S.initialResolved = true;
    S.phase = 'live';
    fbSyncRender();
    return;
  }
  if (decision === 'pull') {
    S.initialResolved = true;
    fbSyncApplyRemote(cloud.data);
    S.localUpdatedAt = t;
    S.localSigAtSync = fbSyncLocalSig();
    fbSyncSaveMeta(S.uid, t, S.localSigAtSync);
    S.lastError = ''; S.permissionError = false;
    fbSyncMarkSynced();
    fbSyncRender();
    toast(S.hasMeta ? '다른 기기에서 동기화됐어요' : '클라우드에서 데이터를 불러왔어요');
    return;
  }
  /* conflict: 양쪽 모두 비어 있지 않은 데이터 → 3가지 선택 */
  S.conflict = {
    data: cloud.data, updatedAt: t, deviceLabel: String(cloud.deviceLabel || ''),
    logs: cs.logs, prs: cs.prs, routines: cs.routines, excluded: cs.excluded,
    localLogs: ls.logs, localPrs: ls.prs, localRoutines: ls.routines, localExcluded: ls.excluded
  };
  S.phase = 'conflict';
  S.initialResolved = false;
  if (S.uploadTimer !== null) { clearTimeout(S.uploadTimer); S.uploadTimer = null; }
  fbSyncRender();
}
function fbSyncHandleSnapshot(snap) {
  var S = state.fbSync;
  if (!S.uid) return;
  var cloud = fbSyncSnapExists(snap) ? fbSyncSnapData(snap) : null;
  var valid = fbSyncCloudValid(cloud);
  var t = valid ? (Number(cloud.updatedAt) || 0) : 0;
  if (valid && SYNC.isChunkManifest(cloud)) {
    var n = Number(cloud.chunkCount) || 0;
    /* 내가 방금 올린 매니페스트(에코)는 청크를 다시 읽지 않는다 */
    if (S.initialResolved && (t === S.pendingWriteAt || t === S.lastWrittenAt)) {
      if (t > S.localUpdatedAt) S.localUpdatedAt = t;
      if (!S.pushing) S.cloudChunks = n;
      return;
    }
    if (S.initialResolved && t <= S.localUpdatedAt) {
      if (t < S.localUpdatedAt && S.dirty && S.uploadTimer === null && !S.pushing) fbSyncScheduleUpload();
      return;
    }
    var seq = (S.snapSeq = (S.snapSeq || 0) + 1);
    fbSyncFetchCloudData(cloud).then(function (res) {
      if (state.fbSync !== S || !S.uid || S.snapSeq !== seq) return;
      if (!res || !res.ok) {
        if (res && res.err) fbSyncSetError(res.err);
        else { S.lastError = SYNC.chunkErrText(res); S.permissionError = false; S.phase = 'error'; fbSyncRender(); }
        return;
      }
      var resolved = { schema: Number(cloud.schema) || 3, updatedAt: t, deviceLabel: String(cloud.deviceLabel || ''), chunked: true, chunkCount: n, totalBytes: Number(cloud.totalBytes) || 0, dataHash: String(cloud.dataHash || ''), data: res.data };
      fbSyncHandleCloud(resolved, true, t);
    });
    return;
  }
  fbSyncHandleCloud(cloud, valid, t);
}
function fbSyncHandleCloud(cloud, valid, t) {
  var S = state.fbSync;
  if (!S.uid) return;
  if (valid && cloud && !S.pushing) {
    var cc = (cloud.chunkCount !== undefined) ? Number(cloud.chunkCount) : 0;
    S.cloudChunks = (isFinite(cc) && cc > 0) ? Math.floor(cc) : 0;
  }
  if (!S.initialResolved) {
    fbSyncResolveInitial(cloud, valid, t);
    return;
  }
  if (!valid) return;
  if (t === S.pendingWriteAt || t === S.lastWrittenAt) {
    if (t > S.localUpdatedAt) S.localUpdatedAt = t;
    return;
  }
  if (t > S.localUpdatedAt) {
    if (S.uploadTimer !== null) { clearTimeout(S.uploadTimer); S.uploadTimer = null; }
    S.dirty = false;
    S.conflict = null;
    fbSyncApplyRemote(cloud.data);
    S.localUpdatedAt = t;
    S.localSigAtSync = fbSyncLocalSig();
    fbSyncSaveMeta(S.uid, t, S.localSigAtSync);
    S.lastError = ''; S.permissionError = false;
    fbSyncMarkSynced();
    fbSyncRender();
    toast('다른 기기에서 동기화됐어요');
    return;
  }
  if (t < S.localUpdatedAt) {
    if (S.dirty && S.uploadTimer === null && !S.pushing) fbSyncScheduleUpload();
    return;
  }
}

/* ----- 업로드 (디바운스 1.2초 + 수동) ----- */
function fbSyncScheduleUpload() {
  var S = state.fbSync;
  S.dirty = true;
  if (S.uploadTimer !== null) clearTimeout(S.uploadTimer);
  S.uploadTimer = setTimeout(function () {
    S.uploadTimer = null;
    if (!S.uid || !S.initialResolved || S.conflict) return;
    fbSyncPushNow({ auto: true });
  }, SYNC.DEBOUNCE_MS);
}
function fbSyncOnLocalWrite() {
  var S = state.fbSync;
  if (!S || S.applyingRemote) return;
  S.dirty = true;
  S.localDirty = true;
  if (!S.uid || !S.initialResolved || S.conflict) return;
  fbSyncScheduleUpload();
}
function fbSyncPushNow(opts) {
  opts = opts || {};
  var S = state.fbSync;
  if (!S.uid || !S.auth || !S.db || !S.mods) {
    S.configMsg = { text: '먼저 Google 로그인을 해 주세요.', kind: 'err' };
    fbSyncRender();
    return Promise.resolve(false);
  }
  if (S.pushing) { S.pendingPush = true; return Promise.resolve(false); }
  if (S.uploadTimer !== null) { clearTimeout(S.uploadTimer); S.uploadTimer = null; }
  var data = fbSyncCollectData();
  var sig = fbSyncLocalSig();
  var updatedAt = Math.max(Date.now(), S.localUpdatedAt + 1);
  var fullJson = JSON.stringify(data);
  var bytes = SYNC.utf8Bytes(fullJson);
  S.docBytes = bytes;
  var useChunks = bytes > SYNC.CHUNK_BYTES;
  var chunks = useChunks ? SYNC.splitUtf8Chunks(fullJson, SYNC.CHUNK_BYTES) : [];
  var chunkCount = chunks.length;
  if (useChunks && chunkCount > SYNC.CHUNK_MAX) {
    S.lastError = '동기화 데이터가 ' + fbSyncFmtBytes(bytes) + '로 너무 커요. 약 400KB씩 나눠 저장하는 청크가 ' + chunkCount + '개로 안전 상한 ' + SYNC.CHUNK_MAX + '개(약 ' + fbSyncFmtBytes(SYNC.CHUNK_BYTES * SYNC.CHUNK_MAX) + ')를 넘어 올리지 않았어요. 오래된 기록을 정리한 뒤 다시 시도해 주세요.';
    S.permissionError = false;
    S.phase = 'error';
    fbSyncRender();
    return Promise.resolve(false);
  }
  S.pushing = true;
  S.busy = true;
  S.pendingWriteAt = updatedAt;
  fbSyncRender();
  var fs = S.mods.fs;
  var docRef = S.docRef || fbSyncDocRef(fs, S.db, S.uid);
  S.docRef = docRef;
  var deviceLabel = SYNC.deviceLabel((typeof navigator !== 'undefined' && navigator && navigator.userAgent) || '');
  var oldCloudChunks = Number(S.cloudChunks) || 0;
  var p;
  if (!useChunks) {
    var payload = { schema: 2, updatedAt: updatedAt, deviceLabel: deviceLabel, data: data };
    try { p = fs.setDoc(docRef, payload); } catch (e) { p = Promise.reject(e); }
  } else {
    /* 400KB 초과: 청크(c_0..c_{n-1})를 먼저 다 쓴 뒤 마지막에 매니페스트를 바꿔 무중단 전환 */
    p = fbSyncWriteChunks(fs, S.db, S.uid, chunks, updatedAt).then(function () {
      var manifest = SYNC.buildChunkManifest({ updatedAt: updatedAt, deviceLabel: deviceLabel, chunkCount: chunkCount, totalBytes: bytes, dataHash: SYNC.hash(fullJson) });
      return fs.setDoc(docRef, manifest);
    });
  }
  return Promise.resolve(p).then(function () {
    if (oldCloudChunks <= chunkCount) return null;
    return fbSyncDeleteTailChunks(S.uid, chunkCount, oldCloudChunks);
  }).then(function () {
    S.pushing = false;
    S.busy = false;
    S.localUpdatedAt = updatedAt;
    S.lastWrittenAt = updatedAt;
    S.localSigAtSync = sig;
    S.dirty = false; S.localDirty = false;
    S.lastError = ''; S.permissionError = false;
    S.docBytes = bytes;
    S.cloudChunks = chunkCount;
    fbSyncSaveMeta(S.uid, updatedAt, sig);
    if (!S.conflict) fbSyncMarkSynced();
    fbSyncRender();
    if (opts.toastText) toast(opts.toastText);
    else if (opts.manual) toast('클라우드에 올렸어요');
    if (S.pendingPush) { S.pendingPush = false; return fbSyncPushNow({ auto: true }); }
    return true;
  }, function (err) {
    S.pushing = false;
    S.busy = false;
    if (S.pendingWriteAt === updatedAt) S.pendingWriteAt = 0;
    fbSyncSetError(err);
    return false;
  });
}
/* 지금 동기화: 클라우드가 더 새로우면 받고, 아니면 이 기기 내용을 올린다 */
function fbSyncManualSync() {
  var S = state.fbSync;
  if (!S.uid || !S.db || !S.mods) {
    S.configMsg = { text: '먼저 Google 로그인을 해 주세요.', kind: 'err' };
    fbSyncRender();
    return Promise.resolve(false);
  }
  if (S.busy || S.pushing || S.conflict) return Promise.resolve(false);
  var fs = S.mods.fs;
  if (typeof fs.getDoc !== 'function') return fbSyncPushNow({ manual: true, toastText: '지금 동기화했어요' });
  S.busy = true;
  fbSyncRender();
  var docRef = S.docRef || fbSyncDocRef(fs, S.db, S.uid);
  var p;
  try { p = fs.getDoc(docRef); } catch (e) { p = Promise.reject(e); }
  return Promise.resolve(p).then(function (snap) {
    var cloud = fbSyncSnapExists(snap) ? fbSyncSnapData(snap) : null;
    var valid = fbSyncCloudValid(cloud);
    var t = valid ? (Number(cloud.updatedAt) || 0) : 0;
    if (valid && t > S.localUpdatedAt) {
      return fbSyncFetchCloudData(cloud).then(function (res) {
        S.busy = false;
        if (!res || !res.ok) {
          if (res && res.err) fbSyncSetError(res.err);
          else { S.lastError = SYNC.chunkErrText(res); S.permissionError = false; S.phase = 'error'; fbSyncRender(); }
          return false;
        }
        if (S.uploadTimer !== null) { clearTimeout(S.uploadTimer); S.uploadTimer = null; }
        fbSyncApplyRemote(res.data);
        S.localUpdatedAt = t;
        S.localSigAtSync = fbSyncLocalSig();
        S.localDirty = false; S.dirty = false;
        S.cloudChunks = SYNC.isChunkManifest(cloud) ? (Number(cloud.chunkCount) || 0) : 0;
        fbSyncSaveMeta(S.uid, t, S.localSigAtSync);
        S.lastError = ''; S.permissionError = false;
        fbSyncMarkSynced();
        fbSyncRender();
        toast('클라우드에서 최신 내용을 받았어요');
        return true;
      });
    }
    S.busy = false;
    return fbSyncPushNow({ manual: true, toastText: '지금 동기화했어요' });
  }, function (err) {
    S.busy = false;
    fbSyncSetError(err);
    return false;
  });
}
function fbSyncConflictChoose(which) {
  var S = state.fbSync;
  if (!S.conflict || !S.uid) return;
  var c = S.conflict;
  if (which === 'pull') {
    S.conflict = null;
    S.initialResolved = true;
    S.dirty = false; S.localDirty = false;
    fbSyncApplyRemote(c.data);
    S.localUpdatedAt = Math.max(S.localUpdatedAt, c.updatedAt);
    S.localSigAtSync = fbSyncLocalSig();
    fbSyncSaveMeta(S.uid, S.localUpdatedAt, S.localSigAtSync);
    S.lastError = ''; S.permissionError = false;
    fbSyncMarkSynced();
    fbSyncRender();
    toast('클라우드에서 받았어요');
  } else if (which === 'push') {
    S.conflict = null;
    S.initialResolved = true;
    S.localUpdatedAt = Math.max(S.localUpdatedAt, c.updatedAt);
    S.dirty = true;
    fbSyncPushNow({ toastText: '이 기기 내용을 클라우드에 올렸어요' });
  } else if (which === 'merge') {
    S.conflict = null;
    S.initialResolved = true;
    fbSyncMergeCloud(c.data);
    S.localUpdatedAt = Math.max(S.localUpdatedAt, c.updatedAt);
    S.dirty = true;
    fbSyncPushNow({ toastText: '병합해서 동기화했어요' });
  }
}

/* ----- 설정 저장 / 초기화 · 규칙 복사 ----- */
function fbSyncSaveConfig() {
  var S = state.fbSync;
  var text = String((el('syncConfigInput') && el('syncConfigInput').value) || S.configDraft || '').trim();
  var res = SYNC.parseConfig(text);
  S.configDraft = text;
  if (!res.ok) {
    S.configMsg = { text: res.error, kind: 'err' };
    fbSyncRender();
    return;
  }
  var old = rawGet(SYNC.STORE.CONFIG) || '';
  var nextJson = JSON.stringify(res.config);
  rawSet(SYNC.STORE.CONFIG, nextJson);
  S.configDraft = '';
  if (el('syncConfigInput')) el('syncConfigInput').value = '';
  S.configMsg = { text: 'Firebase 설정을 저장했어요 (프로젝트: ' + res.config.projectId + '). Google 로그인을 눌러 동기화를 시작하세요.', kind: 'ok' };
  var changed = old !== nextJson;
  if (changed) {
    fbSyncTeardownFirebase(true);
    S.phase = 'login';
  }
  fbSyncRender();
  toast('Firebase 설정을 저장했어요');
  if (changed) fbSyncAutoConnect();
}
function fbSyncResetConfig() {
  var S = state.fbSync;
  rawDel(SYNC.STORE.CONFIG);
  S.configDraft = '';
  if (el('syncConfigInput')) el('syncConfigInput').value = '';
  fbSyncTeardownFirebase(true);
  S.phase = 'login';
  S.lastError = ''; S.permissionError = false; S.lastSyncAt = 0; S.conflict = null;
  S.configMsg = { text: '기본 연결(' + SYNC.defaultConfig().projectId + ')로 돌아왔어요. 이 기기의 운동 데이터와 클라우드 데이터는 그대로예요.', kind: 'ok' };
  fbSyncRender();
  toast('기본 Firebase 연결로 돌아왔어요');
  fbSyncAutoConnect();
}
function jwCopyText(text) {
  return new Promise(function (resolve) {
    try {
      if (typeof navigator !== 'undefined' && navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () { resolve(false); });
        return;
      }
    } catch (e) { /* noop */ }
    resolve(false);
  });
}
function fbSyncCopyRules() {
  jwCopyText(SYNC.RULES_TEXT).then(function (ok) {
    toast(ok ? 'Firestore 보안 규칙을 복사했어요' : '복사에 실패했어요 — 규칙을 길게 눌러 직접 복사해 주세요');
  });
}

/* ----- 상태 표시 · 렌더 ----- */
function fbSyncStatusBadge() {
  var p = state.fbSync.phase;
  if (p === 'live') return { text: '실시간 동기화 중', cls: 'on' };
  if (p === 'synced') return { text: '동기화됨', cls: 'on' };
  if (p === 'conflict') return { text: '확인 필요', cls: 'warn' };
  if (p === 'error') return { text: '오류', cls: 'err' };
  if (p === 'unlinked') return { text: '미연결', cls: 'off' };
  return { text: '로그인 필요', cls: 'off' };
}
function fbSyncRender() {
  var S = state.fbSync;
  if (!S) return;
  var cfg = fbSyncGetConfig();
  if (el('syncConfigState')) {
    el('syncConfigState').textContent = cfg
      ? ((SYNC.isDefaultConfig(cfg) ? '기본 연결: ' : '저장된 Firebase 프로젝트: ') + cfg.projectId + ' · ' + cfg.authDomain)
      : '사용할 Firebase 설정이 없어요.';
  }
  if (el('syncConfigInput')) {
    var draft = String(S.configDraft || '');
    if (draft && document.activeElement !== el('syncConfigInput') && el('syncConfigInput').value !== draft) el('syncConfigInput').value = draft;
  }
  if (el('syncConfigMsg')) {
    el('syncConfigMsg').hidden = !(S.configMsg && S.configMsg.text);
    el('syncConfigMsg').textContent = (S.configMsg && S.configMsg.text) || '';
    el('syncConfigMsg').className = 'hint ' + (S.configMsg && S.configMsg.kind === 'err' ? 'msg-err' : (S.configMsg && S.configMsg.kind === 'ok' ? 'msg-ok' : ''));
  }

  var b = fbSyncStatusBadge();
  if (el('syncStatusBadge')) { el('syncStatusBadge').textContent = b.text; el('syncStatusBadge').className = 'sync-badge ' + b.cls; }
  var when = S.lastSyncAt ? fbSyncWhenText(S.lastSyncAt) : '';
  if (el('syncStatusLabel')) {
    if (S.phase === 'live') el('syncStatusLabel').textContent = S.email ? (S.name ? S.name + ' · ' + S.email : S.email) : '실시간 동기화 중';
    else if (S.phase === 'synced') el('syncStatusLabel').textContent = '방금 동기화됨' + (when ? ' · ' + when : '');
    else if (S.phase === 'conflict') el('syncStatusLabel').textContent = '클라우드에 이미 데이터가 있어요';
    else if (S.phase === 'error') el('syncStatusLabel').textContent = '동기화 오류';
    else if (S.phase === 'unlinked') el('syncStatusLabel').textContent = 'Firebase 설정이 없어요';
    else el('syncStatusLabel').textContent = 'Google 로그인으로 동기화 시작';
  }
  if (el('syncStatusSub')) {
    var sub = '';
    if (S.phase === 'unlinked') sub = 'Firebase 설정이 없어 Google 동기화를 쓸 수 없어요. 고급에서 설정 코드를 붙여넣어 주세요.';
    else if (S.phase === 'login') sub = '같은 Google 계정으로 폰·PC에서 로그인하면 루틴·맞춤 설계·제외 운동·운동 기록이 실시간으로 동기화돼요.';
    else if (S.phase === 'live') sub = (S.lastSyncAt ? '마지막 동기화 ' + when + ' · ' : '') + '실시간 동기화 중' + (S.email ? ' · ' + S.email : '');
    else if (S.phase === 'synced') sub = (S.name ? S.name + ' · ' : '') + (S.email || '') + (when ? ' · 마지막 동기화 ' + when : '');
    else if (S.phase === 'conflict') sub = '아래에서 하나를 골라 주세요.' + (S.email ? ' · ' + S.email : '');
    else if (S.phase === 'error') sub = (S.lastError || '동기화 중 오류가 발생했어요.') + (S.email ? ' · ' + S.email : '');
    el('syncStatusSub').textContent = sub;
  }

  /* permission-denied → 규칙 스니펫을 인라인으로 크게 보여 준다 */
  if (el('syncErrorBox')) {
    if (S.phase === 'error' && S.permissionError) {
      el('syncErrorBox').innerHTML = '<p class="sync-error-msg">' + esc(S.lastError || '') + '</p>' +
        '<p class="hint">Firestore 콘솔 → 규칙에 아래 두 블록을 추가하거나, 전체 규칙을 아래 고급의 규칙 블록으로 교체해 게시하세요:</p>' +
        '<pre class="sync-rules"><code>' + esc(SYNC.RULES_ADD_TEXT) + '</code></pre>';
      el('syncErrorBox').hidden = false;
    } else {
      el('syncErrorBox').innerHTML = '';
      el('syncErrorBox').hidden = true;
    }
  }

  /* 로그인 / 계정 버튼 */
  if (el('syncAuthBox')) {
    if (S.uid) {
      var initial = String(S.name || S.email || 'G').trim().charAt(0).toUpperCase() || 'G';
      var actDis = (S.busy || S.pushing || S.phase === 'conflict') ? ' disabled' : '';
      el('syncAuthBox').innerHTML = '<div class="sync-account">' +
        '<span class="sync-avatar" aria-hidden="true">' + esc(initial) + '</span>' +
        '<div class="sync-account-meta"><div class="sync-account-email">' + esc(S.email || 'Google 계정') + '</div>' +
        (S.name ? '<div class="sync-account-name">' + esc(S.name) + '</div>' : '') + '</div></div>' +
        '<div class="sync-account-actions">' +
        '<button type="button" class="btn sm primary" id="syncNowBtn" data-act="sync-now"' + actDis + '>지금 동기화</button>' +
        '<button type="button" class="btn sm" id="syncSignOutBtn" data-act="sync-sign-out"' + (S.busy ? ' disabled' : '') + '>로그아웃</button>' +
        '</div>' +
        '<p class="hint">로그아웃해도 이 기기 데이터는 남아요.</p>';
    } else {
      var loginDis = (!cfg || S.signingIn) ? ' disabled' : '';
      el('syncAuthBox').innerHTML = '<button type="button" class="btn primary sync-login-big" id="syncSignInBtn" data-act="sync-sign-in"' + loginDis + '>' + (S.signingIn ? 'Google 로그인 중…' : 'Google 로그인') + '</button>' +
        '<p class="hint">로그인하면 폰·PC에서 실시간으로 동기화돼요.</p>';
    }
  }

  /* 충돌 3-way 선택 */
  if (el('syncConflictBox')) {
    if (S.conflict) {
      var c = S.conflict;
      var cs = '클라우드: 운동 기록 ' + c.logs + '개 · 최고 기록 ' + c.prs + '개 · 루틴 ' + c.routines + '개 · 제외 ' + c.excluded + '개' +
        (c.deviceLabel ? ' · ' + esc(c.deviceLabel) : '') + (c.updatedAt ? ' · ' + esc(fbSyncWhenText(c.updatedAt)) : '');
      var loc = '이 기기: 운동 기록 ' + c.localLogs + '개 · 최고 기록 ' + c.localPrs + '개 · 루틴 ' + c.localRoutines + '개 · 제외 ' + c.localExcluded + '개';
      el('syncConflictBox').innerHTML = '<p class="sync-conflict-title">클라우드에 이미 데이터가 있어요. 어떻게 할까요?</p>' +
        '<p class="hint">' + cs + '<br>' + loc + '</p>' +
        '<div class="sync-conflict-actions">' +
        '<button type="button" class="btn sm primary" id="syncConflictPull" data-act="sync-conflict-pull">클라우드 받기</button>' +
        '<button type="button" class="btn sm" id="syncConflictPush" data-act="sync-conflict-push">이 기기 올리기</button>' +
        '<button type="button" class="btn sm" id="syncConflictMerge" data-act="sync-conflict-merge">병합하기</button>' +
        '</div>' +
        '<p class="hint">받기: 이 기기를 클라우드 내용으로 바꿔요. 올리기: 이 기기 내용으로 클라우드를 바꿔요. 병합: 둘 다 남기고 합쳐요.</p>';
      el('syncConflictBox').hidden = false;
    } else {
      el('syncConflictBox').innerHTML = '';
      el('syncConflictBox').hidden = true;
    }
  }

  /* 크기 경고 */
  if (el('syncSizeWarn')) {
    var bytes = SYNC.utf8Bytes(JSON.stringify(fbSyncCollectData()));
    S.docBytes = bytes;
    var chunkN = bytes > SYNC.CHUNK_BYTES ? Math.ceil(bytes / SYNC.CHUNK_BYTES) : 0;
    if (bytes >= SYNC.SIZE_WARN) {
      el('syncSizeWarn').hidden = false;
      if (chunkN > SYNC.CHUNK_MAX) {
        el('syncSizeWarn').innerHTML = icon('alert', 14) + '<span>동기화 데이터가 약 ' + fbSyncFmtBytes(bytes) + '로 너무 커요. 약 400KB씩 청크 ' + chunkN + '개가 되어 안전 상한 ' + SYNC.CHUNK_MAX + '개(약 ' + fbSyncFmtBytes(SYNC.CHUNK_BYTES * SYNC.CHUNK_MAX) + ')를 넘으면 클라우드에 올리지 않아요. 오래된 기록을 정리해 주세요.</span>';
      } else {
        el('syncSizeWarn').innerHTML = icon('info', 14) + '<span>동기화 데이터가 약 ' + fbSyncFmtBytes(bytes) + '로 커서 Firestore 1MB 한도를 넘지 않게 약 400KB씩 ' + chunkN + '개 청크로 나눠 저장해요 (최대 ' + SYNC.CHUNK_MAX + '청크 ≈ ' + fbSyncFmtBytes(SYNC.CHUNK_BYTES * SYNC.CHUNK_MAX) + ').</span>';
      }
    } else { el('syncSizeWarn').hidden = true; el('syncSizeWarn').innerHTML = ''; }
  }

  /* 사이드바 하단 컴팩트 상태 행 (PC) */
  if (el('sbSyncLabel') && el('sbSyncSub') && el('sbSyncDot')) {
    var ml, ms, dc;
    if (S.uid) {
      ml = S.email || '로그인됨';
      if (S.phase === 'live') { ms = '실시간 동기화 중'; dc = 'on'; }
      else if (S.phase === 'synced') { ms = '방금 동기화됨' + (when ? ' · ' + fbSyncHhmm(S.lastSyncAt) : ''); dc = 'on'; }
      else if (S.phase === 'conflict') { ms = '확인 필요'; dc = 'warn'; }
      else if (S.phase === 'error') { ms = '동기화 오류'; dc = 'err'; }
      else { ms = '연결 중…'; dc = ''; }
    } else {
      ml = '동기화';
      if (S.phase === 'error') { ms = '오류 · 눌러서 확인'; dc = 'err'; }
      else if (S.phase === 'unlinked') { ms = 'Firebase 설정 필요'; dc = ''; }
      else { ms = 'Google 로그인으로\n폰\u2060·\u2060PC 동기화'; dc = ''; }
    }
    el('sbSyncLabel').innerHTML = icon('cloud', 14) + '<span>' + esc(ml) + '</span>';
    el('sbSyncSub').textContent = ms;
    el('sbSyncDot').className = 'sb-sync-dot' + (dc ? ' ' + dc : '');
  }
}
function fbSyncInit() {
  var S = state.fbSync;
  if (el('syncRulesBlock')) {
    var code = el('syncRulesBlock').querySelector ? el('syncRulesBlock').querySelector('code') : null;
    if (code) code.textContent = SYNC.RULES_TEXT;
    else el('syncRulesBlock').textContent = SYNC.RULES_TEXT;
  }
  var cfg = fbSyncGetConfig();
  if (!cfg) S.phase = 'unlinked';
  else if (!S.uid) S.phase = 'login';
  fbSyncRender();
  fbSyncAutoConnect();
  try {
    if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
      window.addEventListener('online', function () {
        var st = state.fbSync;
        if (st.phase === 'error' && !st.uid && fbSyncGetConfig()) { st.lastError = ''; st.permissionError = false; fbSyncAutoConnect(); }
      });
    }
  } catch (e) { /* noop */ }
}

/* ---------- 서비스 워커 (오프라인 앱 셸 · https에서만) ---------- */
function registerServiceWorker() {
  try {
    if (typeof navigator !== 'undefined' && navigator && navigator.serviceWorker && typeof navigator.serviceWorker.register === 'function'
      && typeof location !== 'undefined' && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
  } catch (e) { /* noop */ }
}

/* ============================================================ v10 추가 기능
 * 점진적 과부하 · RPE · 운동별 히스토리 · 요일 스케줄/추천 · 워밍업/스트레칭 ·
 * 체중/체성분 · 월간 캘린더 · 디로드/피로 경고 · 휴식 알림/Wake Lock ·
 * 기록 편집/되돌리기 · 세션 메모/통증 · 슈퍼세트/순서 변경
 * 새 저장 키 hf_body · hf_schedule 는 hf_ 접두사라 동기화·백업에 포함된다. */

/* ---------- 점진적 과부하 ---------- */
function lastPerf(exId) {
  var logs = getLogs();
  for (var i = 0; i < logs.length; i++) {
    var exs = logs[i].ex || [];
    for (var j = 0; j < exs.length; j++) {
      if (exs[j].exId === exId && exs[j].sets && exs[j].sets.length) {
        return { ts: logs[i].ts, en: exs[j] };
      }
    }
  }
  return null;
}
function overloadTarget(ex) {
  if (!ex) return null;
  var lp = lastPerf(ex.id);
  if (!lp) return null;
  var sets = lp.en.sets;
  var maxR = 0, w = 0;
  sets.forEach(function (st) { if (st.r > maxR) maxR = st.r; if (st.w > w) w = st.w; });
  if (!maxR) return null;
  var rpe = lp.en.rpe != null ? Number(lp.en.rpe) : null;
  var fail = !!lp.en.fail;
  var isTime = ex.type === 'time';
  var step = isTime ? 5 : 1;
  var add = step;
  var why = '지난번보다 조금 더';
  if (fail || (rpe != null && rpe >= 9.5)) { add = 0; why = '지난번 한계였으니 같은 목표 유지'; }
  else if (rpe != null && rpe <= 7) { add = step * 2; why = '지난번 여유 있었으니 +2'; }
  else if (rpe != null && rpe >= 9) { add = 0; why = '지난번 빡셌으니 같은 목표 유지'; }
  var targetR = maxR + add;
  var targetW = w;
  /* 무게 기구: 횟수가 충분히 쌓이고 여유 있으면 보유 무게까지 조금씩 올리고, 대신 횟수는 기본으로 리셋 */
  var equipCap = isWeightedEquip(ex.equip) ? equipmentKg(ex.equip, state.equipment) : 0;
  if (!isTime && equipCap > 0 && w > 0 && w < equipCap && maxR >= 12 && !fail && (rpe == null || rpe <= 8)) {
    var inc = ex.equip === '바벨' ? 2.5 : 0.5;
    targetW = Math.min(equipCap, Math.round((w + inc) * 10) / 10);
    targetR = Math.max(8, ex.reps || 10);
    why = '횟수가 쌓여서 무게 +' + fmtNum(targetW - w) + 'kg';
  }
  var lastText = (w > 0 ? fmtNum(w) + 'kg×' : '') + maxR + (isTime ? '초' : '회') + '×' + sets.length + '세트'
    + (rpe != null ? ' · RPE ' + rpe : '') + (fail ? ' · 실패' : '');
  var goalText = (targetW > 0 ? fmtNum(targetW) + 'kg×' : '') + targetR + (isTime ? '초' : '회');
  return { w: targetW, r: targetR, text: '🎯 목표 ' + goalText + ' — 지난번 ' + lastText + ' (' + why + ')' };
}

/* ---------- 워밍업 · 스트레칭 ---------- */
var WARMUP_MAP = {
  '가슴': ['어깨 돌리기 30초', '벽 푸시업 10회', '가슴 열기 스트레칭 20초'],
  '등': ['고양이-소 자세 8회', '밴드 없이 광배 펴기 20초', '데드행 또는 어깨 으쓱 20초'],
  '어깨': ['어깨 돌리기 30초', '팔 원 그리기 앞뒤 10회', '벽 슬라이드 8회'],
  '팔': ['손목 돌리기 20초', '팔꿈치 굽혔다 펴기 10회', '가벼운 컬 흉내 10회'],
  '하체': ['제자리 걷기 1분', '맨몸 스쿼트 10회', '런지 자세로 고관절 열기 좌우 20초'],
  '코어': ['데드버그 6회', '고양이-소 자세 8회', '플랭크 20초'],
  '전신': ['제자리 뛰기 30초', '점핑잭 15회', '전신 돌리기 30초']
};
var STRETCH_MAP = {
  '가슴': '문틀 가슴 스트레칭 30초', '등': '아기 자세 30초', '어깨': '어깨 가로지르기 스트레칭 좌우 20초',
  '팔': '삼두·이두 스트레칭 좌우 20초', '하체': '대퇴사두·햄스트링 스트레칭 좌우 30초',
  '코어': '코브라 자세 30초', '전신': '전신 늘리기 30초'
};
function warmupItemsFor(muscles) {
  var seen = {}, out = [{ name: '가볍게 몸 데우기 2분 (제자리 걷기 등)', done: false }];
  muscles.forEach(function (m) {
    (WARMUP_MAP[m] || []).forEach(function (n) { if (!seen[n]) { seen[n] = 1; out.push({ name: m + ' · ' + n, done: false }); } });
  });
  return out.slice(0, 8);
}
function stretchItemsFor(muscles) {
  var seen = {}, out = [];
  muscles.forEach(function (m) {
    var n = STRETCH_MAP[m];
    if (n && !seen[n]) { seen[n] = 1; out.push({ name: m + ' · ' + n, done: false }); }
  });
  out.push({ name: '깊게 호흡하며 마무리 1분', done: false });
  return out.slice(0, 8);
}
function routineMuscles(r) {
  var mus = [];
  ((r && r.items) || []).forEach(function (it) {
    var ex = exById(it.ex);
    if (ex && !isExcluded(ex.id) && mus.indexOf(ex.muscle) < 0) mus.push(ex.muscle);
  });
  return mus;
}
function chkListHTML(title, items, kind, editable) {
  if (!items || !items.length) return '';
  var done = items.filter(function (it) { return it.done; }).length;
  var h = '<div class="panel chkpanel"><div class="subhead"><span>' + title + '</span><span class="quiet">' + done + '/' + items.length + '</span></div><div class="chklist">';
  items.forEach(function (it, i) {
    h += '<button class="chkitem' + (it.done ? ' on' : '') + '" type="button" ' + (editable ? 'data-act="chkToggle" data-kind="' + kind + '" data-i="' + i + '"' : 'disabled') + ' aria-pressed="' + (it.done ? 'true' : 'false') + '"><span class="chkbox">' + (it.done ? icon('check', 13) : '') + '</span><span>' + esc(it.name) + '</span></button>';
  });
  return h + '</div></div>';
}
function renderWarmupBox() {
  var box = el('warmupBox');
  if (!box) return;
  if (state.stretchEnabled === false) {
    box.innerHTML = '';
    var offBox = el('stretchBox');
    if (offBox) offBox.innerHTML = '';
    return;
  }
  var s = state.session;
  if (s) {
    if (!Array.isArray(s.warmup) || !s.warmup.length) {
      var mus = [];
      s.exercises.forEach(function (en) { if (mus.indexOf(en.muscle) < 0) mus.push(en.muscle); });
      s.warmup = warmupItemsFor(mus);
      s.stretch = stretchItemsFor(mus);
    }
    box.innerHTML = chkListHTML('🔥 워밍업', s.warmup, 'warmup', true);
    var sbox = el('stretchBox');
    if (sbox) sbox.innerHTML = chkListHTML('🧘 마무리 스트레칭', s.stretch, 'stretch', true);
  } else {
    var r = previewRoutine();
    var mus2 = routineMuscles(r);
    box.innerHTML = mus2.length
      ? chkListHTML('🔥 워밍업 (시작하면 체크 가능)', warmupItemsFor(mus2), 'warmup', false)
      : '';
    var sbox2 = el('stretchBox');
    if (sbox2) sbox2.innerHTML = mus2.length
      ? chkListHTML('🧘 마무리 스트레칭 (시작하면 체크 가능)', stretchItemsFor(mus2), 'stretch', false)
      : '';
  }
}
function chkToggle(kind, i) {
  var s = state.session;
  if (!s || !Array.isArray(s[kind]) || !s[kind][i]) return;
  s[kind][i].done = !s[kind][i].done;
  saveActive();
  renderWarmupBox();
}

/* ---------- 세션 메모 · 통증 ---------- */
function renderMemoBox() {
  var box = el('memoBox');
  if (!box) return;
  var s = state.session;
  if (!s) { box.innerHTML = ''; return; }
  if (!Array.isArray(s.pain)) s.pain = [];
  var chips = '';
  JWStats.MUSCLE_LIST.forEach(function (m) {
    var on = s.pain.indexOf(m) >= 0;
    chips += '<button class="chip sm' + (on ? ' on pain-on' : '') + '" type="button" data-act="painToggle" data-v="' + esc(m) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + (on ? '🤕 ' : '') + esc(m) + '</button>';
  });
  box.innerHTML = '<div class="panel memopanel"><div class="subhead"><span>📝 세션 메모 · 통증</span><span class="quiet">기록과 AI 코치에 반영</span></div>'
    + '<textarea class="text memoinput" rows="2" data-field="sessionMemo" placeholder="오늘 컨디션, 아픈 곳, 특이사항 (예: 왼쪽 어깨 뻐근)">' + esc(s.memo || '') + '</textarea>'
    + '<div class="field-label">통증 부위</div><div class="chiprow">' + chips + '</div></div>';
}
function painToggle(m) {
  var s = state.session;
  if (!s) return;
  if (!Array.isArray(s.pain)) s.pain = [];
  var i = s.pain.indexOf(m);
  if (i >= 0) s.pain.splice(i, 1); else s.pain.push(m);
  saveActive();
  renderMemoBox();
}

/* ---------- RPE · 슈퍼세트 · 순서 ---------- */
function rpeRowHTML(en) {
  var h = '<div class="rperow"><span class="rpelabel">힘든 정도 RPE</span>';
  [6, 7, 8, 9, 10].forEach(function (n) {
    var on = en.rpe === n;
    h += '<button class="chip sm rpechip' + (on ? ' on' : '') + '" type="button" data-act="rpeSet" data-ex="' + esc(en.exId) + '" data-v="' + n + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + n + '</button>';
  });
  h += '<button class="chip sm rpechip failchip' + (en.fail ? ' on' : '') + '" type="button" data-act="failToggle" data-ex="' + esc(en.exId) + '" aria-pressed="' + (en.fail ? 'true' : 'false') + '">실패</button>';
  return h + '</div>';
}
function rpeSet(exId, v) {
  var en = findEntry(exId);
  if (!en) return;
  en.rpe = en.rpe === v ? null : v;
  saveActive();
  renderToday();
}
function failToggle(exId) {
  var en = findEntry(exId);
  if (!en) return;
  en.fail = !en.fail;
  if (en.fail && en.rpe == null) en.rpe = 10;
  saveActive();
  renderToday();
}
function moveEx(exId, dir) {
  var s = state.session;
  if (!s) return;
  var i = -1;
  s.exercises.forEach(function (en, idx) { if (en.exId === exId) i = idx; });
  var j = i + dir;
  if (i < 0 || j < 0 || j >= s.exercises.length) return;
  var tmp = s.exercises[i]; s.exercises[i] = s.exercises[j]; s.exercises[j] = tmp;
  saveActive();
  renderToday();
}
function superToggle(exId) {
  var s = state.session;
  if (!s) return;
  var i = -1;
  s.exercises.forEach(function (en, idx) { if (en.exId === exId) i = idx; });
  if (i < 0) return;
  var en = s.exercises[i];
  if (en.super) {
    var g = en.super;
    s.exercises.forEach(function (x) { if (x.super === g) delete x.super; });
    toast('슈퍼세트를 풀었어요');
  } else {
    var next = s.exercises[i + 1];
    if (!next) { toast('슈퍼세트로 묶을 다음 운동이 없어요'); return; }
    if (next.super) { toast('다음 운동은 이미 슈퍼세트예요'); return; }
    var label = 'S' + Date.now().toString(36).slice(-4);
    en.super = label; next.super = label;
    toast('슈퍼세트로 묶었어요: ' + en.name + ' + ' + next.name);
  }
  saveActive();
  renderToday();
}
function superPartnerPending(en, setIdx) {
  var s = state.session;
  if (!s || !en.super) return null;
  for (var i = 0; i < s.exercises.length; i++) {
    var x = s.exercises[i];
    if (x !== en && x.super === en.super) {
      var st = x.sets[setIdx] || x.sets.filter(function (q) { return !q.done; })[0];
      if (st && !st.done) return x;
    }
  }
  return null;
}

/* ---------- 요일 스케줄 · 오늘 추천 ---------- */
var DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
function saveSchedule() { lsSet('hf_schedule', JSON.stringify(state.schedule || {})); }
function schedSet(day, routineId) {
  if (!state.schedule) state.schedule = {};
  if (routineId) state.schedule[String(day)] = routineId;
  else delete state.schedule[String(day)];
  saveSchedule();
  renderSchedule();
  renderToday();
}
function renderSchedule() {
  var box = el('scheduleBody');
  if (!box) return;
  var today = new Date().getDay();
  var order = [1, 2, 3, 4, 5, 6, 0];
  var h = '<div class="schedgrid">';
  order.forEach(function (d) {
    var cur = (state.schedule || {})[String(d)] || '';
    h += '<label class="schedday' + (d === today ? ' today' : '') + '"><span>' + DAY_NAMES[d] + (d === today ? ' · 오늘' : '') + '</span>'
      + '<span class="sel"><select class="text" data-field="schedDay" data-day="' + d + '" aria-label="' + DAY_NAMES[d] + '요일 루틴">'
      + '<option value=""' + (!cur ? ' selected' : '') + '>쉬는 날</option>';
    state.routines.forEach(function (r) {
      h += '<option value="' + esc(r.id) + '"' + (cur === r.id ? ' selected' : '') + '>' + esc(r.name) + '</option>';
    });
    if (state.goal && state.goal.plan) {
      state.goal.plan.dayList.forEach(function (pd, pi) {
        var pid = planDayIdFor(pi);
        h += '<option value="' + esc(pid) + '"' + (cur === pid ? ' selected' : '') + '>맞춤 ' + esc(pd.name) + '</option>';
      });
    }
    h += '</select></span></label>';
  });
  box.innerHTML = h + '</div><p class="hint">요일마다 루틴을 정해 두면 오늘 탭에서 그 루틴을 먼저 보여줘요. 정하지 않은 날은 회복 상태로 추천해요.</p>';
}
function recommendedRoutine() {
  var logs = getLogs();
  var rec = {};
  JWStats.recovery(logs, Date.now()).forEach(function (r) { rec[r.muscle] = r; });
  var lastByRoutine = {};
  logs.forEach(function (l) {
    if (l.routineId && !lastByRoutine[l.routineId]) lastByRoutine[l.routineId] = l.ts;
  });
  var best = null;
  state.routines.forEach(function (r) {
    var mus = routineMuscles(r);
    if (!mus.length) return;
    var score = 0;
    mus.forEach(function (m) {
      var rr = rec[m];
      score += !rr || rr.status === 'none' ? 60 : rr.pct;
    });
    score = score / mus.length;
    var last = lastByRoutine[r.id];
    var daysAgo = last ? Math.min(14, (Date.now() - last) / 86400000) : 14;
    score += daysAgo * 2;
    if (!best || score > best.score) best = { routine: r, score: score, muscles: mus };
  });
  return best;
}
function renderTodayBanner() {
  var box = el('todayBanner');
  if (!box) return;
  var h = '';
  /* 디로드·피로 경고 */
  fatigueWarnings().forEach(function (w) {
    h += '<div class="banner warn">' + icon('alert', 15) + ' ' + esc(w) + '</div>';
  });
  if (!state.session) {
    var today = new Date().getDay();
    var schedId = (state.schedule || {})[String(today)] || '';
    var schedR = schedId ? routineByAnyId(schedId) : null;
    if (schedR) {
      h += '<div class="banner rec">🗓 오늘은 <b>' + DAY_NAMES[today] + '요일</b> · 스케줄대로 <b>' + esc(schedR.name) + '</b>'
        + (state.previewId !== schedR.id ? ' <button class="mini" type="button" data-act="pickRoutine" data-id="' + esc(schedR.id) + '">불러오기</button>' : ' (미리보기 중)')
        + '</div>';
    } else if (schedId === '' && Object.keys(state.schedule || {}).length) {
      h += '<div class="banner rec">🗓 오늘은 스케줄상 <b>쉬는 날</b>이에요. 가볍게 하고 싶으면 아래에서 골라요.</div>';
    }
    var rec = recommendedRoutine();
    if (rec && (!schedR || schedR.id !== rec.routine.id)) {
      h += '<div class="banner rec">💡 회복 상태 추천: <b>' + esc(rec.routine.name) + '</b> (' + esc(rec.muscles.join(' · ')) + ')'
        + (state.previewId !== rec.routine.id ? ' <button class="mini" type="button" data-act="pickRoutine" data-id="' + esc(rec.routine.id) + '">불러오기</button>' : '')
        + '</div>';
    }
  }
  box.innerHTML = h;
}

/* ---------- 디로드 · 피로 경고 ---------- */
function fatigueWarnings() {
  var out = [];
  var logs = getLogs();
  if (!logs.length) return out;
  var weeks = JWStats.weeklyVolume(logs, Date.now(), 4);
  var cur = weeks[weeks.length - 1];
  var prev = weeks.slice(0, -1).filter(function (w) { return w.count > 0; });
  if (prev.length && cur.count >= 2) {
    var avg = prev.reduce(function (a, w) { return a + w.vol; }, 0) / prev.length;
    if (avg > 0 && cur.vol > avg * 1.3) {
      out.push('이번 주 볼륨이 최근 평균보다 ' + Math.round(cur.vol / avg * 100 - 100) + '% 많아요. 디로드(가볍게 하는 주)를 고려해 보세요.');
    }
  }
  var streak = JWStats.streakDays(logs, Date.now());
  if (streak >= 6) out.push(streak + '일 연속 운동 중이에요. 하루 쉬는 게 회복에 좋아요.');
  var rpes = [];
  logs.slice(0, 3).forEach(function (l) {
    (l.ex || []).forEach(function (en) { if (en.rpe != null) rpes.push(Number(en.rpe)); });
  });
  if (rpes.length >= 3) {
    var avgRpe = rpes.reduce(function (a, b) { return a + b; }, 0) / rpes.length;
    if (avgRpe >= 9) out.push('최근 RPE 평균이 ' + avgRpe.toFixed(1) + '로 높아요. 강도를 낮추거나 쉬는 날을 넣어 보세요.');
  }
  var painRecent = {};
  logs.slice(0, 3).forEach(function (l) { (l.pain || []).forEach(function (m) { painRecent[m] = 1; }); });
  var r = state.session ? null : previewRoutine();
  var mus = state.session
    ? state.session.exercises.map(function (en) { return en.muscle; })
    : routineMuscles(r);
  Object.keys(painRecent).forEach(function (m) {
    if (mus.indexOf(m) >= 0) out.push('최근 ' + m + ' 통증 기록이 있어요. 오늘 ' + m + ' 운동은 가볍게 하거나 빼는 걸 권해요.');
  });
  var recMap = {};
  JWStats.recovery(logs, Date.now()).forEach(function (x) { recMap[x.muscle] = x; });
  mus.forEach(function (m) {
    var rr = recMap[m];
    if (rr && rr.status === 'recovering' && rr.pct < 50 && out.length < 4) {
      out.push(m + ' 회복이 ' + rr.pct + '%뿐이에요. 다른 부위부터 하거나 강도를 낮춰 보세요.');
    }
  });
  return out.slice(0, 3);
}

/* ---------- 운동별 히스토리 ---------- */
function exHistory(exId) {
  var rows = [];
  getLogs().forEach(function (l) {
    (l.ex || []).forEach(function (en) {
      if (en.exId !== exId || !en.sets || !en.sets.length) return;
      var vol = 0, best = 0, bestW = 0;
      en.sets.forEach(function (st) {
        vol += (st.w || 0) * (st.r || 0);
        var sc = en.type === 'time' ? st.r : (st.w > 0 ? st.w * st.r : st.r);
        if (sc > best) { best = sc; bestW = st.w || 0; }
      });
      rows.push({ ts: l.ts, en: en, vol: vol, best: best, bestW: bestW });
    });
  });
  return rows;
}
function exHistoryHTML(exId) {
  var rows = exHistory(exId).slice(0, 8);
  if (!rows.length) return '<p class="empty">아직 이 운동 기록이 없어요.</p>';
  var max = 0;
  rows.forEach(function (r) { if (r.best > max) max = r.best; });
  var h = '<div class="exhist"><div class="field-label">최근 수행 추이</div>';
  rows.slice().reverse().forEach(function (r) {
    var pct = max ? Math.max(4, Math.round(r.best / max * 100)) : 4;
    h += '<div class="histrow"><span class="histdate">' + fmtDate(r.ts) + '</span>'
      + '<span class="histbar"><i style="width:' + pct + '%"></i></span>'
      + '<span class="histval">' + esc(summarizeSets(r.en)) + (r.en.rpe != null ? ' · RPE ' + r.en.rpe : '') + (r.en.fail ? ' · 실패' : '') + '</span></div>';
  });
  var t = overloadTarget(exById(exId));
  if (t) h += '<p class="hint">' + esc(t.text) + '</p>';
  return h + '</div>';
}

/* ---------- 체중 · 체성분 ---------- */
function saveBody() { lsSet('hf_body', JSON.stringify(state.body || [])); }
function bodyAdd() {
  var kgEl = el('bodyKg'), fatEl = el('bodyFat'), dateEl = el('bodyDate');
  var kg = parseFloat(String(kgEl && kgEl.value || '').replace(',', '.'));
  if (isNaN(kg) || kg < 20 || kg > 300) { toast('체중을 kg으로 적어 주세요'); return; }
  var date = (dateEl && dateEl.value) || dateKey(new Date());
  var fat = parseFloat(String(fatEl && fatEl.value || '').replace(',', '.'));
  if (!Array.isArray(state.body)) state.body = [];
  var rec = { date: date, kg: Math.round(kg * 10) / 10 };
  if (!isNaN(fat) && fat >= 1 && fat <= 70) rec.fat = Math.round(fat * 10) / 10;
  state.body = state.body.filter(function (b) { return b.date !== date; });
  state.body.push(rec);
  state.body.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  saveBody();
  renderBody();
  toast('체중을 기록했어요: ' + rec.kg + 'kg');
}
function bodyDelete(date) {
  state.body = (state.body || []).filter(function (b) { return b.date !== date; });
  saveBody();
  renderBody();
  toast('체중 기록을 지웠어요');
}
function renderBody() {
  var box = el('bodyBody');
  if (!box) return;
  var list = (state.body || []).slice();
  var sum = el('bodySummary');
  var latest = list[list.length - 1];
  if (sum) {
    if (latest) {
      var first = list[0];
      var diff = Math.round((latest.kg - first.kg) * 10) / 10;
      sum.textContent = '최근 ' + latest.kg + 'kg' + (latest.fat != null ? ' · 체지방 ' + latest.fat + '%' : '')
        + (list.length > 1 ? ' · 처음보다 ' + (diff > 0 ? '+' : '') + diff + 'kg' : '');
    } else sum.textContent = '';
  }
  var h = '<div class="bodyform">'
    + '<label class="cfield"><span>날짜</span><input class="text" id="bodyDate" type="date" value="' + dateKey(new Date()) + '"></label>'
    + '<label class="cfield"><span>체중 kg</span><input class="text" id="bodyKg" type="number" inputmode="decimal" step="0.1" min="20" max="300" placeholder="예: 72.5"></label>'
    + '<label class="cfield"><span>체지방 % (선택)</span><input class="text" id="bodyFat" type="number" inputmode="decimal" step="0.1" min="1" max="70" placeholder="예: 18"></label>'
    + '<button class="btn small primary" type="button" data-act="bodyAdd">기록</button></div>';
  if (!list.length) {
    box.innerHTML = h + '<p class="empty">아직 체중 기록이 없어요. 주 2~3회 같은 시간에 재면 추이가 보여요.</p>';
    return;
  }
  var recent = list.slice(-14);
  var min = Math.min.apply(null, recent.map(function (b) { return b.kg; }));
  var max = Math.max.apply(null, recent.map(function (b) { return b.kg; }));
  var span = Math.max(1, max - min);
  h += '<div class="barchart bodychart" role="img" aria-label="체중 추이 그래프">';
  recent.forEach(function (b) {
    var pct = 25 + Math.round((b.kg - min) / span * 70);
    h += '<div class="barcol" title="' + b.date + ' · ' + b.kg + 'kg' + (b.fat != null ? ' · 체지방 ' + b.fat + '%' : '') + '">'
      + '<span class="barval">' + b.kg + '</span><span class="barwrap"><i style="height:' + pct + '%"></i></span>'
      + '<span class="barlabel">' + b.date.slice(5).replace('-', '/') + '</span></div>';
  });
  h += '</div>';
  h += '<div class="bodylist">';
  list.slice(-5).reverse().forEach(function (b) {
    h += '<div class="prrow"><span class="prname">' + esc(b.date) + '</span><span class="prrec">' + b.kg + 'kg'
      + (b.fat != null ? ' · ' + b.fat + '%' : '')
      + ' <button class="mini quietbtn" type="button" data-act="bodyDelete" data-v="' + esc(b.date) + '">삭제</button></span></div>';
  });
  box.innerHTML = h + '</div>';
}

/* ---------- 월간 캘린더 ---------- */
function renderCalendar(logs) {
  var box = el('calBody');
  if (!box) return;
  logs = logs || getLogs();
  var now = new Date();
  var base = new Date(now.getFullYear(), now.getMonth() + (state.calOffset || 0), 1);
  var y = base.getFullYear(), mo = base.getMonth();
  var title = el('calTitle');
  if (title) title.textContent = y + '년 ' + (mo + 1) + '월';
  var byDay = {};
  logs.forEach(function (l) {
    var k = dateKey(new Date(l.ts));
    if (!byDay[k]) byDay[k] = { count: 0, sets: 0, vol: 0, names: [] };
    byDay[k].count++;
    byDay[k].sets += l.sets || 0;
    byDay[k].vol += l.vol || 0;
    byDay[k].names.push(l.routine || '운동');
  });
  var firstDow = (new Date(y, mo, 1).getDay() + 6) % 7; /* 월요일 시작 */
  var daysInMonth = new Date(y, mo + 1, 0).getDate();
  var todayK = dateKey(now);
  var h = '<div class="calnav"><button class="mini" type="button" data-act="calPrev">' + icon('chevL', 14) + '이전 달</button>'
    + '<button class="mini" type="button" data-act="calToday">이번 달</button>'
    + '<button class="mini" type="button" data-act="calNext">다음 달' + icon('chevR', 14) + '</button></div>';
  h += '<div class="calgrid calhead">' + ['월', '화', '수', '목', '금', '토', '일'].map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div>';
  h += '<div class="calgrid">';
  for (var i = 0; i < firstDow; i++) h += '<span class="calday empty"></span>';
  var monthCount = 0;
  for (var d = 1; d <= daysInMonth; d++) {
    var k = y + '-' + pad2(mo + 1) + '-' + pad2(d);
    var rec = byDay[k];
    if (rec) monthCount += rec.count;
    var lvl = !rec ? 0 : rec.sets >= 18 ? 3 : rec.sets >= 10 ? 2 : 1;
    h += '<button class="calday lvl' + lvl + (k === todayK ? ' today' : '') + (state.calDay === k ? ' sel' : '') + '" type="button" data-act="calDay" data-v="' + k + '" aria-label="' + k + (rec ? ' 운동 ' + rec.count + '회' : '') + '">' + d + (rec ? '<i></i>' : '') + '</button>';
  }
  h += '</div><p class="hint">이 달 운동 ' + monthCount + '회 · 진할수록 세트가 많은 날이에요. 날짜를 누르면 그날 기록이 보여요.</p>';
  box.innerHTML = h;
  var info = el('calDayInfo');
  if (info) {
    var sel = state.calDay && byDay[state.calDay];
    info.textContent = state.calDay
      ? (sel ? state.calDay + ' · ' + sel.names.join(', ') + ' · ' + sel.sets + '세트 · ' + comma(sel.vol) + 'kg'
             : state.calDay + ' · 운동 기록 없음')
      : '';
  }
}

/* ---------- 기록 편집 · 되돌리기 ---------- */
function toastUndo(msg) {
  var t = el('toast');
  if (!t) return;
  t.innerHTML = esc(msg) + ' <button class="toast-undo" type="button" data-act="undoDelete">되돌리기</button>';
  t.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.classList.remove('show'); state.undoLog = null; }, 6000);
}
function undoDeleteLog() {
  if (!state.undoLog) return;
  lsSet('hf_log_' + state.undoLog.ts, JSON.stringify(state.undoLog));
  state.undoLog = null;
  var t = el('toast');
  if (t) t.classList.remove('show');
  renderHistory();
  renderToday();
  toast('기록을 되돌렸어요');
}
function logEditToggle(ts) {
  state.logEdit = state.logEdit === Number(ts) ? null : Number(ts);
  state.historyOpen = Number(ts);
  renderHistory();
}
function logEditSave(ts) {
  var raw = localStorage.getItem('hf_log_' + ts);
  if (!raw) return;
  var log;
  try { log = JSON.parse(raw); } catch (e) { return; }
  document.querySelectorAll('[data-field="logW"],[data-field="logR"]').forEach(function (inp) {
    if (Number(inp.getAttribute('data-ts')) !== Number(ts)) return;
    var ei = parseInt(inp.getAttribute('data-ei'), 10);
    var si = parseInt(inp.getAttribute('data-si'), 10);
    var en = (log.ex || [])[ei];
    if (!en || !en.sets[si]) return;
    if (inp.getAttribute('data-field') === 'logW') {
      var n = parseFloat(String(inp.value).replace(',', '.'));
      en.sets[si].w = isNaN(n) || n < 0 ? 0 : Math.min(500, Math.round(n * 10) / 10);
    } else {
      en.sets[si].r = clampInt(inp.value, 0, 999, 0);
    }
  });
  var memoEl = document.querySelector('[data-field="logMemo"][data-ts="' + ts + '"]');
  if (memoEl) {
    var mv = String(memoEl.value || '').trim().slice(0, 500);
    if (mv) log.memo = mv; else delete log.memo;
  }
  var setsN = 0, vol = 0;
  (log.ex || []).forEach(function (en) {
    setsN += en.sets.length;
    en.sets.forEach(function (st) { vol += (st.w || 0) * (st.r || 0); });
  });
  log.sets = setsN;
  log.vol = vol;
  lsSet('hf_log_' + ts, JSON.stringify(log));
  state.logEdit = null;
  renderHistory();
  renderToday();
  toast('기록을 수정했어요 (최고 기록은 그대로예요)');
}

/* ---------- 휴식 알림 · Wake Lock ---------- */
var wakeLockObj = null;
function notifyEnabled() { return lsGet('jw_rest_notify') === '1'; }
function wakeEnabled() { return lsGet('jw_wake_lock') === '1'; }
function notifyToggle() {
  if (notifyEnabled()) {
    rawSet('jw_rest_notify', '0');
    renderSettings();
    toast('휴식 알림을 껐어요');
    return;
  }
  if (!('Notification' in window)) { toast('이 브라우저는 알림을 지원하지 않아요'); return; }
  var done = function (perm) {
    if (perm === 'granted') {
      rawSet('jw_rest_notify', '1');
      toast('휴식 알림을 켰어요');
    } else {
      toast('알림 권한이 거부됐어요. 브라우저 설정에서 허용해 주세요');
    }
    renderSettings();
  };
  try {
    var p = Notification.requestPermission();
    if (p && p.then) p.then(done); else done(Notification.permission);
  } catch (e) { done(Notification.permission); }
}
function wakeToggle() {
  var on = !wakeEnabled();
  rawSet('jw_wake_lock', on ? '1' : '0');
  if (on) acquireWakeLock(); else releaseWakeLock();
  renderSettings();
  toast(on ? '운동 중 화면 켜짐 유지를 켰어요' : '화면 켜짐 유지를 껐어요');
}
function acquireWakeLock() {
  if (!wakeEnabled() || wakeLockObj) return;
  if (!state.session && !state.rest.running) return;
  try {
    if (navigator.wakeLock && navigator.wakeLock.request) {
      navigator.wakeLock.request('screen').then(function (wl) {
        wakeLockObj = wl;
        wl.addEventListener('release', function () { wakeLockObj = null; });
      }).catch(function () {});
    }
  } catch (e) {}
}
function releaseWakeLock() {
  try { if (wakeLockObj) wakeLockObj.release(); } catch (e) {}
  wakeLockObj = null;
}
function restNotify() {
  if (!notifyEnabled()) return;
  try {
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      new Notification('JaeyunWorkout', { body: '휴식 끝! 다음 세트 시작해요' + (state.rest.next ? ' · ' + state.rest.next : '') });
    }
  } catch (e) {}
}

init();
