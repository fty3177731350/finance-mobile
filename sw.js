const version = "a49b5aca0e7abfdcfb8d71ef56edb6724f653a584debab52a9d3bfed038a64e4";
const files = {"index.html":"ce66e29f35feac737d8556532c20c705115929f416ec2db41eb801f9786a39fe","mobile.css":"a329eef1c997a25be252e1a9f625112b75f56791466b3ee201585597ef42d271","app.js":"ead077ad956acb25cc3a85991dcd602d9769b1f5d44dedab517d1d470081327e","finance-views.js":"6cab4cefc759e1bcc0fa0fc9013591dc9b88264b6d15b568ba5a46cabf606512","comparison-views.js":"67899a1ca84e9f4ccf82d6a742b13a43b3876206415d31b7a9a965cdc2c81c83","management-views.js":"2023d5bc48174730c61a82c1cf3b04c5313070dbf09e52dae94e2f08d02df1c3","charts.js":"26fbb81fd8fe452557cb10bfcb08b0b1568aa410da284b6b1e30d7c2fda8c307","vault.js":"196938fbbeaed788c92c83119adb9d0d4030cc15b0ec59be5a58c26077db0673","manifest.webmanifest":"27716a6573b5abbd8f323263686e31ab31759508c0124f8b8d35965700a4ee89","icon-180.png":"f1e5d830203316315f94f93e8b468829a5c309c3a0186c30cef668acac625d89","icon-192.png":"545c44e5acb4b561bbacdf751014b842c6e2a7d17de1cddacb17b566a276d940","icon-512.png":"96f27762018b2f9d56105a854f440832febeb9556cd8b22581098f0a28ced383","vault.enc.json":"5e47262282d1a8dc175e8d07633f3896dff8f9419015010b3a22ea36b30d67d4"};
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
