const version = "a6a5e0a671153dd9b1f09843ce6830180cfa54084e7c0252504627bd41d073bb";
const files = {"index.html":"0687ba2013636bf3facad33fee396777ac5684dd5101d0ba46d2ea5f7d48aee2","mobile.css":"10853f6b719f97f2c7d1ac4cc1b5fd07d95faf9202a37a57ebc4d6f4f90362f3","app.js":"df9e1176e53883c80f3ecfd68a5ef887757c1037c0ff08c0bd520fadf6485982","finance-views.js":"d2d3d04462145e4ed46498e6c9b19c45e9424ae44431037cda511b1043d24638","comparison-views.js":"153e6d1966334db4f4174b2e41f9cf788d9eb3e7398c435d4b8f007ad35d5df5","management-views.js":"8e97122159894c5460ce0aab164301f4f99384f71e56045f30abdcf99383b437","charts.js":"ef0ecb5bb721d66823470a4829c464213afb8852558507652aa435decd87fc65","future-engine.js":"cbd65f7daa1f7c574dd8081c1f632740e335c64482d67aa7253b0f98770dbeb9","future-views.js":"7afed9a3bc0ef70561b756b84ef81ac5373f9a10fff40c3aa3af5a835e5c3e68","future-panel.js":"5251482419aab2d5cbbc9cce9b33d32ac35e0d9cb5e744e38d044c6ddfddd268","vault.js":"196938fbbeaed788c92c83119adb9d0d4030cc15b0ec59be5a58c26077db0673","manifest.webmanifest":"3ed47f73dad5efece9a60e53b8f9f0b0d47634253dc6f985af9b545ec860f69b","icon-180.png":"f1e5d830203316315f94f93e8b468829a5c309c3a0186c30cef668acac625d89","icon-192.png":"545c44e5acb4b561bbacdf751014b842c6e2a7d17de1cddacb17b566a276d940","icon-512.png":"96f27762018b2f9d56105a854f440832febeb9556cd8b22581098f0a28ced383","vault.enc.json":"c05a087ae77d1e793ea617fef2d30a57132d5ce6a74e9c530cc54837d807d2d9"};
const shellFiles = Object.freeze([
  'index.html', 'mobile.css', 'app.js', 'finance-views.js', 'comparison-views.js', 'management-views.js',
  'charts.js', 'future-engine.js', 'future-panel.js', 'future-views.js', 'vault.js', 'manifest.webmanifest',
  'icon-180.png', 'icon-192.png', 'icon-512.png', 'vault.enc.json',
]);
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
      if (expectedHashes.size !== shellFiles.length || shellFiles.some(name =>
        !Object.hasOwn(files, name) || !/^[a-f0-9]{64}$/u.test(files[name]))) {
        throw new Error('invalid offline asset manifest');
      }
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
    if (cached) {
      if (await sha256Hex(await cached.clone().arrayBuffer()) !== expectedHashes.get(target)) {
        throw new Error('cached asset integrity mismatch');
      }
      return cached;
    }
    const fresh = await verifiedFetch(target);
    await cache.put(target, fresh.clone());
    return fresh;
  })());
});
