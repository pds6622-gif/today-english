// 하루영어 서비스 워커: 앱 파일을 기기에 저장해서 인터넷 없이도 실행
// 파일을 고쳐서 다시 올리면, 다음에 앱을 열 때 새 파일을 받아두고 그 다음 실행부터 반영돼요.
const CACHE = "haru-english-v3";   // 단어 데이터나 파일 구성이 바뀌면 숫자를 올려요
const FILES = [
  "./", "index.html", "style.css", "ice.css", "landscape.css", "app.js", "ice.js", "words.js",
  "manifest.json", "pass.svg", "icon.ico", "icon-192.png", "icon-512.png", "apple-touch-icon.png",
  "sounds/correct.mp3", "sounds/wrong.mp3", "sounds/goal.mp3"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 저장된 파일을 먼저 보여주고, 인터넷이 되면 뒤에서 새 파일로 갱신
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(
    caches.open(CACHE).then(cache =>
      cache.match(e.request, { ignoreSearch: true }).then(cached => {
        const update = fetch(e.request)
          .then(res => { if (res && res.ok) cache.put(e.request, res.clone()); return res; })
          .catch(() => cached);
        return cached || update;
      })
    )
  );
});
