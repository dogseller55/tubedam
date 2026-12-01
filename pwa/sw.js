// 앱 화면 파일을 저장해 두어 인터넷이 약해도 공유 → 담기가 되게 합니다.
// 화면 파일을 바꾸면 VERSION을 올리세요.
const VERSION = 'tubedam-v1';
const SHELL = [
  './',
  'index.html',
  'app.js',
  'lib/core.js',
  'lib/ui.js',
  'lib/ui.css',
  'manifest.webmanifest',
  'icons/192.png',
  'icons/512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // 공유로 열릴 때는 ?url=...이 붙으므로 주소 뒷부분을 빼고 찾습니다.
  // 먼저 네트워크에서 새 버전을 받고, 안 되면 저장해 둔 걸 씁니다.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
