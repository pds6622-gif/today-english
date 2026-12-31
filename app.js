// ===== Today English (하루 영어) =====
// 단어 데이터: words.js (WORD_DATA.E = 초등, WORD_DATA.M = 중등, WORD_DATA.H = 고등)
// 사용자 데이터: localStorage (설정, 과정별 seq 순서, 과정별 DAY, 내 단어장)

const APP_VERSION = "1.8.1";
const COURSES = { E: "초등(800)", M: "중등(1800)", H: "고등(2000)" };
let currentTab = "list";
let G = null;          // 진행 중인 게임

// ---------- 저장소 ----------
const LS = {
  get(key, def) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; }
    catch (e) { return def; }
  },
  set(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }
};

const DEFAULT_SETTINGS = { course: "E", daily: 10, reviewDays: 2, voiceURI: "", rate: 0.9, autoRead: true,
  iceChoices: 6, hints: 3, failLimit: 3,
  listenComplete: true };   // 오늘학습: 예문 스피커로 끝까지 들어도 학습완료 (false면 마이크 따라 말하기로만 완료)   // v1.6: 점프점프 보기 수, 빈칸 힌트 횟수, 테스트 실패 허용 횟수
let settings = Object.assign({}, DEFAULT_SETTINGS, LS.get("te_settings", {}));
let days = Object.assign({ E: 1, M: 1, H: 1 }, LS.get("te_days", {}));   // 과정별 현재 DAY
let seqMap = Object.assign({ E: null, M: null, H: null }, LS.get("te_seq", {}));                // 랜덤 섞은 seq {id: seq}
let myWords = LS.get("te_mywords", []);                             // 내 단어장 id 목록
let passMap = Object.assign({ E: {}, M: {}, H: {} }, LS.get("te_pass", {})); // 과정별 DAY별 테스트 PASS {E: {"3": {ice:true,...}}}
// v1.6 학습 진행: 과정별 DAY별 {list: 단어장 완료, heard: [예문 들은 단어 id], fails: 테스트 실패 합계, failTypes: {blank:1}, relearn: 실패로 다시 학습 중}
let progMap = Object.assign({ E: {}, M: {}, H: {} }, LS.get("te_prog", {}));

function save() {
  LS.set("te_settings", settings);
  LS.set("te_days", days);
  LS.set("te_seq", seqMap);
  LS.set("te_mywords", myWords);
  LS.set("te_pass", passMap);
  LS.set("te_prog", progMap);
}

// ---------- 학습 진행 (v1.6) ----------
function progOf(d) {
  const c = settings.course;
  if (d == null) d = currentDay();
  if (!progMap[c]) progMap[c] = {};
  if (!progMap[c][d]) progMap[c][d] = { list: false, heard: [], fails: 0, failTypes: {} };
  const p = progMap[c][d];
  if (!p.heard) p.heard = [];
  if (!p.failTypes) p.failTypes = {};
  return p;
}
function listDone(d) { return !!progOf(d).list; }
function heardCount(d) {
  const heard = progOf(d).heard;
  return todaySet().all.filter(x => heard.includes(x.w.id)).length;
}
function studyDone(d) { const n = todaySet().all.length; return n > 0 && heardCount(d) >= n; }
function testsOpen(d) { return listDone(d) && studyDone(d); }

// 예문을 끝까지 들으면 그 단어 학습 완료
function markHeard(id, d) {
  const p = progOf(d);
  if (p.heard.includes(id)) return;
  const wasDone = studyDone(d);
  p.heard.push(id);
  if (!wasDone && studyDone(d)) p.relearn = false;
  save();
  if (currentTab === "study") updateStudyMarks();
  updateStepBar();
  if (!wasDone && studyDone(d)) { playSound("fanfare"); toast("오늘학습 완료! 테스트가 열렸어요 📝"); }
}

// 테스트 실패 기록 (DAY 안의 테스트 4개 실패를 합산). 허용 횟수에 닿으면 오늘학습을 처음부터 다시
function recordFail(type, d) {
  const p = progOf(d);
  p.fails = (p.fails || 0) + 1;
  p.failTypes[type] = (p.failTypes[type] || 0) + 1;
  const locked = p.fails >= settings.failLimit;
  if (locked) { p.heard = []; p.spoken = {}; p.fails = 0; p.failTypes = {}; p.relearn = true; studyIdx = 0; }
  save();
  return locked;
}
// 실패했을 때 보여줄 안내 + 버튼
function failInfoHtml(locked, d) {
  if (locked) return `
    <div class="fail-box locked">🔒 테스트를 ${settings.failLimit}번 실패했어요.<br>오늘학습을 처음부터 다시 하고 도전해요.</div>`;
  const p = progOf(d);
  const left = settings.failLimit - p.fails;
  return `<div class="fail-box">⚠️ 실패 ${p.fails} / ${settings.failLimit}<br><span class="sub">${left}번 더 실패하면 오늘학습부터 다시 해야 해요</span></div>`;
}

// 학습 단계 진행바: ① 단어장 → ② 학습 → ③ 테스트
function updateStepBar() {
  const el = document.getElementById("stepBar");
  if (!el) return;
  const show = ["list", "study", "games"].includes(currentTab) && !G;
  el.classList.toggle("hidden", !show);
  if (!show) return;
  const d = currentDay();
  const n = todaySet().all.length;
  const passCnt = GAMES.filter(g => isPassed(g.type, d)).length;
  const s1 = listDone(d), s2 = studyDone(d), s3 = isDayDone(d);
  const step = (tab, num, label, done, lock, now) =>
    `<button class="step ${done ? "done" : ""} ${lock ? "lock" : ""} ${currentTab === tab ? "now" : ""}" onclick="go('${tab}')">
      <span class="step-num">${done ? "✓" : lock ? "🔒" : num}</span><span class="step-label">${label}</span>${now ? `<span class="step-cnt">${now}</span>` : ""}</button>`;
  el.innerHTML =
    step("list", "①", "단어장", s1, false, "") + '<span class="step-arrow">›</span>' +
    step("study", "②", "학습", s2, !s1, `${heardCount(d)}/${n}`) + '<span class="step-arrow">›</span>' +
    step("games", "③", "테스트", s3, !(s1 && s2), `PASS ${passCnt}/${GAMES.length}`);
}

// ---------- PASS / 하루 완료 ----------
const PASS_IMG = '<img class="pass-img" src="pass.svg" alt="PASS">';
function passOf(d) { return (passMap[settings.course] || {})[d] || {}; }
function isPassed(type, d) { return !!passOf(d == null ? currentDay() : d)[type]; }
function isDayDone(d) { const p = passOf(d); return GAMES.every(g => p[g.type]); }
function markPass(type, d) {
  const c = settings.course;
  if (!passMap[c]) passMap[c] = {};
  if (!passMap[c][d]) passMap[c][d] = {};
  const before = isDayDone(d);
  passMap[c][d][type] = true;
  const done = !before && isDayDone(d);  // 이번에 하루가 완료됐는지
  if (done) passMap[c][d].doneAt = todayStr();   // 완료한 날짜 기록
  save();
  return done;
}
// 오늘 날짜 "2026.11.30"
function todayStr() {
  const t = new Date();
  return t.getFullYear() + "." + String(t.getMonth() + 1).padStart(2, "0") + "." + String(t.getDate()).padStart(2, "0");
}
// "2026.11.30 Passed!" (날짜 기록이 없는 예전 완료는 "Passed!")
function passedText(d) {
  const at = passOf(d).doneAt;
  return (at ? at + " " : "") + "Passed!";
}
function resetPass() {
  if (!confirm("모든 과정의 학습 진행(단어장·오늘학습), 테스트 PASS, DAY 완료 기록을 지울까요?")) return;
  passMap = { E: {}, M: {}, H: {} };
  progMap = { E: {}, M: {}, H: {} };
  save();
  toast("완료내역을 초기화했어요");
  refresh();
}

// ---------- 단어 / seq ----------
const BY_ID = {};
Object.keys(WORD_DATA).forEach(c => WORD_DATA[c].forEach(w => { BY_ID[w.id] = w; }));
function findWord(id) { return BY_ID[id]; }

function seqOf(w) {
  const m = seqMap[w.id[0]];
  return (m && m[w.id] != null) ? m[w.id] : w.seq;
}

// 선택된 과정의 단어를 seq 순으로
let sortedCache = { key: "", list: [] };
function sortedWords() {
  const c = settings.course;
  const key = c + "|" + (seqMap[c] ? "r" + seqMap[c]._v : "d");
  if (sortedCache.key !== key) {
    sortedCache = { key, list: WORD_DATA[c].slice().sort((a, b) => seqOf(a) - seqOf(b)) };
  }
  return sortedCache.list;
}

function shuffleSeq() {
  const c = settings.course;
  const nums = shuffle(WORD_DATA[c].map((_, i) => i + 1));
  const m = { _v: Date.now() };
  WORD_DATA[c].forEach((w, i) => { m[w.id] = nums[i]; });
  seqMap[c] = m;
  days[c] = 1;
  save();
}
function resetSeq() {
  seqMap[settings.course] = null;
  days[settings.course] = 1;
  save();
}

// ---------- DAY 계산 ----------
function maxDay() { return Math.max(1, Math.ceil(sortedWords().length / settings.daily)); }

function newWordsOfDay(d) {
  const n = settings.daily;
  return sortedWords().slice((d - 1) * n, d * n);
}

// DAY d: 신출 = d일차 단어, 복습 = 이전 reviewDays일 동안의 신출 단어
function todaySet() {
  const d = currentDay();
  const fresh = newWordsOfDay(d).map(w => ({ w, type: "new" }));
  const review = [];
  for (let k = 1; k <= settings.reviewDays; k++) {
    if (d - k < 1) break;
    newWordsOfDay(d - k).forEach(w => review.push({ w, type: "rev", fromDay: d - k }));
  }
  return { fresh, review, all: fresh.concat(review) };
}

