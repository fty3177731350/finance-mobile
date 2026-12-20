const version = "2554c1c68f202fe29f222b8806a52f38c0fd67190c00f590a2d51f7a690e3201";
const files = {"index.html":"91a07dd9a893c2c137f89f3b90ba2c7ad256cf360b87161684654b98c6764cad","mobile.css":"b10829cad590945e85c0b6731f0438fcf0cd336f060d6dbde560734b4ff5a416","app.js":"65b382c061f82d5fc7572f63c7d2130f496306e68367b005871fed34aeafd395","finance-views.js":"0df10d53347381daf6fb6a1bc461f41b92ae4087f9329420ed6c1c4e60e49c03","comparison-views.js":"153e6d1966334db4f4174b2e41f9cf788d9eb3e7398c435d4b8f007ad35d5df5","management-views.js":"8e97122159894c5460ce0aab164301f4f99384f71e56045f30abdcf99383b437","charts.js":"0eaced6536c40e1e0a1f15722eb9e9f740eafb003fd4e5dcc2f8bfcc0940cfb0","vault.js":"196938fbbeaed788c92c83119adb9d0d4030cc15b0ec59be5a58c26077db0673","manifest.webmanifest":"3ed47f73dad5efece9a60e53b8f9f0b0d47634253dc6f985af9b545ec860f69b","icon-180.png":"f1e5d830203316315f94f93e8b468829a5c309c3a0186c30cef668acac625d89","icon-192.png":"545c44e5acb4b561bbacdf751014b842c6e2a7d17de1cddacb17b566a276d940","icon-512.png":"96f27762018b2f9d56105a854f440832febeb9556cd8b22581098f0a28ced383","vault.enc.json":"4a2318cdaa1813547233dbcbc39fdcaf35b8493caea016babc4767c7b19192ff"};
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
