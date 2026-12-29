// ===== 얼음 건너기 게임: 점프점프 아이스 (뜻 고르기 + 단어 고르기 혼합) =====
// 정답 얼음을 밟으면 점프해서 건너가고, 오답이면 얼음이 깨져 물에 빠져요.
// 사용: app.js 의 G(게임 상태), pickChoices, playSound, autoSpeak, speak, esc

const ICE_LIVES = 3;
const wait = ms => new Promise(r => setTimeout(r, ms));

// 펭귄 캐릭터 (털모자 + 목도리)
const PENGUIN_SVG = `
<svg viewBox="0 0 80 96" width="100%" height="100%">
  <ellipse cx="40" cy="92" rx="22" ry="4" fill="rgba(0,0,0,.25)"/>
  <ellipse cx="28" cy="88" rx="9" ry="4.5" fill="#ff9f1c"/>
  <ellipse cx="52" cy="88" rx="9" ry="4.5" fill="#ff9f1c"/>
  <ellipse cx="40" cy="58" rx="27" ry="31" fill="#23314f"/>
  <ellipse cx="13" cy="60" rx="6" ry="15" fill="#1b2740" transform="rotate(18 13 60)" class="wing-l"/>
  <ellipse cx="67" cy="60" rx="6" ry="15" fill="#1b2740" transform="rotate(-18 67 60)" class="wing-r"/>
  <ellipse cx="40" cy="64" rx="18" ry="23" fill="#fdfdfd"/>
  <circle cx="40" cy="32" r="21" fill="#23314f"/>
  <ellipse cx="40" cy="36" rx="15" ry="13" fill="#fdfdfd"/>
  <circle cx="33" cy="33" r="3.4" fill="#1b1b1b"/><circle cx="47" cy="33" r="3.4" fill="#1b1b1b"/>
  <circle cx="34.2" cy="31.8" r="1.1" fill="#fff"/><circle cx="48.2" cy="31.8" r="1.1" fill="#fff"/>
  <ellipse cx="28" cy="40" rx="3.5" ry="2" fill="#ffb3c1" opacity=".8"/>
  <ellipse cx="52" cy="40" rx="3.5" ry="2" fill="#ffb3c1" opacity=".8"/>
  <path d="M35 39 L45 39 L40 45 Z" fill="#ff9f1c"/>
  <path d="M19 26 Q40 2 61 26 Z" fill="#e63946"/>
  <rect x="17" y="23" width="46" height="8" rx="4" fill="#f1faee"/>
  <circle cx="40" cy="6" r="6" fill="#f1faee"/>
  <path d="M20 50 Q40 58 60 50 L60 56 Q40 64 20 56 Z" fill="#2a9d8f"/>
  <rect x="47" y="54" width="8" height="16" rx="3" fill="#2a9d8f"/>
</svg>`;

let ICE = null; // { busy }

// ---------- 효과음 파일 (sounds 폴더) ----------
const ICE_SOUNDS = { correct: "sounds/correct.mp3", wrong: "sounds/wrong.mp3", goal: "sounds/goal.mp3" };
const iceAudio = {};
function loadIceSounds() {
  Object.keys(ICE_SOUNDS).forEach(k => {
    if (iceAudio[k]) return;
    const a = new Audio(ICE_SOUNDS[k]);
    a.preload = "auto";
    iceAudio[k] = a;
  });
}
// 휴대폰은 터치할 때 한 번 재생해 둬야 나중에 소리가 나므로, 게임 시작 시 무음으로 준비
function unlockIceSounds() {
  Object.values(iceAudio).forEach(a => {
    a.muted = true;
    const p = a.play();
    if (p && p.then) p.then(() => { a.pause(); a.currentTime = 0; a.muted = false; }).catch(() => { a.muted = false; });
    else { a.pause(); a.muted = false; }
  });
}
function playIce(kind) {
  const a = iceAudio[kind];
  if (!a) return;
  try {
    a.muted = false;
    a.currentTime = 0;
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
  } catch (e) {}
}

