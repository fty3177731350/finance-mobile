const version = "85d1f5906e4690897e8409675a48acf1117bc122d7adc08c73ffa271cc597bd8";
const files = {"index.html":"598d63f56062bad884021a756c9d122edbeaca4c0287378f5ec3abdc5a9e5ad1","mobile.css":"fe3f02caa49dca1d8a43be5dd57ea6a3bf9990e438fb2cf5842f109241bdd379","app.js":"dc39ef70e39b6d0acc6049c401f8e3ce77793906496826f0d4873ed21188f2f4","finance-views.js":"adbc90538327c56a92be37c085c2cc1b32f5f8f782a9fd76e0532c7e9bbab039","comparison-views.js":"67899a1ca84e9f4ccf82d6a742b13a43b3876206415d31b7a9a965cdc2c81c83","management-views.js":"4f4247c424cf8ebb71dca11faa478510afe5b0ba6f606454c2313a800c13e3de","charts.js":"a41f2457d868d4f242587bc88d85007bad5f5fdda20519e9e333362db7a333b3","vault.js":"196938fbbeaed788c92c83119adb9d0d4030cc15b0ec59be5a58c26077db0673","manifest.webmanifest":"27716a6573b5abbd8f323263686e31ab31759508c0124f8b8d35965700a4ee89","icon-180.png":"f1e5d830203316315f94f93e8b468829a5c309c3a0186c30cef668acac625d89","icon-192.png":"545c44e5acb4b561bbacdf751014b842c6e2a7d17de1cddacb17b566a276d940","icon-512.png":"96f27762018b2f9d56105a854f440832febeb9556cd8b22581098f0a28ced383","vault.enc.json":"fcea18c0a0f9fef8945d5de6e7acb709eb634b385aaaade48a44a40a52896e1c"};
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
    const cache = await caches.open(store);
    try {
      const verified = await Promise.all([...expectedHashes.keys()].map(async url => [url, await verifiedFetch(url)]));
      for (const [url, response] of verified) await cache.put(url, response);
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
