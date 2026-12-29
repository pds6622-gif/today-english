// 하루영어 서비스 워커: 앱 파일을 기기에 저장해서 인터넷 없이도 실행
// v1.8 자동 업데이트: 인터넷이 되면 새 파일을 먼저 받고, 안 되거나 느리면 저장된 파일로 실행
const CACHE = "haru-english-v4";   // 앱을 고쳐 올릴 때마다 숫자를 올려요 (켜져 있는 앱도 새 버전을 알아챔)
const FILES = [
  "./", "index.html", "style.css", "ice.css", "landscape.css", "app.js", "ice.js", "words.js",
  "manifest.json", "pass.svg", "icon.ico", "icon-192.png", "icon-512.png", "apple-touch-icon.png",
  "sounds/correct.mp3", "sounds/wrong.mp3", "sounds/goal.mp3"
];
const WAIT = 5000;   // 새 파일을 기다리는 최대 시간(ms). 넘으면 저장된 파일 사용

self.addEventListener("install", e => {
  // cache: "reload" → 브라우저에 남아 있는 예전 파일을 쓰지 않고 서버에서 새로 받음
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith("haru-english-") && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(answer(e));
});

async function answer(e) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(e.request, { ignoreSearch: true });
  // 소리·아이콘은 거의 바뀌지 않으므로 저장된 파일 사용
  if (cached && /\.(mp3|png|ico)$/.test(new URL(e.request.url).pathname)) return cached;
  // 나머지는 서버에 바뀐 파일이 있는지 확인 (안 바뀌었으면 다시 받지 않음)
  const fresh = fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then(async res => {
    if (res.status === 200) await cache.put(e.request, res.clone());
    return res;
  });
  if (!cached) return fresh;
  e.waitUntil(fresh.catch(() => {}));
  const slow = new Promise(r => setTimeout(() => r(cached), WAIT));
  return Promise.race([fresh.then(res => res.ok ? res : cached).catch(() => cached), slow]);
}
