// Service worker: lets the site install as an app and reopen loaded stories offline.
// - Page (HTML): network first, so a refresh always gets the newest version; the cached copy when offline
//   or when the network takes more than 5 seconds.
// - Code (css/, js/ modules): every deploy loads them as ?v=<commit>. They are cached under that exact address,
//   network first, so a page only ever gets modules of its own version: the cached copy of the same ?v when the
//   network fails, never a copy from another deploy (mixing versions breaks the imports). Installing the worker
//   caches the whole set of the current version; older versions of a file are dropped once a newer one is cached.
// - Icons, manifest: served from cache, refreshed in the background.
// - Data (data/*.json): network first. Only complete, valid JSON is cached; on a network or HTTP error the last
//   good copy is served with an x-dg-cache: 1 header (the page then shows "Offline copy"). A newer feed index is
//   announced to open tabs (they offer "New stories available — Refresh").
// - Google fonts: cached after the first load.
const SHELL = "dg-shell-v43";
const DATA = "dg-data-v4";
const FONTS = "dg-fonts-v1";
const SHELL_FILES = ["./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/favicon-32.png", "./vendor/purify-3.1.6.min.js", "./vendor/readability-0.5.0.js"];
const MODULES = ["state", "router", "feed", "dedupe", "watchlist", "archive", "search", "festivals", "reader", "media", "sources", "releases", "books", "main"];

// The page and the exact code it loads (css/app.css?v=…, js/*.js?v=…, read from the page itself)
async function cacheVersion(c) {
  const res = await fetch("./index.html", { cache: "no-cache" });
  if (!res.ok) throw new Error("index.html " + res.status);
  const html = await res.clone().text();
  const v = (/js\/main\.js\?v=([\w-]+)/.exec(html) || [])[1];
  const q = v ? "?v=" + v : "";
  await c.put("./index.html", res);
  await c.addAll(["./css/app.css" + q, ...MODULES.map((m) => "./js/" + m + ".js" + q)]);
}

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => Promise.all([c.addAll(SHELL_FILES), cacheVersion(c)])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  const keep = new Set([SHELL, DATA, FONTS, "dg-alerts"]);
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
      // The last good copy, marked so the page can say it shows saved (possibly old) data
      const fallback = () =>
        caches.open(DATA).then((c) => c.match(key)).then((m) => {
          if (!m) return null;
          const h = new Headers(m.headers);
          h.set("x-dg-cache", "1");
          return m.blob().then((b) => new Response(b, { status: 200, statusText: "OK (offline copy)", headers: h }));
        });
      e.respondWith(
        fetch(req)
          .then(async (res) => {
            if (!res.ok) return (await fallback()) || res; // HTTP error: the saved copy if there is one, else the error
            // Only complete, valid JSON is cached: an error page or a body cut off mid-download never replaces a good copy
            const text = await res.clone().text().catch(() => null);
            let data;
            try { data = text === null ? undefined : JSON.parse(text); } catch { data = undefined; }
            if (data === undefined) return (await fallback()) || res;
            const c = await caches.open(DATA);
            // A newer feed index than the one cached: tell every open tab ("New stories available — Refresh")
            if (key.endsWith("/data/feed/index.json")) {
              const old = await c.match(key).then((m) => (m ? m.json() : null)).catch(() => null);
              if (old && data && old.updatedAt !== data.updatedAt) {
                const tabs = await self.clients.matchAll({ type: "window" });
                tabs.forEach((t) => t.postMessage({ type: "data-updated", at: data.updatedAt }));
              }
            }
            await c.put(key, new Response(text, { headers: { "content-type": "application/json", "x-dg-saved": new Date().toISOString() } }));
            return new Response(text, { status: res.status, statusText: res.statusText, headers: res.headers });
          })
          .catch(async () => (await fallback()) || Response.error())
      );
      return;
    }
    if (/\/(js|css)\/[^/]+\.(js|css)$/.test(url.pathname)) {
      e.respondWith(
        caches.open(SHELL).then((c) =>
          fetch(req, { cache: "no-cache" })
            .then((res) => {
              if (res.ok) {
                c.put(req, res.clone());
                // drop the copies of this file from other versions
                c.keys().then((ks) => ks.forEach((k) => { const u = new URL(k.url); if (u.pathname === url.pathname && u.search !== url.search) c.delete(k); }));
              } else if (res.status >= 500) return c.match(req).then((m) => m || res); // server hiccup: same version from cache
              return res;
            })
            // offline: only the copy of this exact version
            .catch(() => c.match(req).then((m) => m || Response.error()))
        )
      );
      return;
    }
    // The RSS feed, text files and the build record always come from the network (never a cached or index.html copy)
    if (/\.(xml|txt)$|\/build\.json$/.test(url.pathname)) return;
    // Share pages (s/, dop/, film/) only redirect to a #hash: always from the network, never cached
    if (/\/(s|dop|film)\/[^/]+\.html$/.test(url.pathname)) return;
    if (req.mode === "navigate" && /\/(index\.html)?$/.test(url.pathname)) {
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

// Award alerts in the background (installed app on Chrome/Edge: periodic sync, at most about hourly as the browser
// allows): read data/award-alerts.json and notify announcements not notified yet. The page keeps the list of those
// already notified and whether alerts are on in the "dg-alerts" cache (main.js).
async function awardCheck() {
  const c = await caches.open("dg-alerts");
  const on = await c.match("on").then((r) => (r ? r.text() : "0"));
  if (on !== "1" || self.Notification?.permission !== "granted") return;
  const seen = await c.match("seen").then((r) => (r ? r.json() : [])).catch(() => []);
  const res = await fetch("./data/award-alerts.json?t=" + Date.now(), { cache: "no-store" });
  if (!res.ok) return;
  const v = await res.json();
  const now = Date.now();
  const fresh = (v.alerts || []).filter((a) => !seen.includes(a.key) && now - Date.parse(a.last) < 24 * 36e5 && a.stories && a.stories.length);
  for (const a of fresh) {
    const s = a.stories[0];
    await self.registration.showNotification(a.label, { body: s.t + (s.s ? " · " + s.s : ""), tag: a.key, icon: "icons/icon-192.png", data: { url: "#read-" + s.id } });
    seen.push(a.key);
  }
  if (fresh.length) await c.put("seen", new Response(JSON.stringify(seen.slice(-200))));
}
self.addEventListener("periodicsync", (e) => {
  if (e.tag === "dg-awards") e.waitUntil(awardCheck().catch(() => {}));
});
// A tap on a notification opens the story (in an open tab of the site when there is one)
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL("./" + ((e.notification.data && e.notification.data.url) || ""), self.registration.scope).toString();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => x.url.startsWith(self.registration.scope));
    if (c) return c.navigate(url).then((w) => (w || c).focus()).catch(() => c.focus());
    return self.clients.openWindow(url);
  }));
});
