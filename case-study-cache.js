/* Cache only prefetched case study pages. Ordinary navigation still works when
 * the worker is unavailable, installing or has no fresh copy. */
const cacheName = "portfolio-case-studies-v1";
const assetCacheName = "portfolio-assets-v2";
const maxAge = 5 * 60 * 1000;
let pending = Promise.resolve();

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function isCaseStudy(url) {
  return url.origin === self.location.origin && !url.search && /^\/case-studies\/[a-z0-9-]+\/$/.test(url.pathname);
}

async function freshResponse(url) {
  const cached = await caches.match(url, { cacheName });
  const served = Date.parse(cached?.headers.get("date") ?? "");
  return Date.now() - served < maxAge ? cached : undefined;
}

async function prefetch(url) {
  if (await freshResponse(url)) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(url, { signal: controller.signal, priority: "low" });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) return;
    const cache = await caches.open(cacheName);
    await cache.put(url, response);
  } finally {
    clearTimeout(timeout);
  }
}

self.addEventListener("message", (event) => {
  if (typeof event.data !== "string") return;
  const url = new URL(event.data, self.location.origin);
  if (!isCaseStudy(url)) return;
  pending = pending.then(() => prefetch(url.href)).catch(() => undefined);
  event.waitUntil(pending);
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

  if (event.request.mode === "navigate" && isCaseStudy(url)) {
    event.respondWith(freshResponse(event.request.url).catch(() => undefined).then(
      (cached) => cached ?? fetch(event.request),
    ));
    return;
  }

  if (!url.pathname.startsWith("/_next/static/") && !url.pathname.startsWith("/images/")) return;
  event.respondWith(
    caches.open(assetCacheName).then(async (cache) => {
      const cached = await cache.match(event.request);
      if (cached) return cached;
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    }),
  );
});
