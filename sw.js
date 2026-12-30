const CACHE_NAME = "scont-basm-shell-v82";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./icons.js",
  "./motion.css",
  "./motion.js",
  "./cockpit.js",
  "./hub-siloms.js",
  "./hub-racs.js",
  "./hub-eventos.js",
  "./hub-sigadaer.js",
  "./hub-zimbra.js",
  "./pag-pdf.js",
  "./cockpit.css",
  "./config.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./apple-touch-icon.png",
  "./favicon-32.png",
  "./basm-banner.png",
  "./basm-brasao.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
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
  if (url.hostname.includes("supabase.co") || event.request.method !== "GET") {
    return;
  }
  // Stale-While-Revalidate para o shell estático, CDN GSAP (jsdelivr) e PDF.js (cdnjs)
  const isCacheableCdn = (url.hostname === "cdn.jsdelivr.net" && url.pathname.includes("/npm/gsap@3/"))
    || (url.hostname === "cdnjs.cloudflare.com" && url.pathname.includes("/ajax/libs/pdf.js/"));
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request).then((cached) => {
        const networkFetch = fetch(event.request)
          .then((res) => {
            if (res && res.status === 200 && (res.type === "basic" || (isCacheableCdn && res.type === "cors"))) {
              cache.put(event.request, res.clone());
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    )
  );
});
