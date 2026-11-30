const CACHE_NAME = "openthesia-web-v2";
const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/assets/icon.svg",
  "/assets/logoimg.png",
  "/assets/SustainPedalOff.png",
  "/assets/SustainPedalOn.png",
  "/assets/stage_concert_hall.webp",
  "/wasm/piano_dsp.wasm",
  "/worklets/piano-processor.js",
  "/worklets/mic-pitch-processor.js",
  "/lessons/index.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/health")
  ) {
    return;
  }

  // Network-first for HTML / navigation / sw.js so updates always arrive immediately
  const isNavigation =
    event.request.mode === "navigate" ||
    url.pathname === "/" ||
    url.pathname === "/index.html" ||
    url.pathname === "/sw.js";

  if (isNavigation) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, copy)).catch(() => undefined);
        }
        return res;
      });
    })
  );
});
