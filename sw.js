const SHELL = "o5-shell-v2", LIB = "o5-lib-v1";
const FILES = ["./", "./index.html", "./styles.css", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png",
  ...["app", "ui", "chat", "storage", "model-manager", "register-sw"].map(n => `./js/${n}.js`)];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k.startsWith("o5-shell-") && k !== SHELL).map(k => caches.delete(k)))));
  self.clients.claim();
});

async function save(name, request, response) {
  if (response.ok) await (await caches.open(name)).put(request, response.clone());
  return response;
}
self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (["esm.run", "cdn.jsdelivr.net"].includes(url.hostname)) {
    // Inference library: cache first, so it works offline.
    event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(r => save(LIB, request, r))));
  } else if (url.origin === location.origin) {
    // App files: network first, so updates arrive.
    event.respondWith(fetch(request, { cache: "no-cache" }).then(r => save(SHELL, request, r))
      .catch(() => caches.match(request, { ignoreSearch: true })));
  }
});
