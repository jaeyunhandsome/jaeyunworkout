/* JaeyunWorkout sw.js — network-first 정적 앱 셸 캐시 (jaeyunworkout-v25).
 * Firebase Auth / Firestore 요청(googleapis.com · gstatic.com · identitytoolkit · firebaseapp.com)은
 * 절대 가로채거나 캐시하지 않는다. POST 등 비-GET 요청과 외부 출처 요청도 건드리지 않는다. */
const CACHE = 'jaeyunworkout-v25';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=25',
  './core.js?v=25',
  './app.js?v=25',
  './manifest.webmanifest',
  './icon.svg',
  './favicon-32.png',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png'
];
/* Firebase Auth(SDK 로드·로그인 팝업·리다이렉트)와 Firestore 실시간 동기화는 캐시하지 않는다. */
const FIREBASE_HOSTS = [
  'www.gstatic.com',
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'jaeyunstudy-df3d9.firebaseapp.com',
  'firebaselogging-pa.googleapis.com'
];
function isFirebaseUrl(url) {
  if (FIREBASE_HOSTS.indexOf(url.hostname) !== -1) return true;
  return /(^|\.)(googleapis\.com|gstatic\.com|firebaseapp\.com)$/i.test(url.hostname) && /firebase|firestore|identitytoolkit|securetoken/i.test(url.hostname);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  /* 외부 출처(Firebase SDK·Firestore·YouTube 링크 이동)는 절대 가로채지 않는다 → 캐시도 안 됨. */
  if (url.origin !== self.location.origin) return;
  if (isFirebaseUrl(url)) return;
  event.respondWith(networkFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      cache.put(req, res.clone()).catch(() => {});
    }
    return res;
  } catch (err) {
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    if (req.mode === 'navigate') {
      const idx = await cache.match('./index.html');
      if (idx) return idx;
    }
    throw err;
  }
}
