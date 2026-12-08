const CACHE_NAME = 'bible-rst-pwa-v16';          // оболочка приложения (меняй номер при каждой выкладке)
const DATA_CACHE = 'bible-rst-data-v1';          // текст Библии: кладёт страница, при обновлениях приложения НЕ удаляется
// без этих файлов приложение не откроется офлайн (текст Библии сюда не входит — его скачивает и сохраняет сама страница)
const CORE = ['./', './index.html', './manifest.json'];
const OPTIONAL = ['./icon.svg', './icon-180.png', './icon-192.png', './icon-512.png', './icon-512-maskable.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // если у пользователя уже есть сохранённый bible.json от прежней версии — переносим его в постоянный кэш данных
    try {
      const data = await caches.open(DATA_CACHE);
      if (!(await data.match('./bible.json'))) {
        const old = await caches.match('./bible.json');
        if (old) await data.put('./bible.json', old.clone());
      }
    } catch (e) {}
    const cache = await caches.open(CACHE_NAME);
    for (const url of CORE) {
      const resp = await fetch(url, { cache: 'reload' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status + ' ' + url);
      await cache.put(url, resp);
    }
    await Promise.all(OPTIONAL.map((url) =>
      fetch(url, { cache: 'reload' }).then((r) => (r.ok ? cache.put(url, r) : null)).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== DATA_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function refresh(href) {
  return fetch(href, { cache: 'reload' }).then((resp) => {
    if (resp && resp.status === 200 && resp.type === 'basic') return caches.open(CACHE_NAME).then((c) => c.put(href, resp));
    return null;
  }).catch(() => null);
}

function fromNetwork(req, isData) {
  return fetch(req).then((resp) => {
    // текст Библии сохраняет сама страница (в DATA_CACHE) — второй раз не дублируем
    if (!isData && resp && resp.status === 200 && resp.type === 'basic') {
      const clone = resp.clone();
      caches.open(CACHE_NAME).then((c) => c.put(req, clone));
    }
    return resp;
  }).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : null))
    .then((resp) => resp || new Response('Нет сети и нет в кэше', { status: 504, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
}

// Открывается мгновенно из кэша и без интернета. Если интернет есть — тихо обновляет копию в фоне
// (новая версия приложения появится при следующем запуске). Файлы с текстом Библии в фоне не перекачиваются.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isData = url.pathname.endsWith('/bible.json') || url.pathname.indexOf('/bible/') !== -1;
  const cachedP = caches.match(req, { ignoreSearch: true });
  if (!isData) {
    event.waitUntil(cachedP.then((c) => (c ? refresh(url.href) : null)).catch(() => null));
  }
  // если чтение кэша вдруг «подвисло» — через 4 секунды идём в сеть, а не оставляем пользователя с чёрным экраном
  const guarded = Promise.race([cachedP.catch(() => undefined), new Promise((r) => setTimeout(() => r(undefined), 4000))]);
  event.respondWith(guarded.then((c) => c || fromNetwork(req, isData)));
});
