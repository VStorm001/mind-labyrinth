const CACHE_NAME = "mind-labyrinth-v14";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./js/data.js",
  "./js/engine.js",
  "./js/coop-config.js",
  "./js/coop.js",
  "./js/ui.js",
  "./manifest.json",
  "./icon.svg",
  "./fonts/Saira.ttf",
  "./assets/contour-a.svg",
  "./assets/contour-b.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isCode = /\.(html|js|css)$/.test(url.pathname) || url.pathname.endsWith("/");
  if (isCode) {
    // Network-first for HTML/JS/CSS so Safari never mixes old & new app versions!
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      return (
        cached ||
        fetch(event.request)
          .then((res) => {
            if (res && res.status === 200 && res.type === "basic") {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
            }
            return res;
          })
          .catch(() => cached)
      );
    })
  );
});
