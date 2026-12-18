const version = "c483e0e5fae101261680543db9988d050d927590c75aa4b53ad43c81bd772637";
const files = {"index.html":"7a7809041a5397f377302b05b0e82881726ab07cc5a8eeebcd7fb893c699386f","mobile.css":"3a61e896c7bb6ec7eccac2a908aa6fd915e514edb935a182c40a93c25a6b8899","app.js":"c2d844d1302b1607e122042fa28154e33eaa2c6fa44a865d2f2622e7de8cbddf","finance-views.js":"90c173f38280112c370b2505015c52b52e84247be258289033b8b3fb4d82a95a","comparison-views.js":"87cb3713089df9f0ec73407092225582a43616b246558be200efe9a2f9ba03c6","management-views.js":"e7d7bec5a62c759b999e2055754e1c5bb6fc63774de7b5b21017740eba836bef","charts.js":"01260e9e6a12ae5a9be6700c4cc6f1cf6b4a6666108d54425852aae1e01b7401","vault.js":"196938fbbeaed788c92c83119adb9d0d4030cc15b0ec59be5a58c26077db0673","manifest.webmanifest":"3ed47f73dad5efece9a60e53b8f9f0b0d47634253dc6f985af9b545ec860f69b","icon-180.png":"f1e5d830203316315f94f93e8b468829a5c309c3a0186c30cef668acac625d89","icon-192.png":"545c44e5acb4b561bbacdf751014b842c6e2a7d17de1cddacb17b566a276d940","icon-512.png":"96f27762018b2f9d56105a854f440832febeb9556cd8b22581098f0a28ced383","vault.enc.json":"d6d85123d8b76c259f9cbf39b01d98d8ba352e17108757d87131aa5f67c2eea4"};
const scope = self.registration.scope;
const prefix = `finance-mobile:${scope}:`;
const store = prefix + version;
const shell = new URL('index.html', scope).href;
const expectedHashes = new Map(Object.entries(files).map(([file, sha256]) => [new URL(file, scope).href, sha256]));

async function sha256Hex(bytes) {
  const sum = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(sum), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function verifiedFetch(url) {
  const expected = expectedHashes.get(url);
  if (!expected) throw new Error('unexpected asset');
  const response = await fetch(new Request(url, { cache: 'reload', redirect: 'error' }));
  if (!response.ok || response.type === 'opaque') throw new Error(`fetch failed: ${response.status}`);
  const bytes = await response.arrayBuffer();
  if (await sha256Hex(bytes) !== expected) throw new Error(`integrity mismatch: ${url}`);
  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.set('content-length', String(bytes.byteLength));
  return new Response(bytes, { status: response.status, statusText: response.statusText, headers });
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(store);
      const verified = await Promise.all([...expectedHashes.keys()].map(async url => [url, await verifiedFetch(url)]));
      for (const [url, response] of verified) await cache.put(url, response);
      await self.skipWaiting();
    } catch (error) {
      await caches.delete(store);
      throw error;
    }
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING' && self.serviceWorker.state === 'installed') {
    event.waitUntil(self.skipWaiting());
  }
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
  const target = rootPage ? shell : request.url;
  if (!expectedHashes.has(target)) return;
  event.respondWith((async () => {
    const cache = await caches.open(store);
    const cached = await cache.match(target);
    if (cached) return cached;
    const fresh = await verifiedFetch(target);
    await cache.put(target, fresh.clone());
    return fresh;
  })());
});