function openIce() {
  G.lives = ICE_LIVES;
  G.points = 0;
  G.wet = false;
  ICE = { busy: false };
  loadIceSounds();
  unlockIceSounds();
  const old = document.getElementById("ice");
  if (old) old.remove();
  const el = document.createElement("div");
  el.id = "ice";
  el.innerHTML = `
    <div class="ice-sky">
      <div class="aurora a1"></div><div class="aurora a2"></div>
      <svg class="mountains" viewBox="0 0 400 120" preserveAspectRatio="none">
        <path d="M0 120 L0 70 L50 30 L90 62 L140 14 L190 60 L230 34 L280 70 L330 22 L370 52 L400 40 L400 120 Z" fill="#9db6d6"/>
        <path d="M50 30 L62 40 L40 40 Z M140 14 L156 30 L126 30 Z M330 22 L345 36 L316 36 Z" fill="#fff"/>
        <path d="M0 120 L0 92 L60 70 L120 96 L180 74 L250 98 L320 76 L400 96 L400 120 Z" fill="#6f8fb8"/>
      </svg>
      ${Array.from({ length: 18 }, (_, i) =>
        `<i class="flake" style="left:${(i * 37) % 100}%;animation-delay:${(i * 0.7) % 6}s;animation-duration:${6 + (i % 5)}s"></i>`).join("")}
    </div>

    <div class="ice-hud">
      <button class="ice-close" onclick="closeIce(true)">✕</button>
      <div class="ice-score">SCORE <b id="iceScore">0</b></div>
      <div class="ice-lives" id="iceLives"></div>
    </div>

    <div class="ice-prompt" id="icePrompt"></div>
    <div class="ice-steps" id="iceSteps"></div>

    <div class="ice-scene" id="iceScene">
      <div class="water"><div class="wave w1"></div><div class="wave w2"></div></div>
      <div class="cliff left"></div><div class="cliff right"></div>
      <div class="goal" id="iceGoal"><div class="flag">🚩</div></div>
      <div class="platform start" id="icePlatform"></div>
      <div id="iceTiles"></div>
      <div class="char" id="iceChar">${PENGUIN_SVG}<div class="drops"><i></i><i></i><i></i></div><div class="bubble" id="iceBubble"></div></div>
      <div id="iceFx"></div>
    </div>
    <div class="ice-msg" id="iceMsg"></div>
  `;
  document.body.appendChild(el);
  document.body.classList.add("ice-open");
  window.addEventListener("resize", placeCharOnPlatform);
  requestAnimationFrame(() => { placeCharOnPlatform(); renderIceQuestion(); });
}

function closeIce(toMenu) {
  const el = document.getElementById("ice");
  if (el) el.remove();
  document.body.classList.remove("ice-open");
  window.removeEventListener("resize", placeCharOnPlatform);
  ICE = null;
  if (toMenu) go(G && G.source === "mine" ? "mine" : "games");
}

function updateIceHud() {
  document.getElementById("iceScore").textContent = G.points;
  document.getElementById("iceLives").innerHTML = G.review ? REVIEW_BADGE :
    Array.from({ length: ICE_LIVES }, (_, i) => `<span class="${i < G.lives ? "" : "lost"}">❤️</span>`).join("");
  document.getElementById("iceSteps").innerHTML =
    G.list.map((_, i) => `<i class="${i < G.idx ? "done" : i === G.idx ? "now" : ""}"></i>`).join("");
}

// ---------- 위치 계산 ----------
function sceneRect() { return document.getElementById("iceScene").getBoundingClientRect(); }
function standPoint(el) {        // el 윗면 가운데 (scene 기준)
  const s = sceneRect(), r = el.getBoundingClientRect();
  return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height * 0.42 };
}
function setChar(x, y) {
  const c = document.getElementById("iceChar");
  c.style.left = (x - c.offsetWidth / 2) + "px";
  c.style.top = (y - c.offsetHeight * 0.92) + "px";
}
function charPoint() {
  const c = document.getElementById("iceChar");
  return { x: c.offsetLeft + c.offsetWidth / 2, y: c.offsetTop + c.offsetHeight * 0.92 };
}
function placeCharOnPlatform() {
  const p = document.getElementById("icePlatform");
  if (!p) return;
  const pt = standPoint(p);
  setChar(pt.x, pt.y);
}