// 현재 DAY가 범위를 벗어나거나 오류면 1로 초기화
function currentDay() {
  const c = settings.course;
  let d = Number(days[c]);
  if (!Number.isInteger(d) || d < 1 || d > maxDay()) {
    d = 1; days[c] = 1; save();
  }
  return d;
}

function moveDay(delta) {
  const c = settings.course;
  const d = currentDay() + delta;
  if (d < 1 || d > maxDay()) return;
  days[c] = d;
  save();
  studyIdx = 0;
  refresh();
}

function updateDayNav() {
  const d = currentDay();
  const set = todaySet();
  document.getElementById("dayTitle").innerHTML = "DAY " + d + (isDayDone(d) ? PASS_IMG : "");
  const dp = document.getElementById("dayPass");
  if (dp) { dp.textContent = isDayDone(d) ? passedText(d) : ""; dp.classList.toggle("hidden", !isDayDone(d)); }
  document.getElementById("daySub").textContent =
    `신출 ${set.fresh.length} · 복습 ${set.review.length} · 총 ${set.all.length}개  (${d}/${maxDay()})`;
  const btns = document.querySelectorAll(".daynav .nav-btn");
  btns[0].disabled = d <= 1;
  btns[1].disabled = d >= maxDay();
  document.getElementById("courseLabel").textContent = COURSES[settings.course];
}

// ---------- 공통 ----------
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2000);
}
const $app = () => document.getElementById("app");

// ---------- 듣기 (TTS) ----------
let voices = [];
function loadVoices() {
  if (!("speechSynthesis" in window)) return;
  const all = speechSynthesis.getVoices();
  voices = all.filter(v => v.lang && v.lang.toLowerCase().startsWith("en"));
  if (currentTab === "settings") renderVoiceOptions();
}
if ("speechSynthesis" in window) {
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
}
let speakToken = 0;   // 새로 읽거나 멈추면 바뀜 → 이전 문장은 "끝까지 들음"으로 치지 않음
// onDone: 끝까지 읽었을 때 호출 (중간에 다른 소리로 끊기면 호출 안 함)
function speak(text, onDone) {
  if (!("speechSynthesis" in window)) {
    toast("이 브라우저는 음성 읽기를 지원하지 않아요");
    if (onDone) onDone();
    return;
  }
  const my = ++speakToken;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.rate = settings.rate;
  const v = voices.find(v => v.voiceURI === settings.voiceURI);
  if (v) { u.voice = v; u.lang = v.lang; }
  if (onDone) {
    // 예상 읽기 시간: 단어당 약 0.4초 (속도 반영)
    const est = ((String(text).split(/\s+/).length * 0.4 + 0.5) / settings.rate) * 1000;
    const t0 = Date.now();
    let fired = false;
    const done = () => { if (fired || my !== speakToken) return; fired = true; onDone(); };
    u.onend = () => { if (Date.now() - t0 >= est * 0.5) done(); };   // 너무 빨리 끝난 건(취소 등) 인정 안 함
    setTimeout(done, est + 2500);                                     // 일부 휴대폰은 onend가 안 오므로 보조 타이머
  }
  speechSynthesis.speak(u);
}
function stopSpeak() { speakToken++; if ("speechSynthesis" in window) speechSynthesis.cancel(); }
function stopMic() { if (recog) { try { recog.abort(); } catch (e) {} recog = null; } }
function speakId(id, field) { const w = findWord(id); if (w) speak(w[field || "word"]); }
// 자동 읽기 (설정에서 끈 경우 읽지 않음)
function autoSpeak(text, delay) {
  if (!settings.autoRead) return;
  const tk = speakToken;   // 그 사이 다른 소리를 재생했거나 화면을 넘겼으면 읽지 않음 (예문 듣기를 끊지 않도록)
  setTimeout(() => { if (tk === speakToken) speak(text); }, delay || 0);
}

// ---------- 효과음 (파일 없이 Web Audio로 생성) ----------
let audioCtx = null;
function tone(freq, start, dur, type, vol) {
  const ctx = audioCtx;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  const t = ctx.currentTime + start;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(ctx.destination);
  o.start(t); o.stop(t + dur + 0.05);
}
function sweep(f1, f2, start, dur, type, vol) {
  const ctx = audioCtx, o = ctx.createOscillator(), g = ctx.createGain();
  const t = ctx.currentTime + start;
  o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.05);
}
function noise(start, dur, vol) {
  const ctx = audioCtx, len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  f.type = "lowpass"; f.frequency.value = 1400; g.gain.value = vol;
  src.buffer = buf; src.connect(f); f.connect(g); g.connect(ctx.destination);
  src.start(ctx.currentTime + start);
}
function playSound(kind) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    if (kind === "ok") {          // 띵동: 높은음 → 낮은음
      tone(1318.5, 0, 0.45, "sine", 0.35);
      tone(1046.5, 0.22, 0.7, "sine", 0.35);
    } else if (kind === "jump") { // 뿅: 올라가는 소리
      sweep(320, 760, 0, 0.16, "triangle", 0.25);
    } else if (kind === "splash") { // 풍덩: 낮은 소리 + 물 튀는 잡음
      sweep(220, 60, 0, 0.35, "sine", 0.4);
      noise(0.02, 0.7, 0.35);
    } else if (kind === "fanfare") {
      [523.3, 659.3, 784, 1046.5].forEach((f, i) => tone(f, i * 0.13, 0.35, "triangle", 0.25));
      tone(1046.5, 0.55, 0.8, "sine", 0.25);
    } else {                      // 땡: 낮고 탁한 부저음
      tone(196, 0, 0.55, "square", 0.18);
      tone(207.7, 0, 0.55, "square", 0.12);
    }
  } catch (e) {}
}

// ---------- 내 단어장 ----------
function isMine(id) { return myWords.includes(id); }
function toggleMine(id) {
  if (isMine(id)) {
    myWords = myWords.filter(x => x !== id);
    toast("내 단어장에서 뺐어요");
  } else {
    const w = findWord(id);
    const dup = myWords.map(findWord).find(m => m && m.word.toLowerCase() === w.word.toLowerCase());
    if (dup) { toast(`이미 등록된 단어예요 (${dup.id})`); return; }
    myWords.push(id);
    toast("내 단어장에 넣었어요 ⭐");
  }
  save();
  // 화면 전체를 다시 그리지 않고 별 표시만 갱신 (게임/카드 진행 유지)
  document.querySelectorAll(`[data-star="${id}"]`).forEach(b => b.classList.toggle("on", isMine(id)));
  if (currentTab === "mine" && !G_active()) refresh(true);
}
function G_active() { return G !== null; }

// ---------- 화면 이동 ----------
function go(tab) {
  // 오늘 테스트를 하다가 중간에 나가면: 이미 ❤️를 잃었으면 실패로 셈 (빠져나가기 방지)
  if (G && G.official && !G.finished && G.lives < ICE_LIVES) {
    G.finished = true;
    const locked = recordFail(G.type, G.day);
    toast(locked ? `테스트를 ${settings.failLimit}번 실패했어요. 오늘학습부터 다시 해요` : "❤️를 잃은 채로 나가서 실패로 기록했어요");
    if (locked) tab = "study";
  }
  stopSpeak();
  stopMic();
  currentTab = tab;
  G = null;
  document.querySelectorAll(".bottomnav button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  window.scrollTo(0, 0);
  refresh();
}
function refresh(keepScroll) {
  const y = window.scrollY;
  const showNav = ["list", "study", "games"].includes(currentTab);
  document.getElementById("dayNav").classList.toggle("hidden", !showNav);
  updateDayNav();
  updateStepBar();
  if (currentTab === "list") renderList();
  else if (currentTab === "study") renderStudy();
  else if (currentTab === "games") renderGames();
  else if (currentTab === "calendar") renderCalendar();
  else if (currentTab === "mine") renderMine();
  else if (currentTab === "settings") renderSettings();
  if (keepScroll) window.scrollTo(0, y);
}

// ---------- 캘린더 (v1.5) ----------
// 하루 테스트 4개를 모두 PASS한 날(doneAt)에 ❤️ 표시. 모든 과정 기록을 함께 봄
let calMonth = null;   // 보고 있는 달의 1일 (Date)
function dateKey(t) {
  return t.getFullYear() + "." + String(t.getMonth() + 1).padStart(2, "0") + "." + String(t.getDate()).padStart(2, "0");
}
// { "2026.11.30": ["초등 DAY 3", "중등 DAY 1"], ... }
function passDates() {
  const map = {};
  for (const c of Object.keys(passMap)) {
    for (const [d, p] of Object.entries(passMap[c] || {})) {
      if (!p.doneAt) continue;
      (map[p.doneAt] = map[p.doneAt] || []).push(COURSES[c] + " DAY " + d);
    }
  }
  return map;
}
// 현재 연속(오늘 또는 어제까지 이어진 날 수)과 최장 연속
function streakInfo(map) {
  const has = t => !!map[dateKey(t)];
  const t = new Date(); t.setHours(12, 0, 0, 0);
  if (!has(t)) t.setDate(t.getDate() - 1);      // 오늘 아직 안 했으면 어제부터 셈
  let cur = 0;
  while (has(t)) { cur++; t.setDate(t.getDate() - 1); }
  const days = Object.keys(map).map(k => { const [y, m, d] = k.split(".").map(Number); return Date.UTC(y, m - 1, d) / 86400000; }).sort((a, b) => a - b);
  let best = 0, run = 0;
  days.forEach((v, i) => { run = i > 0 && v === days[i - 1] + 1 ? run + 1 : 1; best = Math.max(best, run); });
  return { cur, best, total: days.length };
}
function moveMonth(n) {
  calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + n, 1);
  renderCalendar();
}
function showPassDay(key) {
  const list = passDates()[key];
  toast(list ? key + " · " + list.join(", ") : key + " · 완료 기록 없음");
}
function renderCalendar() {
  const now = new Date();
  if (!calMonth) calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  const map = passDates();
  const st = streakInfo(map);
  const first = new Date(y, m, 1).getDay();          // 1일의 요일 (0=일)
  const last = new Date(y, m + 1, 0).getDate();
  const todayKey = dateKey(now);
  let monthCount = 0, cells = "";
  for (let i = 0; i < first; i++) cells += `<div class="cal-cell empty"></div>`;
  for (let d = 1; d <= last; d++) {
    const t = new Date(y, m, d);
    const key = dateKey(t);
    const done = !!map[key];
    if (done) monthCount++;
    const cls = ["cal-cell", done ? "done" : "", key === todayKey ? "today" : "", t.getDay() === 0 ? "sun" : t.getDay() === 6 ? "sat" : ""].join(" ");
    cells += `<div class="${cls}" onclick="showPassDay('${key}')"><div class="cal-d">${d}</div><div class="cal-h">${done ? "❤️" : ""}</div></div>`;
  }
  $app().innerHTML = `
    <div class="card">
      <div class="cal-stats">
        <div><b>${st.cur}</b><span>현재 연속</span></div>
        <div><b>${st.best}</b><span>최장 연속</span></div>
        <div><b>${st.total}</b><span>전체 완료</span></div>
      </div>
    </div>
    <div class="card">
      <div class="cal-head">
        <button class="nav-btn" onclick="moveMonth(-1)">◀</button>
        <div class="cal-title">${y}년 ${m + 1}월 <span class="sub">· ❤️ ${monthCount}일</span></div>
        <button class="nav-btn" onclick="moveMonth(1)">▶</button>
      </div>
      <div class="cal-grid cal-week">${["일", "월", "화", "수", "목", "금", "토"].map(w => `<div>${w}</div>`).join("")}</div>
      <div class="cal-grid">${cells}</div>
      ${(y !== now.getFullYear() || m !== now.getMonth()) ? `<button class="btn gray" style="margin-top:12px" onclick="calMonth=null;renderCalendar()">이번 달로</button>` : ""}
    </div>
    <div class="help">하루 테스트 4개를 모두 PASS한 날에 ❤️가 표시돼요. 날짜를 누르면 완료한 DAY를 볼 수 있어요.</div>`;
}

