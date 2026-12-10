const C = "ultron-v8";
self.addEventListener("install", e => {
  e.waitUntil(caches.open(C).then(c => c.addAll(["/", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png"].map(p => new Request(p, { cache: "reload" })))));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))));
  self.clients.claim();
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname === "/chat" || u.pathname === "/ping" || u.pathname.startsWith("/auth/")) return;
  // "?fresh" = the app asked for the newest version: go to the network and refresh the cache.
  if (u.searchParams.has("fresh")) {
    const key = u.origin + u.pathname;
    e.respondWith(fetch(new Request(key, { cache: "reload" })).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(key, copy)); }
      return r;
    }).catch(() => caches.match(key)));
    return;
  }
  // The manifest and icons decide how the installed app looks, so never serve them from an old copy.
  if (u.pathname === "/manifest.webmanifest" || u.pathname.startsWith("/icon-")) {
    e.respondWith(fetch(new Request(e.request.url, { cache: "no-cache" })).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  // Otherwise open instantly from the cache and refresh it in the background (the free server may be asleep).
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => {
    const net = fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => hit);
    return hit || net;
  }));
});
