/**
 * Service worker: makes repeat visits instant and the Pokédex usable offline.
 *
 * - Thumbnails and fonts never change for a given URL → cache-first.
 * - HTML, CSS, JS and JSON → network-first (always fresh after a deploy),
 *   falling back to the cache when offline or when the network is too slow.
 *
 * Bump VERSION to drop every cached file on the next visit.
 */
const VERSION = "v1";
const STATIC_CACHE = `pokedex-static-${VERSION}`;
const IMAGE_CACHE = `pokedex-images-${VERSION}`;
const NETWORK_TIMEOUT = 4000;

const APP_SHELL = [
  "./",
  "assets/css/styles.css",
  "assets/js/app.js",
  "assets/js/render.js",
  "assets/fonts/rubik-latin.woff2",
  "data/pokemon.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("pokedex-") && key !== STATIC_CACHE && key !== IMAGE_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** @param {Request} request @param {string} cacheName */
async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(cacheName);
    cache.put(request, response.clone());
  }
  return response;
}

/** @param {FetchEvent} event */
function networkFirst(event) {
  const { request } = event;
  const isPage = request.mode === "navigate";
  const network = fetch(request);

  // Refresh the cache in the background. The clone happens before the page reads the body.
  event.waitUntil(
    network
      .then((response) => {
        if (!response.ok) return;
        const copy = response.clone();
        // Every page is index.html, so all navigations share one cache entry.
        return caches.open(STATIC_CACHE).then((cache) => cache.put(isPage ? "./" : request, copy));
      })
      .catch(() => {}),
  );

  // Fall back to the cache when offline or when the network is too slow.
  const fallback = () => caches.match(isPage ? "./" : request).then((cached) => cached ?? network);
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT));
  return Promise.race([network, timeout]).then(
    (response) => /** @type {Response | undefined} */ (response) ?? fallback(),
    fallback,
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (/\/(img|assets\/fonts|assets\/icons)\//.test(url.pathname)) {
    event.respondWith(cacheFirst(request, IMAGE_CACHE));
  } else {
    event.respondWith(networkFirst(event));
  }
});