// ---------- 문제 ----------
function renderIceQuestion() {
  if (!ICE) return;
  G.answered = false;
  ICE.busy = false;
  const w = G.list[G.idx];
  const field = (G.modes && G.modes[G.idx]) || "meaning";   // 문제마다 meaning(영어→뜻) / word(뜻→영어)
  const n = settings.iceChoices === 4 ? 4 : 6;              // 보기 수 (설정: 4개 / 6개)
  const choices = pickChoices(w, field, null, n);

  document.getElementById("icePrompt").innerHTML = field === "meaning"
    ? `<div class="q-main">${esc(w.word)} <button class="ice-speak" onclick="speakId('${w.id}')">🔊</button></div>
       <div class="q-sub">${esc(w.phonetic)} · 뜻을 골라 건너가요</div>`
    : `<div class="q-main">${esc(w.meaning)}</div>
       <div class="q-sub">${esc(w.pos)} · 영어 단어를 골라 건너가요</div>`;
  document.getElementById("iceMsg").innerHTML = "";

  const tilesEl = document.getElementById("iceTiles");
  tilesEl.classList.toggle("six", choices.length > 4);       // 6개면 3개씩 2줄
  tilesEl.innerHTML = choices.map((c, i) => `
    <button class="tile pos${i} enter" style="animation-delay:${i * 0.08}s" data-id="${c.id}" onclick="iceStep(this)">
      <span class="tile-top"><span class="tile-text ${field === "meaning" ? "ko" : ""}">${esc(c[field])}</span></span>
    </button>`).join("");
  updateIceHud();
  if (field === "meaning") autoSpeak(w.word, G.idx === 0 ? 350 : 900);
}

// ---------- 얼음 밟기 ----------
async function iceStep(tile) {
  if (!ICE || ICE.busy || G.answered) return;
  ICE.busy = true;
  G.answered = true;
  const w = G.list[G.idx];
  const ok = tile.dataset.id === w.id;
  document.querySelectorAll("#iceTiles .tile").forEach(t => t.classList.remove("enter"));

  await jumpTo(tile);
  if (!ICE) return;

  if (ok) {
    tile.classList.add("good");
    playIce("correct");
    G.score++;
    G.points += 100 + (G.wet ? 0 : 50);           // 젖지 않고 연속 성공하면 보너스
    setWet(false);
    sparkle(tile);
    updateIceHud();
    await wait(650);
    if (!ICE) return;
    await advance(tile);
    nextIce();
  } else {
    const mode = (G.modes && G.modes[G.idx]) || "meaning";
    if (G.review) { G.list.push(w); G.modes.push(mode); }      // 오답 풀기에서 또 틀리면 맨 뒤에 다시
    else { G.wrong.push(w); (G.wrongModes = G.wrongModes || []).push(mode); }   // 틀린 문제와 문제 방향 기억
    tile.classList.add("crack");
    playIce("wrong");                              // 얼음 깨짐 ~ 풍덩
    await wait(450);
    if (!ICE) return;
    tile.classList.add("break");
    await fallIntoWater(tile);
    if (!ICE) return;
    if (!G.review) G.lives--;                      // 오답 풀기는 ❤️ 감소 없음
    updateIceHud();
    // 정답 얼음 보여주기
    const right = document.querySelector(`#iceTiles .tile[data-id="${w.id}"]`);
    if (right) right.classList.add("reveal");
    document.getElementById("iceMsg").innerHTML =
      `<div class="ice-answer">정답: <b>${esc(w.word)}</b> = ${esc(w.meaning)}</div>`;
    autoSpeak(w.word, 200);
    await climbOut();
    if (!ICE) return;
    await wait(1300);
    if (!ICE) return;
    if (G.lives <= 0) { gameOver(); return; }
    document.querySelectorAll("#iceTiles .tile").forEach(t => t.classList.add("sink"));
    await wait(450);
    nextIce();
  }
}

function nextIce() {
  if (!ICE) return;
  G.idx++;
  if (G.idx >= G.list.length) { reachGoal(); return; }
  renderIceQuestion();
}