// ---------- 단어 한 줄 ----------
function wordRow(w, type) {
  const tag = type === "new" ? '<span class="tag new">신출</span>' : type === "rev" ? '<span class="tag rev">복습</span>' : "";
  return `
    <div class="word-item">
      <div class="txt" onclick="showDetail('${w.id}')">
        <div class="w">${esc(w.word)}${tag}</div>
        <div class="m">${esc(w.meaning)}</div>
      </div>
      <button class="icon-btn" onclick="speakId('${w.id}')">🔊</button>
      <button class="star ${isMine(w.id) ? "on" : ""}" data-star="${w.id}" onclick="toggleMine('${w.id}')">★</button>
    </div>`;
}

// ---------- 오늘 단어장 ----------
function renderList() {
  const set = todaySet();
  $app().innerHTML = `
    <div class="section-title">🆕 신출 단어 ${set.fresh.length}개</div>
    ${set.fresh.map(x => wordRow(x.w, "new")).join("") || '<div class="empty">신출 단어가 없어요</div>'}
    ${settings.reviewDays > 0 ? `
      <div class="section-title">🔁 복습 단어 ${set.review.length}개</div>
      ${set.review.map(x => wordRow(x.w, "rev")).join("") || '<div class="empty">복습할 단어가 아직 없어요 (DAY 1)</div>'}` : ""}
    <div class="list-end" id="listEnd">
      ${listDone() ? `<div class="sub" style="margin-bottom:8px">✓ 오늘단어장 완료</div>
        <button class="btn" onclick="go('study')">② 오늘학습으로 ▶</button>`
      : `<div class="sub" id="listHint">맨 아래까지 내려오면 완료 버튼이 나와요 👇</div>
        <button class="btn hidden" id="listDoneBtn" onclick="finishList()">✓ 단어장 완료 → 오늘학습</button>`}
    </div>
  `;
  setTimeout(checkListEnd, 50);   // 목록이 짧아 스크롤이 없으면 바로 버튼 표시
}
// 맨 아래까지 스크롤했는지 확인해서 완료 버튼 표시
function checkListEnd() {
  if (currentTab !== "list") return;
  const btn = document.getElementById("listDoneBtn");
  if (!btn || !btn.classList.contains("hidden")) return;
  const end = document.getElementById("listEnd");
  if (end && end.getBoundingClientRect().top < window.innerHeight - 40) {
    btn.classList.remove("hidden");
    const h = document.getElementById("listHint");
    if (h) h.remove();
  }
}
window.addEventListener("scroll", checkListEnd, { passive: true });
window.addEventListener("resize", () => setTimeout(checkListEnd, 100));   // 화면을 돌려 스크롤이 없어진 경우에도 확인
function finishList() {
  progOf().list = true;
  save();
  toast("단어장 완료! 이제 오늘학습을 해요 🃏");
  studyIdx = 0;
  go("study");
}

// ---------- 오늘 학습 (카드) ----------
let studyIdx = 0;
let hideMeaning = false;

