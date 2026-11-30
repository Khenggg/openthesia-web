const CACHE_NAME = "openthesia-web-v3";
const PRECACHE_URLS = [
  "/",
  "/index.html",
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
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(PRECACHE_URLS.map((u) => cache.add(u)))
    )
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
    url.pathname.startsWith("/health") ||
    url.pathname.startsWith("/readyz") ||
    url.pathname.startsWith("/metrics") ||
    url.pathname.startsWith("/soundfonts/")
  ) {
    return;
  }

  // Network-first for navigations & sw.js with offline fallback to cached /index.html
  const isNavigation =
    event.request.mode === "navigate" ||
    url.pathname === "/" ||
    url.pathname === "/index.html" ||
    url.pathname === "/sw.js";

  if (isNavigation) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          return (
            (await caches.match(event.request)) ||
            (await caches.match("/index.html")) ||
            (await caches.match("/")) ||
            Response.error()
          );
        })
    );
    return;
  }

  // Stale-While-Revalidate for unhashed JSON charts, worklets, WASM, manifest
  const isMutableRuntime =
    url.pathname.startsWith("/lessons/") ||
    url.pathname.startsWith("/worklets/") ||
    url.pathname.startsWith("/wasm/") ||
    url.pathname === "/manifest.webmanifest";

  if (isMutableRuntime) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          const networkFetch = fetch(event.request)
            .then((res) => {
              if (res.status === 200 && res.type === "basic") {
                cache.put(event.request, res.clone()).catch(() => undefined);
              }
              return res;
            })
            .catch(() => cached || Response.error());
          return cached || networkFetch;
        })
      )
    );
    return;
  }

  // Cache-first for content-hashed Vite bundles and static images
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, copy)).catch(() => undefined);
        }
        return res;
      });
    })
  );
});