// 포물선 점프
function jumpTo(tile) {
  const c = document.getElementById("iceChar");
  const from = charPoint(), to = standPoint(tile);
  const dx = to.x - from.x, dy = to.y - from.y;
  c.classList.toggle("flip", dx < -5);
  playSound("jump");
  const anim = c.animate([
    { transform: "translate(0,0) scale(1,1)" },
    { transform: "translate(0,4px) scale(1.12,.86)", offset: 0.12 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 90}px) scale(.95,1.08)`, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(1.1,.9)`, offset: 0.9 },
    { transform: `translate(${dx}px, ${dy}px) scale(1,1)` }
  ], { duration: 620, easing: "ease-in-out" });
  return anim.finished.then(() => { setChar(to.x, to.y); });
}

// 정답 후: 밟은 얼음이 새 발판이 되도록 앞으로 이동
async function advance(tile) {
  const scene = document.getElementById("iceScene");
  const plat = document.getElementById("icePlatform");
  const c = document.getElementById("iceChar");
  const s = sceneRect(), tr = tile.getBoundingClientRect(), pr = plat.getBoundingClientRect();
  const dx = (pr.left + pr.width / 2) - (tr.left + tr.width / 2);
  const dy = (pr.top + pr.height / 2) - (tr.top + tr.height / 2);
  const sc = pr.width / tr.width;

  document.querySelectorAll("#iceTiles .tile").forEach(t => { if (t !== tile) t.classList.add("sink"); });
  plat.classList.add("leave");
  const opts = { duration: 600, easing: "cubic-bezier(.4,.1,.3,1)", fill: "forwards" };
  tile.style.zIndex = 3;
  tile.animate([{ transform: "none" }, { transform: `translate(${dx}px, ${dy}px) scale(${sc})` }], opts);
  const cp = charPoint();
  const ty = tr.top - s.top + tr.height * 0.42;
  c.animate([{ transform: "none" }, { transform: `translate(${dx}px, ${dy + (ty - cp.y)}px)` }], opts);
  await wait(620);
  if (!ICE) return;

  // 새 발판으로 교체
  plat.remove();
  const np = document.createElement("div");
  np.className = "platform";
  np.id = "icePlatform";
  scene.insertBefore(np, document.getElementById("iceTiles"));
  document.getElementById("iceTiles").innerHTML = "";
  c.getAnimations().forEach(a => a.cancel());
  placeCharOnPlatform();
}

// 물에 빠지기
async function fallIntoWater(tile) {
  const c = document.getElementById("iceChar");
  const pt = standPoint(tile);
  await c.animate([
    { transform: "translateY(0) rotate(0)", opacity: 1 },
    { transform: "translateY(-14px) rotate(-8deg)", opacity: 1, offset: 0.2 },
    { transform: "translateY(70px) rotate(25deg)", opacity: 0 }
  ], { duration: 520, easing: "ease-in", fill: "forwards" }).finished;
  if (!ICE) return;
  splash(pt.x, pt.y + 30);
  say("풍덩!", 0);
  await wait(500);
}

// 물에서 나와 발판으로 (젖은 상태)
async function climbOut() {
  if (!ICE) return;
  const c = document.getElementById("iceChar");
  c.getAnimations().forEach(a => a.cancel());
  c.classList.remove("flip");
  placeCharOnPlatform();
  setWet(true);
  await c.animate([
    { transform: "translateY(60px) scale(.8)", opacity: 0 },
    { transform: "translateY(-20px) scale(1.05)", opacity: 1, offset: 0.6 },
    { transform: "translateY(0) scale(1)", opacity: 1 }
  ], { duration: 550, easing: "ease-out" }).finished;
  say(["으슬으슬~", "추워요 🥶", "에취!", "덜덜덜..."][Math.floor(Math.random() * 4)], 1600);
}

function setWet(on) {
  G.wet = on;
  const c = document.getElementById("iceChar");
  if (c) c.classList.toggle("wet", on);
}

function say(text, ms) {
  const b = document.getElementById("iceBubble");
  if (!b) return;
  b.textContent = text;
  b.classList.add("show");
  clearTimeout(say.t);
  say.t = setTimeout(() => b.classList.remove("show"), ms || 1200);
}