function renderStudy() {
  const list = todaySet().all;
  if (!list.length) { $app().innerHTML = '<div class="empty">학습할 단어가 없어요</div>'; return; }
  if (!listDone()) {
    $app().innerHTML = `
      <div class="card center lock-card">
        <div class="big-emoji">🔒</div>
        <div style="font-weight:800;font-size:17px">먼저 오늘단어장을 끝내요</div>
        <div class="sub" style="margin:6px 0 14px">단어장 맨 아래의 [단어장 완료] 버튼을 누르면 열려요</div>
        <button class="btn" onclick="go('list')">① 오늘단어장으로</button>
      </div>`;
    return;
  }
  if (studyIdx >= list.length) studyIdx = list.length - 1;
  if (studyIdx < 0) studyIdx = 0;
  const { w, type } = list[studyIdx];
  const pct = ((studyIdx + 1) / list.length) * 100;

  const p = progOf();
  $app().innerHTML = `
    ${p.relearn ? `<div class="fail-box locked" style="margin-bottom:10px">🔒 테스트를 ${settings.failLimit}번 실패해서 오늘학습을 처음부터 다시 해요</div>` : ""}
    <div class="row" style="justify-content:space-between;margin-bottom:8px">
      <span class="sub">${studyIdx + 1} / ${list.length} · <span id="heardCnt">학습 완료 ${heardCount()}/${list.length}</span></span>
      <button class="chip ${hideMeaning ? "on" : ""}" onclick="hideMeaning=!hideMeaning; renderStudy()">🙈 뜻 가리기</button>
    </div>
    <div class="progress-bar"><div style="width:${pct}%"></div></div>

    <div class="card study-card ${hideMeaning ? "hide-meaning" : ""}" id="studyCard">
      <div class="card-top">
        <span class="tag ${type === "new" ? "new" : "rev"}" style="margin:0">${type === "new" ? "신출" : "복습"}</span>
        <span class="heard-mark" id="heardMark"></span>
        <button class="star ${isMine(w.id) ? "on" : ""}" data-star="${w.id}" onclick="toggleMine('${w.id}')">★</button>
      </div>
      <div class="word-title">${esc(w.word)}</div>
      <div class="center sub">${esc(w.phonetic)}</div>
      <div class="pos">${esc(w.pos)}</div>
      <div class="center"><button class="icon-btn" style="margin-top:8px" onclick="speakId('${w.id}')">🔊</button></div>
      <div class="meaning" onclick="revealCard()">${esc(w.meaning)}</div>
      <div class="example">
        <div class="row"><div class="en" style="flex:1">${esc(w.example)}</div>
          <button class="icon-btn ex-btn" id="exBtn" onclick="listenExample('${w.id}')">🔊</button></div>
        <div class="ko" onclick="revealCard()">${esc(w.example_ko)}</div>
        <div class="speak-row">
          <button class="mic-btn" id="micBtn" onclick="toggleMic('${w.id}')">🎤 따라 말하기</button>
          <div class="speak-result" id="speakResult">${spokenHtml(w.id)}</div>
        </div>
      </div>
    </div>
    <div id="studyDoneBox"></div>

    <div class="grid2">
      <button class="btn gray" onclick="studyMove(-1)" ${studyIdx === 0 ? "disabled" : ""}>◀ 이전 카드</button>
      <button class="btn" onclick="studyMove(1)">${studyIdx === list.length - 1 ? "처음으로 ↺" : "다음 카드 ▶"}</button>
    </div>
  `;
  updateStudyMarks();
  autoSpeak(w.word, 250);
}
// 예문 듣기: 끝까지 들으면 이 단어 학습 완료
function listenExample(id) {
  const w = findWord(id);
  if (!w) return;
  stopMic();
  const btn = document.getElementById("exBtn");
  if (btn) btn.classList.add("playing");
  const d = currentDay();
  speak(w.example, () => {
    const b = document.getElementById("exBtn");
    if (b) b.classList.remove("playing");
    if (settings.listenComplete) markHeard(id, d);   // 설정에서 체크한 경우만 듣기로 학습완료
  });
}
// ---------- 따라 말하기 (음성 인식) ----------
// 예문을 말하면 인식된 문장과 예문의 유사도(%)를 보여주고, 70% 이상이면 그 단어 학습 완료
const SPEAK_PASS = 70;
let recog = null;          // 진행 중인 음성 인식
function speechRecognitionClass() { return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
function normSentence(t) { return String(t || "").toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim(); }
// 편집거리 (배열 또는 문자열)
function editDistance(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
// 유사도(0~100) = (글자 단위 유사도 + 단어 단위 유사도) / 2
// 글자 단위만 쓰면 pencil → pen 처럼 단어가 틀려도 점수가 높게 나와서 단어 단위를 함께 봄
function similarity(a, b) {
  a = normSentence(a); b = normSentence(b);
  if (!a && !b) return 100;
  if (!a || !b) return 0;
  const charSim = 1 - editDistance(a, b) / Math.max(a.length, b.length);
  const wa = a.split(" "), wb = b.split(" ");
  const wordSim = 1 - editDistance(wa, wb) / Math.max(wa.length, wb.length);
  return Math.max(0, Math.round(((charSim + wordSim) / 2) * 100));
}
// 카드의 핵심 단어(예문 속 형태)를 말했는지
function keyWordOf(w) { const b = blankOf(w); return b ? normSentence(b.answer) : ""; }
// ---------- 말하기 판정 보정 (v1.8.1) ----------
// 음성 인식이 발음은 맞는데 다르게 적는 경우를 바로잡음: 숫자(10=ten), 발음이 같은 단어(see=sea), 철자가 거의 같은 단어
const SAME_SOUND = `add=ad be=bee buy=by=bye dialogue=dialog die=dye do=due=dew eye=i flower=flour for=four=fore in=inn know=no
  mail=male meat=meet or=oar=ore right=write sale=sail sea=see sell=cell so=sew=sow some=sum son=sun tail=tale to=too=two
  wait=weight way=weigh wear=where=ware weather=whether week=weak fair=fare fairy=ferry flea=flee hole=whole peace=piece
  principal=principle roll=role root=route sight=site=cite sore=soar stair=stare steal=steel toe=tow ate=eight one=won
  hour=our hear=here their=there=they're your=you're its=it's whose=who's new=knew night=knight red=read blue=blew
  bear=bare break=brake pair=pear=pare plane=plain rain=reign=rein road=rode=rowed rose=rows sent=cent=scent threw=through
  waste=waist which=witch would=wood allowed=aloud ant=aunt ball=bawl base=bass beach=beech been=bin berry=bury board=bored
  ceiling=sealing cereal=serial check=cheque=czech clothes=close coarse=course cue=queue dear=deer fourth=forth great=grate
  guest=guessed hair=hare hall=haul heal=heel he'll=heel hi=high him=hymn idle=idol lead=led lesson=lessen loan=lone made=maid
  main=mane missed=mist morning=mourning muscle=mussel none=nun past=passed patience=patients pause=paws pole=poll pour=poor=pore
  pray=prey present=presents presence=presents prince=prints profit=prophet rap=wrap raise=rays seam=seem scene=seen side=sighed
  sole=soul stake=steak stationary=stationery straight=strait suite=sweet sweet=suite team=teem throne=thrown tide=tied vain=vein
  war=wore warn=worn wine=whine wrote=rote yolk=yoke bow=bough capital=capitol complement=compliment council=counsel
  gray=grey tire=tyre meter=metre liter=litre ok=okay mr=mister dr=doctor tv=television cannot=can't pajamas=pyjamas
  color=colour center=centre theater=theatre program=programme`;
const SOUND_PAIRS = new Set();
SAME_SOUND.split(/\s+/).forEach(g => { const a = g.split("="); a.forEach(x => a.forEach(y => SOUND_PAIRS.add(x + "=" + y))); });
const NUM_1 = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const NUM_10 = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const ORD = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
function numWords(n) {
  if (n < 20) return NUM_1[n];
  if (n < 100) return NUM_10[Math.floor(n / 10)] + (n % 10 ? " " + NUM_1[n % 10] : "");
  if (n < 1000) return NUM_1[Math.floor(n / 100)] + " hundred" + (n % 100 ? " " + numWords(n % 100) : "");
  if (n < 1000000 && n % 1000 === 0) return numWords(n / 1000) + " thousand";
  if (n % 1000000 === 0 && n < 1e9) return numWords(n / 1000000) + " million";
  return String(n);
}
// 숫자를 영어 단어로: 10 → ten, 3rd → third, $5 → five dollars, 7:00 → seven o'clock
function speakNorm(t, clock) {
  t = String(t || "").replace(/(\d),(?=\d{3})/g, "$1").replace(/\$(\d+)/g, "$1 dollars").replace(/(\d)%/g, "$1 percent");
  t = t.replace(/\b(\d{1,2}):00\b/g, clock ? "$1 o'clock" : "$1");
  t = t.replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi, (_, n) => {
    const a = numWords(Number(n)).split(" "), last = a.pop();
    return [...a, ORD[last] || last.replace(/y$/, "ie") + "th"].join(" ");
  });
  return normSentence(t.replace(/\b\d{1,9}\b/g, n => numWords(Number(n))));
}
let vocabSet = null;
function isVocab(x) {
  if (!vocabSet) vocabSet = new Set(Object.values(BY_ID).map(w => w.word.toLowerCase()));
  return vocabSet.has(x);
}
// 핵심 단어를 비슷하게 잘못 적은 것인지: 5글자 이상 1자, 8글자 이상 2자까지. 다른 영어 단어(horse ↔ house)면 인정 안 함
function nearWord(heard, k, w) {
  const base = w.word.toLowerCase();
  if (heard === base || heard === k + "s" || heard + "s" === k) return true;     // 어미(s, ed 등)만 다르게 인식
  if (k.length < 5 || isVocab(heard) || isVocab(heard.replace(/(s|es|ed|ing)$/, ""))) return false;
  return editDistance(heard, k) <= (k.length >= 8 ? 2 : 1);
}
// 인식된 문장을 예문에 맞춰 보정. 예문의 다른 자리에 이미 쓰인 단어는 건드리지 않음 (to가 있다고 two를 말한 것으로 보지 않도록)
// → { pct 유사도, key 핵심 단어를 말했는지 }
function judgeSpeech(text, w) {
  const clock = /o'clock/i.test(normSentence(w.example));
  const goal = speakNorm(w.example, clock), k = speakNorm(keyWordOf(w), clock);
  const heard = speakNorm(text, clock).split(" ").filter(Boolean);
  const need = goal.split(" ");
  const free = heard.map(() => true);
  const miss = need.filter(x => { const i = heard.findIndex((h, j) => free[j] && h === x); if (i >= 0) free[i] = false; return i < 0; });
  const fix = (x, same) => { const i = heard.findIndex((h, j) => free[j] && same(h)); if (i >= 0) { heard[i] = x; free[i] = false; } return i >= 0; };
  const keys = k.split(" ");
  miss.forEach(x => {
    if (fix(x, h => SOUND_PAIRS.has(h + "=" + x))) return;
    if (keys.length === 1 && x === k && fix(x, h => nearWord(h, k, w))) return;
    // 붙여 쓰기·띄어쓰기만 다른 경우 (ice cream = icecream, every day = everyday)
    for (let i = 0; i + 1 < heard.length; i++) if (free[i] && free[i + 1] && heard[i] + heard[i + 1] === x) {
      heard.splice(i, 2, x); free.splice(i, 2, false); return;
    }
  });
  let said = " " + heard.join(" ") + " ";
  if (keys.length > 1 && !said.includes(" " + k + " ")) said = said.replace(" " + keys.join("") + " ", " " + k + " ");
  // 핵심 단어가 예문에 여러 번 나올 수 있어 한 번 이상 들리면 인정
  return { pct: similarity(said, goal), key: !k || said.includes(" " + k + " ") || said.includes(" " + k + "'s ") };   // 소유격(minister's)도 인정
}
// 이 카드의 최고 기록
function spokenHtml(id) {
  const best = (progOf().spoken || {})[id];
  if (best == null) return `<span class="sub">예문을 소리 내어 말해 봐요 (${SPEAK_PASS}% 이상 + 핵심 단어면 완료)</span>`;
  return `<span class="sub">최고 기록</span> <b class="${best >= SPEAK_PASS ? "good" : "low"}">${best}%</b>`;
}
function toggleMic(id) {
  if (recog) { recog.stop(); return; }           // 다시 누르면 멈춤
  const SR = speechRecognitionClass();
  if (!SR) { toast("이 브라우저는 음성 인식을 지원하지 않아요 (크롬 권장)"); return; }
  const w = findWord(id);
  if (!w) return;
  stopSpeak();
  const d = currentDay();
  const r = new SR();
  r.lang = "en-US";
  r.interimResults = false;
  r.maxAlternatives = 3;
  recog = r;
  let got = false;
  const btn = document.getElementById("micBtn");
  if (btn) { btn.classList.add("on"); btn.textContent = "🎙️ 듣고 있어요… (누르면 멈춤)"; }
  r.onresult = e => {
    got = true;
    const alts = Array.from(e.results[0] || []);
    // 인식 후보 중 가장 비슷한 것으로 판정
    let best = { text: "", pct: 0, key: false };
    alts.forEach(a => {
      const { pct, key } = judgeSpeech(a.transcript, w);
      if ((key && !best.key) || (key === best.key && pct >= best.pct)) best = { text: a.transcript, pct, key };
    });
    showSpeakResult(w, best, d);
  };
  r.onerror = e => {
    const msg = e.error === "not-allowed" || e.error === "service-not-allowed" ? "마이크 사용을 허용해 주세요 🎤"
      : e.error === "no-speech" ? "소리가 안 들렸어요. 다시 말해 봐요"
      : e.error === "network" ? "인터넷 연결이 필요해요"
      : "음성 인식이 안 됐어요. 다시 해 봐요";
    toast(msg);
  };
  r.onend = () => {
    recog = null;
    const b = document.getElementById("micBtn");
    if (b) { b.classList.remove("on"); b.textContent = "🎤 따라 말하기"; }
    if (!got) return;
  };
  try { r.start(); } catch (e) { recog = null; toast("음성 인식을 시작하지 못했어요"); }
}
function showSpeakResult(w, best, d) {
  const p = progOf(d);
  if (!p.spoken) p.spoken = {};
  const prevBest = p.spoken[w.id];
  if (best.key && (prevBest == null || best.pct > prevBest)) p.spoken[w.id] = best.pct;   // 핵심 단어를 말한 기록만 최고 기록으로
  save();
  const ok = best.pct >= SPEAK_PASS && best.key;   // 70% 이상 + 핵심 단어를 말해야 완료
  const box = document.getElementById("speakResult");
  if (box && currentTab === "study" && todaySet().all[studyIdx] && todaySet().all[studyIdx].w.id === w.id) {
    box.innerHTML = `
      <div class="speak-pct ${ok ? "good" : "low"}">${best.pct}% ${ok ? "✓" : ""}</div>
      <div class="sub">인식: "${esc(best.text)}"</div>
      <div class="sub">${ok ? "잘했어요! 학습 완료 🎉"
        : !best.key && best.pct >= SPEAK_PASS ? `유사도 ${SPEAK_PASS}%는 통과 👍 핵심 단어 <b>${esc(keyWordOf(w))}</b>만 또박또박 다시 말해 봐요`
        : !best.key ? `핵심 단어 <b>${esc(keyWordOf(w))}</b>가 안 들렸어요 · 다시 해 봐요`
        : `${SPEAK_PASS}% 이상이면 완료 · 다시 해 봐요`}</div>`;
  }
  // 효과음 없음 (말하기 연습을 방해하지 않도록 결과는 화면으로만 표시)
  if (ok) markHeard(w.id, d);
}

// 카드의 ✓ 표시, 들은 개수, 완료 안내 갱신
function updateStudyMarks() {
  const list = todaySet().all;
  const cur = list[studyIdx];
  if (!cur) return;
  const heard = progOf().heard.includes(cur.w.id);
  const m = document.getElementById("heardMark");
  if (m) { m.textContent = heard ? "✓ 학습 완료" : settings.listenComplete ? "🔊 끝까지 듣기 또는 🎤 말하기" : "🎤 따라 말하기로 완료"; m.classList.toggle("on", heard); }
  const btn = document.getElementById("exBtn");
  if (btn) btn.classList.toggle("need", !heard && settings.listenComplete);
  const mic = document.getElementById("micBtn");
  if (mic) mic.classList.toggle("need", !heard && !settings.listenComplete);
  const c = document.getElementById("heardCnt");
  if (c) c.textContent = `학습 완료 ${heardCount()}/${list.length}`;
  const box = document.getElementById("studyDoneBox");
  if (box) box.innerHTML = studyDone()
    ? `<button class="btn" style="margin-top:10px" onclick="go('games')">③ 테스트 하러 가기 ▶</button>`
    : "";
}
function revealCard() { const c = document.getElementById("studyCard"); if (c) c.classList.remove("hide-meaning"); }
function studyMove(delta) {
  stopSpeak();
  stopMic();
  const len = todaySet().all.length;
  studyIdx += delta;
  if (studyIdx >= len) studyIdx = 0;
  renderStudy();
}

// ---------- 내 단어장 ----------
function renderMine() {
  const list = myWords.map(findWord).filter(Boolean);
  $app().innerHTML = `
    <h2>⭐ 내 단어장 <span class="sub">${list.length}개</span></h2>
    ${list.length ? list.map(w => wordRow(w)).join("") : '<div class="empty">오늘단어장이나 학습 카드에서 ★을 누르면 여기에 모여요</div>'}
    ${list.length >= 4 ? `<div class="section-title">내 단어로 테스트하기</div>
      <div class="grid2">${GAMES.map(g => `<button class="btn gray" onclick="startGame('${g.type}', 'mine')">${g.icon} ${g.title}</button>`).join("")}</div>` : ""}
  `;
}

// ---------- 상세 ----------
function showDetail(id) {
  const w = findWord(id);
  if (!w) return;
  document.getElementById("modalBox").innerHTML = `
    <div class="row" style="justify-content:space-between">
      <button class="star ${isMine(w.id) ? "on" : ""}" data-star="${w.id}" onclick="toggleMine('${w.id}')">★</button>
      <span class="sub">${esc(w.id)} · seq ${seqOf(w)}</span>
      <button class="btn small gray" onclick="closeModal()">닫기 ✕</button>
    </div>
    <div class="word-title" style="margin-top:10px">${esc(w.word)} <button class="icon-btn" onclick="speakId('${w.id}')">🔊</button></div>
    <div class="center sub">${esc(w.phonetic)} · ${esc(w.pos)}</div>
    <div class="center" style="font-size:20px;font-weight:800;margin:10px 0">${esc(w.meaning)}</div>
    <div class="example">
      <div class="row"><div class="en" style="flex:1">${esc(w.example)}</div>
        <button class="icon-btn" onclick="speakId('${w.id}', 'example')">🔊</button></div>
      <div class="ko">${esc(w.example_ko)}</div>
    </div>`;
  document.getElementById("modal").classList.remove("hidden");
}
function closeModal() { document.getElementById("modal").classList.add("hidden"); }

// ---------- 설정 ----------
function renderSettings() {
  $app().innerHTML = `
    <h2>⚙️ 설정</h2>
    <div class="card">
      <div class="set-item">
        <label>학습 선택</label>
        <select id="s_course" onchange="changeCourse(this.value)">
          ${Object.keys(COURSES).map(c => `<option value="${c}" ${settings.course === c ? "selected" : ""}>${COURSES[c]}</option>`).join("")}
        </select>
        <div class="help">과정마다 DAY와 학습 순서를 따로 기억해요. (현재 DAY ${currentDay()})</div>
      </div>

      <div class="set-item">
        <label>랜덤 섞기</label>
        <div class="grid2">
          <button class="btn orange" onclick="doShuffle()">🔀 랜덤 섞기</button>
          <button class="btn gray" onclick="doResetSeq()">↩ 원래 순서</button>
        </div>
        <div class="help">${COURSES[settings.course]} 단어의 학습 순서를 바꾸고 DAY 1부터 시작해요. 현재: ${seqMap[settings.course] ? "랜덤 순서" : "기본 순서"}</div>
      </div>
    </div>

    <div class="card">
      <div class="set-item">
        <label>하루 신출단어 (개)</label>
        <input id="s_daily" type="number" inputmode="numeric" min="1" step="1" value="${settings.daily}">
        <div class="err" id="e_daily"></div>
      </div>
      <div class="set-item">
        <label>복습 일수 (일)</label>
        <input id="s_review" type="number" inputmode="numeric" min="0" step="1" value="${settings.reviewDays}">
        <div class="help">0이면 복습 없이 신출만 공부해요.</div>
        <div class="err" id="e_review"></div>
      </div>
      <button class="btn" onclick="saveStudySettings()">저장하기</button>
    </div>

    <div class="card">
      <div class="set-item">
        <label>영어단어 자동읽기</label>
        <select id="s_auto" onchange="settings.autoRead=(this.value==='Y'); save(); toast('자동읽기 ' + (settings.autoRead ? '켬' : '끔'))">
          <option value="Y" ${settings.autoRead ? "selected" : ""}>예 (카드·게임에서 자동으로 읽어줘요)</option>
          <option value="N" ${!settings.autoRead ? "selected" : ""}>아니오 (🔊 버튼을 누를 때만)</option>
        </select>
      </div>
      <div class="set-item">
        <label>목소리</label>
        <select id="s_voice" onchange="settings.voiceURI=this.value; save()"></select>
      </div>
      <div class="set-item">
        <label>속도 <span id="rateVal">${settings.rate.toFixed(1)}</span>배</label>
        <input id="s_rate" type="range" min="0.5" max="1.5" step="0.1" value="${settings.rate}"
          oninput="settings.rate=Number(this.value); document.getElementById('rateVal').textContent=settings.rate.toFixed(1)"
          onchange="save()">
      </div>
      <button class="btn gray" onclick="speak('Hello! Nice to meet you. Let\\'s study English together.')">🔊 들어보기</button>
    </div>

    <div class="card">
      <div class="set-item">
        <label class="check-label">
          <input type="checkbox" ${settings.listenComplete ? "checked" : ""}
            onchange="settings.listenComplete=this.checked; save(); toast(this.checked ? '예문을 끝까지 들어도 학습완료돼요 🔊' : '마이크 따라 말하기로만 학습완료돼요 🎤')">
          오늘학습 문장 스피커 학습완료
        </label>
        <div class="help">체크: 예문 🔊를 끝까지 듣거나 🎤 따라 말하기(${SPEAK_PASS}% 이상)로 학습완료<br>해제: 🎤 따라 말하기로만 학습완료</div>
      </div>
      <div class="set-item">
        <label>점프점프 아이스 보기 수</label>
        <select onchange="settings.iceChoices=Number(this.value); save(); toast('저장했어요 ✅')">
          ${[4, 6].map(n => `<option value="${n}" ${settings.iceChoices === n ? "selected" : ""}>${n}개</option>`).join("")}
        </select>
      </div>
      <div class="set-item">
        <label>예문 빈칸 채우기 힌트 횟수</label>
        <select onchange="settings.hints=Number(this.value); save(); toast('저장했어요 ✅')">
          ${[0, 1, 2, 3, 4, 5].map(n => `<option value="${n}" ${settings.hints === n ? "selected" : ""}>${n}번</option>`).join("")}
        </select>
        <div class="help">한글 해석은 가려지고, 테스트 1회에 이 횟수만큼 힌트로 볼 수 있어요</div>
      </div>
      <div class="set-item">
        <label>테스트 실패 허용 횟수</label>
        <select onchange="settings.failLimit=Number(this.value); save(); toast('저장했어요 ✅')">
          ${[2, 3, 4].map(n => `<option value="${n}" ${settings.failLimit === n ? "selected" : ""}>${n}번</option>`).join("")}
        </select>
        <div class="help">그 DAY의 테스트 4개 실패를 합쳐 이 횟수가 되면 테스트가 잠기고 오늘학습부터 다시 해요</div>
      </div>
    </div>

    <div class="card">
      <div class="set-item">
        <label>완료내역 초기화</label>
        <button class="btn orange" onclick="resetPass()">🗑 완료내역 초기화</button>
        <div class="help">학습 진행(단어장·오늘학습), 테스트 PASS·실패, DAY 완료 표시를 모두 지워요. (단어 순서·DAY·내 단어장은 그대로)</div>
      </div>
    </div>
    <div class="center sub" style="padding:4px 0 10px">하루영어 ver ${APP_VERSION}</div>
  `;
  renderVoiceOptions();
}

function renderVoiceOptions() {
  const sel = document.getElementById("s_voice");
  if (!sel) return;
  sel.innerHTML = `<option value="">기본 목소리</option>` +
    voices.map(v => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === settings.voiceURI ? "selected" : ""}>${esc(v.name)} (${esc(v.lang)})</option>`).join("");
}

function changeCourse(c) {
  settings.course = c;
  studyIdx = 0;
  save();
  toast(COURSES[c] + "로 바꿨어요");
  refresh();
}

function doShuffle() {
  if (!confirm(COURSES[settings.course] + " 단어 순서를 랜덤으로 섞을까요?\nDAY 1부터 다시 시작해요.")) return;
  shuffleSeq();
  studyIdx = 0;
  toast("순서를 섞었어요 🔀 DAY 1부터 시작!");
  refresh();
}
function doResetSeq() {
  if (!confirm("원래 순서(id 순)로 되돌릴까요?\nDAY 1부터 다시 시작해요.")) return;
  resetSeq();
  studyIdx = 0;
  toast("원래 순서로 되돌렸어요");
  refresh();
}

function saveStudySettings() {
  const dRaw = document.getElementById("s_daily").value.trim();
  const rRaw = document.getElementById("s_review").value.trim();
  const daily = Number(dRaw), review = Number(rRaw);
  document.getElementById("e_daily").textContent = "";
  document.getElementById("e_review").textContent = "";
  let ok = true;
  if (dRaw === "" || !Number.isInteger(daily) || daily <= 0) {
    document.getElementById("e_daily").textContent = "1 이상의 정수를 입력하세요 (필수)"; ok = false;
  }
  if (rRaw === "" || !Number.isInteger(review) || review < 0) {
    document.getElementById("e_review").textContent = "0 이상의 정수를 입력하세요"; ok = false;
  }
  if (!ok) return;

  settings.daily = daily;
  settings.reviewDays = review;
  // DAY 유지, 범위는 새 개수로 다시 계산. 범위를 벗어나면 DAY 1로 초기화
  let reset = false;
  Object.keys(COURSES).forEach(c => {
    const max = Math.max(1, Math.ceil(WORD_DATA[c].length / daily));
    const d = Number(days[c]);
    if (!Number.isInteger(d) || d < 1 || d > max) { days[c] = 1; reset = true; }
  });
  save();
  studyIdx = 0;
  toast(reset ? "저장했어요. DAY가 범위를 벗어나 DAY 1로 초기화했어요" : "저장했어요 ✅");
  refresh();
}

// ---------- 게임 ----------
const GAMES = [
  { type: "ice", icon: "🐧", title: "점프점프 아이스", desc: "영어→뜻 + 뜻→영어 문제를 섞어서 얼음 건너기" },
  { type: "spell", icon: "🔤", title: "철자 맞추기", desc: "뜻을 보고 알파벳을 순서대로 누르기" },
  { type: "blank", icon: "📝", title: "예문 빈칸 채우기", desc: "예문 속 빈칸에 들어갈 단어 고르기 (한글은 힌트로)" },
  { type: "sentence", icon: "🧩", title: "예문 만들기", desc: "한글 문장을 보고 영어 단어를 순서대로 놓기" }
];
const GAME_SIZE = 10;
// PASS 기준(모든 테스트 공통): ❤️ 3개(ICE_LIVES)를 다 잃지 않고 끝까지 풀면 PASS

function renderGames() {
  const n = todaySet().all.length;
  const d = currentDay();
  const cnt = GAMES.filter(g => isPassed(g.type, d)).length;
  // 잠금: 단어장 + 오늘학습을 마쳐야 열림 (이미 하루를 완료한 DAY는 결과만 보여줌)
  if (!testsOpen(d) && !isDayDone(d)) {
    const p = progOf(d);
    $app().innerHTML = `
      <div class="card center lock-card">
        <div class="big-emoji">🔒</div>
        <div style="font-weight:800;font-size:17px">테스트는 오늘 공부를 마친 뒤에 열려요</div>
        <div class="lock-steps">
          <div class="${listDone(d) ? "ok" : ""}">${listDone(d) ? "✓" : "①"} 오늘단어장 끝까지 보고 [완료]</div>
          <div class="${studyDone(d) ? "ok" : ""}">${studyDone(d) ? "✓" : "②"} 오늘학습 예문 ${settings.listenComplete ? "듣기·말하기" : "따라 말하기"} (${heardCount(d)}/${n})</div>
        </div>
        ${p.relearn ? `<div class="fail-box locked" style="margin-bottom:12px">테스트를 ${settings.failLimit}번 실패해서 오늘학습부터 다시 해요</div>` : ""}
        <button class="btn" onclick="go('${listDone(d) ? "study" : "list"}')">${listDone(d) ? "② 오늘학습으로" : "① 오늘단어장으로"}</button>
      </div>
      ${cnt ? `<div class="help center">PASS한 테스트 ${cnt}개는 그대로 남아 있어요</div>` : ""}`;
    return;
  }
  const p = progOf(d);
  $app().innerHTML = `
    <div class="sub" style="margin-bottom:6px">오늘 단어 ${n}개 중 최대 ${GAME_SIZE}문제가 나와요.</div>
    <div class="test-status ${cnt === GAMES.length ? "done" : ""}">
      ${cnt === GAMES.length ? "🎉 DAY " + d + " 완료! · " + passedText(d) : `PASS ${cnt} / ${GAMES.length} · 모두 PASS하면 DAY ${d} 완료`}
    </div>
    ${p.fails ? `<div class="fail-box" style="margin-bottom:12px">⚠️ 오늘 실패 ${p.fails} / ${settings.failLimit} · ${settings.failLimit - p.fails}번 더 실패하면 오늘학습부터 다시</div>` : ""}
    <div class="game-menu">
      ${GAMES.map(g => {
        const passed = isPassed(g.type, d), f = p.failTypes[g.type] || 0;
        return `
        <button class="card ${passed ? "passed" : ""}" style="width:100%" onclick="startGame('${g.type}', 'today')">
          <div class="gi">${g.icon}</div>
          <div style="flex:1"><div class="gt">${g.title}</div><div class="gd">${passed ? "PASS 완료 · 눌러서 다시 풀 수 있어요" : g.desc}</div></div>
          ${passed ? PASS_IMG : f ? `<span class="warn-badge">⚠️<small>실패 ${f}</small></span>` : ""}
        </button>`;
      }).join("")}
    </div>
    <div class="help" style="margin-top:4px">PASS 기준: ❤️ ${ICE_LIVES}개를 다 잃지 않고 끝까지 풀기 · 실패는 테스트 4개를 합쳐 ${settings.failLimit}번까지</div>`;
}

// 철자 게임: 알파벳만 있는 단어
function spellable(w) { return /^[a-zA-Z]+$/.test(w.word); }

// 예문 빈칸: 단어(괄호 변형 포함)와 간단한 변화형(s, es, ed, d, ing, ies, ied)을 찾음
function blankOf(w) {
  if (!w.example) return null;
  const base = w.word.replace(/\(.*?\)/g, "").trim();
  const full = w.word.replace(/[()]/g, "").trim();
  const inner = (w.word.match(/\((.*?)\)/) || [])[1];
  const cands = [...new Set([full, base, inner].filter(Boolean))].sort((a, b) => b.length - a.length);
  for (const c of cands) {
    const e = c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stemY = /y$/i.test(c) ? "|" + e.slice(0, -1) + "(?:ies|ied)" : "";
    const stemE = /e$/i.test(c) ? "|" + e.slice(0, -1) + "ing" : "";
    const dbl = /[^aeiou][aeiou][bdgmnprt]$/i.test(c) ? "|" + e + e.slice(-1) + "(?:ed|ing|er)" : "";
    const re = new RegExp("\\b(?:" + e + "(?:s|es|ed|d|ing)?" + stemY + stemE + dbl + ")\\b", "i");
    const m = w.example.match(re);
    if (m) return { before: w.example.slice(0, m.index), answer: m[0], after: w.example.slice(m.index + m[0].length) };
  }
  return null;
}

// 예문 만들기: 예문을 단어 단위로 나눔 (문장부호 . , ! ? 는 떼어냄)
function sentenceTokens(w) {
  return (w.example || "").trim().split(/\s+/).map(t => t.replace(/[.,!?;:"]+$/g, "").replace(/^"+/, "")).filter(Boolean);
}

// 철자 맞추기: 단어에 없는 알파벳 2개를 섞어 넣음
function decoyLetters(word, n) {
  const inWord = new Set(word.toLowerCase());
  const rest = "abcdefghijklmnopqrstuvwxyz".split("").filter(c => !inWord.has(c));
  return shuffle(rest).slice(0, n);
}

function usableFor(type, w) {
  if (type === "spell") return spellable(w);
  if (type === "blank") return !!blankOf(w);
  if (type === "sentence") return sentenceTokens(w).length >= 2;
  return true;
}

// 보기: 같은 과정에서 같은 품사를 우선으로 3개
// 오답 보기 3개 고르기
// preferList가 있으면(예문 빈칸 채우기) 그 단어들(오늘 단어)에서 먼저 고르고, 모자라면 과정 전체에서 채움
// 각 묶음 안에서는 정답과 같은 품사를 먼저 고름
function pickChoices(answer, field, preferList, total) {
  const need = (total || 4) - 1;   // 오답 개수
  const key = w => String(w[field]).toLowerCase();
  const ok = w => w && w.id !== answer.id && key(w) !== key(answer);
  const ordered = [];
  for (const list of [preferList || [], WORD_DATA[answer.id[0]]]) {
    const pool = shuffle(list.filter(ok));
    ordered.push(...pool.filter(w => w.pos === answer.pos), ...pool.filter(w => w.pos !== answer.pos));
  }
  const picked = [];
  for (const w of ordered) {
    if (picked.length >= need) break;
    if (!picked.some(p => key(p) === key(w))) picked.push(w);
  }
  return shuffle([answer].concat(picked));
}

// 예문 빈칸 채우기 보기용 단어: 오늘 테스트면 오늘 단어(신출+복습), 내단어장이면 내 단어장
function choicePoolFor(source) {
  return source === "mine" ? myWords.map(findWord).filter(Boolean) : todaySet().all.map(x => x.w);
}

function startGame(type, source, customList) {
  if (source === "today" && !customList) {
    const d = currentDay();
    if (!testsOpen(d) && !isDayDone(d)) { toast("오늘학습을 먼저 끝내요"); go(listDone(d) ? "study" : "list"); return; }
  }
  stopSpeak();
  let pool = customList || (source === "mine" ? myWords.map(findWord).filter(Boolean) : todaySet().all.map(x => x.w));
  const usable = pool.filter(w => usableFor(type, w));
  if (!usable.length) { toast("이 테스트에 쓸 수 있는 단어가 없어요"); return; }
  const g = GAMES.find(x => x.type === type);
  const isToday = source === "today" && !customList;
  const retake = isToday && isPassed(type, currentDay());   // v1.8 이미 PASS한 테스트를 다시 풀기: PASS·실패 기록을 바꾸지 않음
  G = { type, source, title: g.icon + " " + g.title, list: shuffle(usable).slice(0, GAME_SIZE), idx: 0, score: 0, wrong: [], answered: false,
        official: isToday && !retake, retake, day: currentDay(),     // 오늘 테스트 전체 문제로 푼 경우만 PASS 기록 (이미 PASS면 연습)
        lives: ICE_LIVES, over: false, finished: false, hintsLeft: settings.hints };
  if (type === "ice") {
    // 앞 절반은 영어→뜻(한글), 뒤 절반은 뜻→영어 로 정한 뒤 순서를 섞음 (10문제면 5+5)
    const half = Math.ceil(G.list.length / 2);
    const items = shuffle(G.list.map((w, i) => ({ w, mode: i < half ? "meaning" : "word" })));
    G.list = items.map(x => x.w);
    G.modes = items.map(x => x.mode);
  }
  beginGame();
}
// v1.8 오답 풀기: PASS한 뒤 틀린 문제만 모아서 추가로 진행. ❤️ 감소·실패 없음, 또 틀리면 맨 뒤에 다시 나옴
function startReview() {
  if (!G || G.over || G.review || !G.wrong.length) return;
  stopSpeak();
  const items = shuffle(G.wrong.map((w, i) => ({ w, mode: (G.wrongModes || [])[i] })));
  G = { type: G.type, source: G.source, title: G.title, list: items.map(x => x.w), modes: items.map(x => x.mode),
        idx: 0, score: 0, wrong: G.wrong.slice(), answered: false, review: true, official: false, retake: false, day: G.day,
        lives: ICE_LIVES, over: false, finished: false, hintsLeft: settings.hints };
  beginGame();
}
function beginGame() {
  const type = G.type;
  document.getElementById("dayNav").classList.add("hidden");
  updateStepBar();
  window.scrollTo(0, 0);
  loadIceSounds();                 // 정답/오답 효과음 파일 (sounds 폴더)
  unlockIceSounds();               // 휴대폰: 버튼을 누른 순간에 소리 준비
  if (type === "ice") { openIce(); return; }
  renderQuestion();
}

function gameHeader() {
  const pct = (G.idx / G.list.length) * 100;
  return `
    <div class="row" style="justify-content:space-between;margin-bottom:8px">
      <b>${G.title}</b>
      <span class="sub">${G.idx + 1} / ${G.list.length} · 맞힘 ${G.score}</span>
    </div>
    <div class="game-lives" id="gameLives">${G.review ? REVIEW_BADGE : livesHtml()}</div>
    ${G.official && progOf(G.day).fails ? `<div class="center sub" style="margin:-6px 0 8px">⚠️ 오늘 실패 ${progOf(G.day).fails} / ${settings.failLimit}</div>` : ""}
    <div class="progress-bar"><div style="width:${pct}%"></div></div>`;
}

const REVIEW_BADGE = '<b class="review-badge">📝 오답 풀기</b>';
function livesHtml() {
  return Array.from({ length: ICE_LIVES }, (_, i) => `<span class="${i < G.lives ? "" : "lost"}">❤️</span>`).join("");
}

function choiceButtons(w, field, preferList) {
  return `<div class="choices">${pickChoices(w, field, preferList).map(c =>
    `<button class="choice" data-id="${c.id}" onclick="answer('${c.id}')">${esc(c[field])}</button>`).join("")}</div>`;
}

function renderQuestion() {
  G.answered = false;
  const w = G.list[G.idx];
  let body = "";
  if (G.type === "meaning") {
    body = `
      <div class="card center">
        <div class="word-title">${esc(w.word)}</div>
        <div class="sub">${esc(w.phonetic)}</div>
        <button class="icon-btn" style="margin-top:6px" onclick="speakId('${w.id}')">🔊</button>
      </div>` + choiceButtons(w, "meaning");
    autoSpeak(w.word, 300);
  } else if (G.type === "word") {
    body = `
      <div class="card center">
        <div class="question" style="font-size:26px">${esc(w.meaning)}</div>
        <div class="sub">${esc(w.pos)}</div>
      </div>` + choiceButtons(w, "word");
  } else if (G.type === "spell") {
    G.spell = { letters: shuffle(w.word.toLowerCase().split("").concat(decoyLetters(w.word, 2))), typed: [] };
    body = `
      <div class="card center">
        <div class="question">${esc(w.meaning)}</div>
        <div class="sub">${esc(w.pos)} · ${w.word.length}글자</div>
      </div>
      <div class="spell-answer" id="spellAnswer"></div>
      <div class="letters" id="letters"></div>
      <div class="grid2" style="margin-top:14px">
        <button class="btn gray" onclick="spellBack()">⌫ 지우기</button>
        <button class="btn gray" onclick="speakId('${w.id}')">🔊 힌트 듣기</button>
      </div>`;
  } else if (G.type === "blank") {
    G.blank = blankOf(w);
    body = `
      <div class="card">
        <div class="blank-sentence">${esc(G.blank.before)}<span class="blank" id="blankSpot">&nbsp;?&nbsp;</span>${esc(G.blank.after)}</div>
        <div class="center" style="margin-top:10px" id="hintBox">${hintButtonHtml()}</div>
      </div>` + choiceButtons(w, "word", choicePoolFor(G.source));   // 오답 보기는 오늘 단어에서 먼저
  } else if (G.type === "sentence") {
    const tokens = sentenceTokens(w);
    G.sent = { answer: tokens, tokens: shuffle(tokens), picked: [] };
    body = `
      <div class="card center">
        <div class="question">${esc(w.example_ko)}</div>
        <div class="sub">단어 ${tokens.length}개를 순서대로 눌러요</div>
      </div>
      <div class="sent-answer" id="sentAnswer"></div>
      <div class="sent-tokens" id="sentTokens"></div>
      <div class="grid2" style="margin-top:14px">
        <button class="btn gray" onclick="sentBack()">⌫ 지우기</button>
        <button class="btn gray" onclick="sentReset()">↺ 처음부터</button>
      </div>`;
  }
  $app().innerHTML = gameHeader() + body + `<div id="after"></div>`;
  if (G.type === "spell") drawSpell();
  if (G.type === "sentence") drawSentence();
}

// 예문 빈칸 채우기 힌트: 한글 해석 보기 (테스트 1회당 settings.hints번)
function hintButtonHtml() {
  return G.hintsLeft > 0
    ? `<button class="chip" onclick="useHint()">💡 힌트 보기 (남은 ${G.hintsLeft}번)</button>`
    : `<span class="sub">💡 힌트를 모두 썼어요</span>`;
}
function useHint() {
  if (!G || G.answered || G.hintsLeft <= 0) return;
  G.hintsLeft--;
  const w = G.list[G.idx];
  document.getElementById("hintBox").innerHTML = `<div class="hint-ko">${esc(w.example_ko)}</div><div class="sub" style="margin-top:4px">남은 힌트 ${G.hintsLeft}번</div>`;
}

function answer(chosenId) {
  if (G.answered) return;
  G.answered = true;
  const w = G.list[G.idx];
  const ok = chosenId === w.id;
  document.querySelectorAll(".choice").forEach(btn => {
    btn.disabled = true;
    if (btn.dataset.id === w.id) btn.classList.add("ok");
    else if (btn.dataset.id === chosenId) btn.classList.add("bad");
  });
  if (G.type === "blank") {
    document.getElementById("blankSpot").textContent = G.blank.answer;
    document.getElementById("hintBox").innerHTML = `<div class="hint-ko">${esc(w.example_ko)}</div>`;   // 답한 뒤에는 해석 보여주기
  }
  finishQuestion(ok);
}

function drawSpell() {
  const w = G.list[G.idx], s = G.spell;
  document.getElementById("spellAnswer").innerHTML =
    w.word.split("").map((_, i) => `<span>${s.typed[i] != null ? esc(s.letters[s.typed[i]]) : ""}</span>`).join("");
  document.getElementById("letters").innerHTML =
    s.letters.map((ch, i) => `<button class="letter" ${s.typed.includes(i) || G.answered ? "disabled" : ""} onclick="spellTap(${i})">${esc(ch)}</button>`).join("");
}
function spellTap(i) {
  if (G.answered) return;
  G.spell.typed.push(i);
  const w = G.list[G.idx];
  if (G.spell.typed.length === w.word.length) {
    G.answered = true;
    drawSpell();
    finishQuestion(G.spell.typed.map(k => G.spell.letters[k]).join("") === w.word.toLowerCase());
  } else drawSpell();
}
function spellBack() { if (!G.answered) { G.spell.typed.pop(); drawSpell(); } }

// ---------- 예문 만들기 ----------
function drawSentence() {
  const s = G.sent;
  document.getElementById("sentAnswer").innerHTML = s.picked.length
    ? s.picked.map((k, i) => `<button class="sent-chip placed" ${G.answered ? "disabled" : ""} onclick="sentRemove(${i})">${esc(s.tokens[k])}</button>`).join("")
    : '<span class="sub">여기에 문장이 만들어져요</span>';
  document.getElementById("sentTokens").innerHTML =
    s.tokens.map((t, k) => `<button class="sent-chip" ${s.picked.includes(k) || G.answered ? "disabled" : ""} onclick="sentTap(${k})">${esc(t)}</button>`).join("");
}
function sentTap(k) {
  if (G.answered) return;
  const s = G.sent;
  s.picked.push(k);
  if (s.picked.length === s.tokens.length) {
    G.answered = true;
    const made = s.picked.map(i => s.tokens[i]);
    const ok = made.join(" ").toLowerCase() === s.answer.join(" ").toLowerCase();
    drawSentence();
    document.getElementById("sentAnswer").classList.add(ok ? "ok" : "bad");
    finishQuestion(ok);
  } else drawSentence();
}
function sentRemove(i) { if (!G.answered) { G.sent.picked.splice(i, 1); drawSentence(); } }   // 놓은 단어를 누르면 빼기
function sentBack() { if (!G.answered) { G.sent.picked.pop(); drawSentence(); } }
function sentReset() { if (!G.answered) { G.sent.picked = []; drawSentence(); } }

function finishQuestion(ok) {
  const w = G.list[G.idx];
  if (ok) G.score++;
  else if (G.review) G.list.push(w);      // 오답 풀기에서 또 틀리면 맨 뒤에 다시
  else G.wrong.push(w);
  // 틀리면 ❤️ 1개 감소, 모두 잃으면 실패 (오답 풀기는 감소 없음)
  if (!ok && !G.review) {
    G.lives--;
    const box = document.getElementById("gameLives");
    if (box) { box.innerHTML = livesHtml(); box.classList.remove("hit"); void box.offsetWidth; box.classList.add("hit"); }
  }
  const dead = G.lives <= 0;
  let locked = false;
  if (dead) {
    G.over = true; G.finished = true; G.list = G.list.slice(0, G.idx + 1);
    if (G.official) { locked = recordFail(G.type, G.day); G.locked = locked; }
  }
  const readText = (G.type === "blank" || G.type === "sentence") ? w.example : w.word;
  if (G.type === "meaning" || G.type === "word") {
    playSound(ok ? "ok" : "bad");
    autoSpeak(readText, 900);         // 효과음이 끝난 뒤 읽기
  } else {
    // 철자 맞추기 · 예문 빈칸 채우기 · 예문 만들기: 효과음 파일 → 끝난 뒤 읽기
    playIce(ok ? "correct" : "wrong");
    autoSpeak(readText, ok ? 1300 : 1800);
  }
  const last = G.idx === G.list.length - 1;
  const answerHtml = G.type === "sentence"
    ? `<div class="example center" style="margin-bottom:10px"><div class="en">${esc(w.example)}</div><div class="ko">${esc(w.example_ko)}</div></div>`
    : ok ? "" : `<div class="center" style="margin-bottom:10px">정답: <b>${esc(w.word)}</b> = ${esc(w.meaning)}</div>`;
  document.getElementById("after").innerHTML = dead
    ? `<div class="feedback bad">💔 ❤️를 모두 잃었어요</div>
       ${answerHtml}
       ${G.official ? failInfoHtml(locked, G.day) : retakeFailHtml()}
       ${failButtonsHtml()}`
    : `<div class="feedback ${ok ? "ok" : "bad"}">${ok ? "정답! 🎉" : G.review ? "아쉬워요 😅 뒤에서 한 번 더 나와요" : `아쉬워요 😅 (❤️ ${G.lives}개 남음)`}</div>
       ${answerHtml}
       <button class="btn" onclick="nextQuestion()">${last ? "결과 보기" : "다음 ▶"}</button>`;
}
// 이미 PASS한 테스트를 다시 풀다 실패: 기록은 그대로
function retakeFailHtml() { return G.retake ? '<div class="fail-box">👍 이미 PASS한 기록은 그대로예요</div>' : ""; }
// 실패 후 버튼: 잠겼으면 오늘학습으로, 아니면 결과 보기 / 다시 도전
function failButtonsHtml() {
  if (G.locked) return `<button class="btn" onclick="relearn()">② 오늘학습 다시 하기</button>`;
  return `<div class="grid2">
      <button class="btn gray" onclick="renderResult()">결과 보기</button>
      <button class="btn" onclick="startGame('${G.type}', '${G.source}')">다시 도전</button>
    </div>`;
}
function relearn() { studyIdx = 0; if (typeof closeIce === "function" && document.getElementById("ice")) closeIce(false); go("study"); }

function nextQuestion() {
  G.idx++;
  if (G.idx >= G.list.length) renderResult(); else renderQuestion();
}

function renderResult() {
  G.finished = true;
  if (G.review) { renderReviewResult(); return; }
  const total = G.list.length, pct = G.score / total;
  let msg = pct === 1 ? "완벽해요! 🏆" : pct >= 0.7 ? "아주 잘했어요! 👏" : pct >= 0.4 ? "좋아요, 조금만 더! 💪" : "다시 도전해 봐요! 🌱";
  if (G.over) msg = G.type === "ice" ? "풍덩! ❤️를 모두 잃었어요 🥶" : "❤️를 모두 잃었어요 💔";
  if (G.points != null) msg += `<div class="sub" style="margin-top:4px">점수 ${G.points}점</div>`;

  // PASS 판정: ❤️를 다 잃지 않고 끝까지 풀었으면 PASS (모든 테스트 공통)
  const passed = !G.over;
  let passHtml = "";
  if (G.official) {
    if (passed) {
      const dayDone = markPass(G.type, G.day);
      passHtml = `<div class="pass-big">${PASS_IMG}</div>` +
        (dayDone ? `<div class="day-done">🎉 DAY ${G.day} 완료!<br>${passedText(G.day)}</div>` : "");
      if (dayDone) playSound("fanfare");
    } else {
      passHtml = failInfoHtml(!!G.locked, G.day);
    }
  } else if (G.retake) passHtml = passed ? `<div class="pass-big">${PASS_IMG}</div>` : retakeFailHtml();
  const todo = passed && G.wrong.length;   // PASS했지만 오답이 있음 → 오답 풀기로 이어짐
  updateDayNav();
  $app().innerHTML = `
    <div class="card center">
      ${passHtml}
      <div class="big-emoji">${pct === 1 ? "🏆" : pct >= 0.7 ? "🥳" : "🙂"}</div>
      <div class="word-title">${G.score} / ${total}</div>
      <div style="font-size:18px;font-weight:700;margin-top:6px">${msg}</div>
      ${todo ? `<div class="sub" style="margin:10px 0">틀린 ${G.wrong.length}문제만 한 번 더 풀고 마무리해요</div>
        <button class="btn" onclick="startReview()">📝 오답 ${G.wrong.length}문제 풀기 ▶</button>` : ""}
    </div>
    ${G.wrong.length ? `<div class="section-title">틀린 단어</div>` + G.wrong.map(w => wordRow(w)).join("") +
      `<button class="btn orange" style="margin-top:6px" onclick="addWrongToMine()">⭐ 틀린 것 내단어장에 등록 (${G.wrong.length}개)</button>` : ""}
    ${todo ? "" : resultButtonsHtml(passed)}`;
}
// v1.8 오답 풀기를 마친 화면
function renderReviewResult() {
  updateDayNav();
  playSound("fanfare");
  $app().innerHTML = `
    <div class="card center">
      <div class="big-emoji">💯</div>
      <div class="word-title">오답 풀기 완료!</div>
      <div style="font-size:18px;font-weight:700;margin-top:6px">틀렸던 ${G.wrong.length}문제를 모두 맞혔어요 👏</div>
    </div>
    <div class="section-title">다시 푼 단어</div>
    ${G.wrong.map(w => wordRow(w)).join("")}
    <button class="btn orange" style="margin-top:6px" onclick="addWrongToMine()">⭐ 틀린 것 내단어장에 등록 (${G.wrong.length}개)</button>
    ${resultButtonsHtml(true)}`;
}
// 결과 화면 버튼
// - 실패: 잠겼으면 오늘학습으로, 아니면 다시 도전 (오답 풀기 없음)
// - 끝까지 풀었으면: 목록으로 / 한 번 더
function resultButtonsHtml(passed) {
  if (G.locked) return `<div style="margin-top:12px"><button class="btn" onclick="relearn()">② 오늘학습 다시 하기</button></div>`;
  return `<div class="grid2" style="margin-top:12px">
      <button class="btn gray" onclick="go('${G.source === "mine" ? "mine" : "games"}')">목록으로</button>
      <button class="btn" onclick="startGame('${G.type}', '${G.source}')">${passed ? "한 번 더" : "다시 도전"}</button>
    </div>`;
}

// 틀린 단어를 내 단어장에 한꺼번에 등록 (이미 있거나 같은 단어는 건너뜀)
function addWrongToMine() {
  let added = 0, skipped = 0;
  G.wrong.forEach(w => {
    const dup = myWords.includes(w.id) ||
      myWords.map(findWord).some(m => m && m.word.toLowerCase() === w.word.toLowerCase());
    if (dup) skipped++; else { myWords.push(w.id); added++; }
  });
  save();
  G.wrong.forEach(w => document.querySelectorAll(`[data-star="${w.id}"]`).forEach(b => b.classList.toggle("on", isMine(w.id))));
  toast(added ? `내 단어장에 ${added}개 등록했어요 ⭐` + (skipped ? ` (이미 있는 ${skipped}개 제외)` : "") : "모두 이미 내 단어장에 있어요");
}

// ---------- 시작 ----------
if (!COURSES[settings.course]) settings.course = "E";
go("list");
