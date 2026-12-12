const version = "1a7d1a9f2a50b68c45e36d5c7cab572a0d60cdd006cd991720bc6f011ff04c2b";
const files = {"index.html":"598d63f56062bad884021a756c9d122edbeaca4c0287378f5ec3abdc5a9e5ad1","mobile.css":"e9cc35f6264615dd0dffb2863de81b23b93aa2fcc589e5efb3b0f4041c2a3a6d","app.js":"00dd0c4f7c13c190868642a0493b06373ae3d3f7ee9ac4e9d900f225c587a7dd","finance-views.js":"6cab4cefc759e1bcc0fa0fc9013591dc9b88264b6d15b568ba5a46cabf606512","comparison-views.js":"67899a1ca84e9f4ccf82d6a742b13a43b3876206415d31b7a9a965cdc2c81c83","management-views.js":"2023d5bc48174730c61a82c1cf3b04c5313070dbf09e52dae94e2f08d02df1c3","charts.js":"26fbb81fd8fe452557cb10bfcb08b0b1568aa410da284b6b1e30d7c2fda8c307","vault.js":"196938fbbeaed788c92c83119adb9d0d4030cc15b0ec59be5a58c26077db0673","manifest.webmanifest":"27716a6573b5abbd8f323263686e31ab31759508c0124f8b8d35965700a4ee89","icon-180.png":"f1e5d830203316315f94f93e8b468829a5c309c3a0186c30cef668acac625d89","icon-192.png":"545c44e5acb4b561bbacdf751014b842c6e2a7d17de1cddacb17b566a276d940","icon-512.png":"96f27762018b2f9d56105a854f440832febeb9556cd8b22581098f0a28ced383","vault.enc.json":"aeabe29cb4a0f04ee2ac944e9e45d3c74a6486362d703cac2d7777a82f10f6b3"};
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
