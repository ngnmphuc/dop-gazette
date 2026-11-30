// Service worker: lets the site install as an app and reopen loaded stories offline.
// - Page (HTML): network first, so a refresh always gets the newest version; the cached copy when offline
//   or when the network takes more than 5 seconds.
// - Code (css/, js/ modules): network first (revalidated), the cached copy when offline, so a page never runs
//   modules from two different deploys.
// - Icons, manifest: served from cache, refreshed in the background.
// - Data (data/*.json): network first, the last cached copy when offline; a newer feed index is announced to
//   open tabs (they offer "New stories available — Refresh").
// - Google fonts: cached after the first load.
const SHELL = "dg-shell-v16";
const DATA = "dg-data-v3";
const FONTS = "dg-fonts-v1";
const SHELL_FILES = ["./", "./index.html", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/favicon-32.png", "./vendor/purify-3.1.6.min.js", "./vendor/readability-0.5.0.js",
  "./css/app.css", ...["state", "router", "feed", "watchlist", "archive", "search", "festivals", "reader", "media", "sources", "main"].map((m) => "./js/" + m + ".js")];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  const keep = new Set([SHELL, DATA, FONTS]);
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => !keep.has(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

function stripQuery(req) {
  const u = new URL(req.url);
  u.search = "";
  return u.toString();
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.includes("/data/")) {
      const key = stripQuery(req);
      e.respondWith(
        fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(DATA).then(async (c) => {
                // A newer feed index than the one cached: tell every open tab ("New stories available — Refresh")
                if (key.endsWith("/data/feed/index.json")) {
                  const old = await c.match(key).then((m) => (m ? m.json() : null)).catch(() => null);
                  const now = await copy.clone().json().catch(() => null);
                  if (old && now && old.updatedAt !== now.updatedAt) {
                    const tabs = await self.clients.matchAll({ type: "window" });
                    tabs.forEach((t) => t.postMessage({ type: "data-updated", at: now.updatedAt }));
                  }
                }
                await c.put(key, copy);
              });
            }
            return res;
          })
          .catch(() => caches.match(key).then((m) => m || Response.error()))
      );
      return;
    }
    if (/\/(js|css)\/[^/]+\.(js|css)$/.test(url.pathname)) {
      const key = stripQuery(req);
      e.respondWith(
        caches.open(SHELL).then((c) =>
          fetch(req, { cache: "no-cache" })
            .then((res) => {
              if (res.ok) c.put(key, res.clone());
              return res;
            })
            .catch(() => c.match(key).then((m) => m || Response.error()))
        )
      );
      return;
    }
    if (req.mode === "navigate") {
      e.respondWith(
        caches.open(SHELL).then((c) => {
          const cached = () => c.match("./index.html").then((m) => m || Response.error());
          // revalidate with the server (GitHub Pages lets browsers keep pages for 10 minutes)
          const net = fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then((res) => {
            if (res.ok) c.put("./index.html", res.clone());
            return res;
          });
          const slow = new Promise((ok) => setTimeout(ok, 5000)).then(() => c.match("./index.html")).then((m) => m || net);
          return Promise.race([net, slow]).catch(cached);
        })
      );
      return;
    }
    e.respondWith(
      caches.open(SHELL).then((c) =>
        c.match(req, { ignoreSearch: true }).then((cached) => {
          const net = fetch(req)
            .then((res) => {
              if (res.ok) c.put(req, res.clone());
              return res;
            })
            .catch(() => cached || Response.error());
          return cached || net;
        })
      )
    );
    return;
  }

  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(
      caches.open(FONTS).then((c) =>
        c.match(req).then(
          (m) =>
            m ||
            fetch(req).then((res) => {
              if (res.ok || res.type === "opaque") c.put(req, res.clone());
              return res;
            })
        )
      )
    );
  }
});
