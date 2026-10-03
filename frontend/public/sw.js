/* LUMNA service worker: makes the desktop app installable and loads the interface from cache.
 *
 * - Pages (navigations): network first, cached copy when the network fails, so a new build is
 *   picked up on the next load.
 * - /static/* (hashed build files): cache first; they never change under the same name.
 * - Monaco, icons and other public files: served from cache, refreshed in the background.
 * - /api/* is never touched: conversations, files and tokens always come from the backend.
 */
const STATIC = "lumna-static-v1";
const RUNTIME = "lumna-runtime-v1";
const PAGE = "lumna-page-v1";
const KEEP = [STATIC, RUNTIME, PAGE];
const MAX_STATIC = 200;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(PAGE).then((c) => c.add("/")).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("lumna-") && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Old hashed bundles pile up across builds; keep only the most recent entries.
const trim = async (name, max) => {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
};

const put = async (name, request, response) => {
  if (!response || !response.ok || response.type !== "basic") return;
  // Unknown files fall back to index.html on the server; only the page cache may hold HTML.
  if (name !== PAGE && (response.headers.get("content-type") || "").includes("text/html")) return;
  const cache = await caches.open(name);
  await cache.put(request, response);
};

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          event.waitUntil(put(PAGE, "/", res.clone()));
          return res;
        })
        .catch(() => caches.match("/", { cacheName: PAGE }).then((r) => r || Response.error())),
    );
    return;
  }

  if (url.pathname.startsWith("/static/")) {
    event.respondWith(
      caches.match(req, { cacheName: STATIC }).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            event.waitUntil(put(STATIC, req, res.clone()).then(() => trim(STATIC, MAX_STATIC)));
            return res;
          }),
      ),
    );
    return;
  }

  event.respondWith(
    caches.match(req, { cacheName: RUNTIME }).then((hit) => {
      const fresh = fetch(req).then((res) => {
        event.waitUntil(put(RUNTIME, req, res.clone()));
        return res;
      });
      if (hit) {
        event.waitUntil(fresh.catch(() => {}));
        return hit;
      }
      return fresh;
    }),
  );
});
