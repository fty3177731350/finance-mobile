const version = "a17236671fe13994bbb5ddfedcc614d84c0ede41b94829f4716ad5c4fd8af746";
const files = ["index.html","mobile.css","app.js","finance-views.js","vault.js","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png","vault.enc.json","sw.js"];
const scope = self.registration.scope;
const prefix = `finance-mobile:${scope}:`;
const store = prefix + version;
const shell = new URL('index.html', scope).href;
const entries = new Set(files.map(file => new URL(file, scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(store);
    try {
      await cache.addAll([...entries].map(url => new Request(url, { cache: 'reload', redirect: 'error' })));
    } catch (error) {
      await caches.delete(store);
      throw error;
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== store) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const rootPage = request.mode === 'navigate' && request.url === scope;
  if (!rootPage && !entries.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(store);
    return await cache.match(rootPage ? shell : request.url) ?? fetch(request);
  })());
});