// ---------- 효과 ----------
function splash(x, y) {
  const fx = document.getElementById("iceFx");
  const ring = document.createElement("div");
  ring.className = "ring"; ring.style.left = x + "px"; ring.style.top = y + "px";
  fx.appendChild(ring);
  for (let i = 0; i < 12; i++) {
    const d = document.createElement("i");
    d.className = "drop";
    d.style.left = x + "px"; d.style.top = y + "px";
    const ang = Math.PI * (0.15 + 0.7 * Math.random()), dist = 40 + Math.random() * 50;
    d.animate([
      { transform: "translate(0,0)", opacity: 1 },
      { transform: `translate(${Math.cos(ang) * dist * (Math.random() < .5 ? -1 : 1)}px, ${-Math.sin(ang) * dist}px)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${Math.cos(ang) * dist * 1.3}px, 20px)`, opacity: 0 }
    ], { duration: 700 + Math.random() * 300, easing: "ease-out", fill: "forwards" });
    fx.appendChild(d);
  }
  setTimeout(() => { fx.innerHTML = ""; }, 1200);
}

function sparkle(tile) {
  const fx = document.getElementById("iceFx");
  const pt = standPoint(tile);
  ["✨", "⭐", "✨", "💙", "⭐"].forEach((s, i) => {
    const e = document.createElement("span");
    e.className = "spark"; e.textContent = s;
    e.style.left = pt.x + "px"; e.style.top = pt.y + "px";
    const a = (Math.PI * 2 * i) / 5;
    e.animate([
      { transform: "translate(-50%,-50%) scale(.3)", opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * 55}px), calc(-50% + ${Math.sin(a) * 40 - 30}px)) scale(1.1)`, opacity: 0 }
    ], { duration: 800, easing: "ease-out", fill: "forwards" });
    fx.appendChild(e);
  });
  setTimeout(() => { fx.innerHTML = ""; }, 900);
}

// ---------- 끝 ----------
async function reachGoal() {
  if (!ICE) return;
  ICE.busy = true;
  document.getElementById("icePrompt").innerHTML = `<div class="q-main">도착! 🎉</div><div class="q-sub">얼음을 모두 건넜어요</div>`;
  updateIceHud();
  const goal = document.getElementById("iceGoal");
  goal.classList.add("show");
  await wait(700);
  if (!ICE) return;
  await jumpTo(goal);
  if (!ICE) return;
  playIce("goal");
  say("도착!", 1500);
  confetti();
  await wait(3200);
  if (!ICE) return;
  closeIce(false);
  renderResult();
}

function gameOver() {
  if (!ICE) return;
  ICE.busy = true;
  G.over = true;
  G.finished = true;
  G.list = G.list.slice(0, G.idx + 1);
  let locked = false;
  if (G.official) { locked = recordFail(G.type, G.day); G.locked = locked; }   // 오늘 테스트 실패 기록 (DAY 합산)
  document.getElementById("iceMsg").innerHTML = `
    <div class="ice-over">
      <div class="big-emoji">🥶</div>
      <div class="over-title">풍덩! ❤️를 모두 잃었어요</div>
      <div class="sub" style="color:#dbe8ff">${G.idx + 1}번째 얼음까지 왔어요 · 점수 ${G.points}점</div>
      ${G.official ? failInfoHtml(locked, G.day) : retakeFailHtml()}
      <div style="margin-top:14px">
        ${locked ? `<button class="btn" onclick="relearn()">② 오늘학습 다시 하기</button>`
        : `<div class="grid2">
            <button class="btn gray" onclick="closeIce(false); renderResult()">결과 보기</button>
            <button class="btn" onclick="startGame('${G.type}', '${G.source}')">다시 도전</button>
          </div>`}
      </div>
    </div>`;
}

function confetti() {
  const fx = document.getElementById("iceFx");
  const s = sceneRect();
  const colors = ["#ff6b6b", "#ffd93d", "#6bcB77", "#4d96ff", "#ff9f1c", "#c77dff"];
  for (let i = 0; i < 40; i++) {
    const e = document.createElement("i");
    e.className = "confetti";
    e.style.background = colors[i % colors.length];
    e.style.left = Math.random() * s.width + "px";
    e.style.top = "-10px";
    e.animate([
      { transform: "translateY(0) rotate(0)", opacity: 1 },
      { transform: `translateY(${s.height * (0.6 + Math.random() * 0.4)}px) rotate(${360 + Math.random() * 360}deg)`, opacity: 0.8 }
    ], { duration: 1500 + Math.random() * 1000, delay: Math.random() * 400, easing: "ease-in", fill: "forwards" });
    fx.appendChild(e);
  }
}
